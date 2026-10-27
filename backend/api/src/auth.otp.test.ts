import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import type Redis from 'ioredis';
import { AuthService } from './auth';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';

describe('phone OTP authentication', () => {
  const phone = '+9779801234567';
  let sms: { assertOtpConfigured: ReturnType<typeof vi.fn>; sendOtp: ReturnType<typeof vi.fn> };
  let redis: { eval: ReturnType<typeof vi.fn> };
  let db: {
    user: { upsert: ReturnType<typeof vi.fn> };
    smsDelivery: { upsert: ReturnType<typeof vi.fn> };
  };
  let auth: AuthService;
  beforeEach(() => {
    vi.stubEnv('SMS_MODE', 'nestsms');
    vi.stubEnv('OTP_SECRET', 'unit-test-only-otp-secret-keep-it-private');
    sms = {
      assertOtpConfigured: vi.fn(),
      sendOtp: vi.fn().mockResolvedValue({ status: 'queued', messageId: 'message-test-id' }),
    };
    redis = { eval: vi.fn().mockResolvedValue([1, 60]) };
    db = {
      user: { upsert: vi.fn().mockResolvedValue({ id: 'user-id' }) },
      smsDelivery: { upsert: vi.fn().mockResolvedValue({}) },
    };
    auth = new AuthService(
      db as unknown as Database,
      redis as unknown as Redis,
      {} as JwtService,
      sms as unknown as NestSmsService,
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('fails closed in disabled/development mode without exposing a development code', async () => {
    vi.stubEnv('SMS_MODE', 'development');
    await expect(auth.send(phone)).rejects.toThrow('not configured');
    expect(redis.eval).not.toHaveBeenCalled();
    expect(sms.sendOtp).not.toHaveBeenCalled();
  });
  it('requires a configured approved template before issuing a challenge', async () => {
    sms.assertOtpConfigured.mockImplementation(() => {
      throw new NestSmsError('OTP_TEMPLATE_CONFIGURATION');
    });
    await expect(auth.send(phone)).rejects.toThrow('not configured');
    expect(redis.eval).not.toHaveBeenCalled();
  });
  it('generates a six-digit code, hashes it before storage, and returns only generic expiry metadata', async () => {
    const response = await auth.send('9801234567');
    const sentCode = sms.sendOtp.mock.calls[0]![1] as string;
    expect(sentCode).toMatch(/^\d{6}$/);
    expect(sms.sendOtp.mock.calls[0]![0]).toBe(phone);
    expect(redis.eval.mock.calls[0]![6]).toMatch(/^[a-f0-9]{64}$/);
    expect(redis.eval.mock.calls[0]).not.toContain(sentCode);
    expect(response).toEqual({ expiresIn: 300, resendAfter: 60 });
    expect(db.user.upsert).not.toHaveBeenCalled();
    const stored = db.smsDelivery.upsert.mock.calls[0]![0].create;
    expect(stored).not.toHaveProperty('phone');
    expect(stored).not.toHaveProperty('otp');
    expect(stored).toMatchObject({
      purpose: 'OTP',
      messageId: 'message-test-id',
      status: 'QUEUED',
    });
  });
  it.each([
    [0, 47],
    [-1, 3500],
  ])('enforces cooldown and per-phone rate limits (%s)', async (result, retryAfter) => {
    redis.eval.mockResolvedValueOnce([result, retryAfter]);
    await expect(auth.send(phone)).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ retryAfterSeconds: retryAfter }),
    });
    expect(sms.sendOtp).not.toHaveBeenCalled();
  });
  it('applies a Redis-backed per-IP limit before issuing a challenge', async () => {
    redis.eval.mockResolvedValueOnce(50);
    await expect(auth.send(phone, '192.0.2.44')).rejects.toMatchObject({ status: 429 });
    expect(redis.eval.mock.calls[0]![2]).not.toContain('192.0.2.44');
    expect(sms.sendOtp).not.toHaveBeenCalled();
  });
  it('discards only its own challenge after an explicit provider rejection', async () => {
    sms.sendOtp.mockRejectedValueOnce(new NestSmsError('INSUFFICIENT_BALANCE'));
    await expect(auth.send(phone)).rejects.toMatchObject({ status: 503 });
    const issue = redis.eval.mock.calls[0]!;
    const discard = redis.eval.mock.calls[1]!;
    expect(discard[2]).toBe(issue[2]);
    expect(discard[3]).toBe(issue[7]);
    expect(discard[0]).toContain('challengeId');
    expect(sms.sendOtp).toHaveBeenCalledTimes(1);
  });
  it('does not retry an ambiguous timeout or invalidate a possibly delivered code', async () => {
    sms.sendOtp.mockRejectedValueOnce(new NestSmsError('TIMEOUT', false, true));
    await expect(auth.send(phone)).rejects.toThrow('If it arrives');
    expect(sms.sendOtp).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });
  it('returns safe retry metadata for explicit provider rate limits', async () => {
    sms.sendOtp.mockRejectedValueOnce(new NestSmsError('RATE_LIMIT_EXCEEDED', true, false, 120));
    await expect(auth.send(phone)).rejects.toMatchObject({
      status: 429,
      response: expect.objectContaining({ retryAfterSeconds: 120 }),
    });
  });
  it('keeps an accepted code usable when delivery-metadata persistence fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    db.smsDelivery.upsert.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(auth.send(phone)).resolves.toEqual({ expiresIn: 300, resendAfter: 60 });
    expect(redis.eval).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('SMS delivery metadata could not be recorded');
  });
  it('records a legacy queue-only acknowledgement without using its job ID for delivery tracking', async () => {
    sms.sendOtp.mockResolvedValueOnce({ status: 'queued', jobId: 'legacy-queue-only-id' });
    await auth.send(phone);
    const stored = db.smsDelivery.upsert.mock.calls[0]![0].create;
    expect(stored).toMatchObject({
      status: 'QUEUED',
      nextStatusAt: null,
      lastErrorCode: 'NO_DELIVERY_ID',
    });
    expect(stored).not.toHaveProperty('jobId');
  });
  it('does not create or verify a user for an invalid, expired or consumed challenge', async () => {
    redis.eval.mockResolvedValueOnce(0);
    await expect(auth.verify({ phone, code: '123456' })).rejects.toThrow('Incorrect or expired');
    expect(db.user.upsert).not.toHaveBeenCalled();
  });
  it('marks phone ownership only after atomic consumption and preserves canonical identity', async () => {
    redis.eval.mockResolvedValueOnce(1);
    const session = vi.spyOn(auth, 'session').mockResolvedValue({
      accessToken: 'test',
      refreshToken: 'test',
      user: { id: 'user-id', phone, name: 'Test player', role: 'PLAYER', points: 0 },
    });
    await auth.verify({ phone: '9801234567', code: '123456', name: 'Test player' });
    expect(db.user.upsert).toHaveBeenCalledWith({
      where: { phone },
      update: { phoneVerifiedAt: expect.any(Date) },
      create: { phone, name: 'Test player', phoneVerifiedAt: expect.any(Date) },
    });
    expect(session).toHaveBeenCalledWith('user-id');
  });
});
