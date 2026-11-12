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
  it('rejects an invalid, expired or consumed code without touching any account', async () => {
    redis.eval.mockResolvedValueOnce(0);
    await expect(auth.verifyCode(phone, '123456')).rejects.toThrow('Incorrect or expired');
    expect(db.user.upsert).not.toHaveBeenCalled();
  });
});

describe('create account and log in: password, then SMS code', () => {
  const phone = '+9779801234567';
  const password = 'Futsal#2026';
  type Row = Record<string, unknown> & { id: string; phone: string };
  let users: Map<string, Row>;
  let codeOk: boolean;
  let issued: number;
  let auth: AuthService;
  let session: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    vi.stubEnv('SMS_MODE', 'development');
    vi.stubEnv('OTP_DEV_CODE', '123456');
    vi.stubEnv('OTP_SECRET', 'unit-test-only-otp-secret-keep-it-private');
    users = new Map();
    codeOk = true;
    issued = 0;
    const store = new Map<string, string>();
    const byId = (id: string) => [...users.values()].find((u) => u.id === id)!;
    const db = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { phone?: string; id?: string } }) =>
          where.phone ? (users.get(where.phone) ?? null) : byId(where.id!),
        ),
        create: vi.fn(async ({ data }: { data: Row }) => {
          const row = {
            failedLogins: 0,
            lockedUntil: null,
            suspendedAt: null,
            ...data,
            id: `u${users.size + 1}`,
          };
          users.set(row.phone, row);
          return row;
        }),
        update: vi.fn(
          async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
            const row = byId(where.id);
            for (const [k, v] of Object.entries(data))
              row[k] =
                v && typeof v === 'object' && 'increment' in v
                  ? (row[k] as number) + (v.increment as number)
                  : v;
            return row;
          },
        ),
      },
      session: { updateMany: vi.fn() },
      smsDelivery: { upsert: vi.fn() },
      $transaction: vi.fn(async (arg: unknown) =>
        typeof arg === 'function' ? arg(db) : Promise.all(arg as Promise<unknown>[]),
      ),
    };
    const redis = {
      // 4 keys: issue a code; 2 keys: consume it (and lift its resend wait).
      eval: vi.fn(async (_script: string, keys: number) => {
        if (keys === 4) return (issued++, [1, 60]);
        return codeOk ? 1 : 0;
      }),
      set: vi.fn(async (k: string, v: string) => store.set(k, v)),
      get: vi.fn(async (k: string) => store.get(k) ?? null),
      del: vi.fn(async (k: string) => store.delete(k)),
    };
    auth = new AuthService(
      db as unknown as Database,
      redis as unknown as Redis,
      {} as JwtService,
      {} as NestSmsService,
    );
    session = vi.spyOn(auth, 'session').mockResolvedValue({
      accessToken: 'test',
      refreshToken: 'test',
      user: { id: 'u1', phone, name: 'Asha', role: 'PLAYER', points: 0 },
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('creates the account only after the SMS code, and never stores the plain password', async () => {
    await auth.registerStart({ phone, name: 'Asha', password });
    expect(users.size).toBe(0);
    codeOk = false;
    await expect(auth.registerVerify({ phone, code: '000000' })).rejects.toMatchObject({
      status: 401,
    });
    expect(users.size).toBe(0);
    codeOk = true;
    await expect(auth.registerVerify({ phone, code: '123456' })).resolves.toEqual({
      registered: true,
    });
    const row = users.get(phone)!;
    expect(row).toMatchObject({ name: 'Asha', phoneVerifiedAt: expect.any(Date) });
    expect(row.passwordHash).toMatch(/^scrypt\$/);
    expect(JSON.stringify(row)).not.toContain(password);
    // Creating the account does not sign in: the player logs in next.
    expect(session).not.toHaveBeenCalled();
  });
  it('refuses a second account for the same number', async () => {
    await auth.registerStart({ phone, name: 'Asha', password });
    await auth.registerVerify({ phone, code: '123456' });
    await expect(auth.registerStart({ phone, name: 'Other', password })).rejects.toMatchObject({
      status: 409,
    });
  });
  it('lets only registered numbers log in, and sends the code only after the right password', async () => {
    await expect(auth.loginStart({ phone, password })).rejects.toThrow('no account yet');
    await auth.registerStart({ phone, name: 'Asha', password });
    await auth.registerVerify({ phone, code: '123456' });
    const before = issued;
    await expect(auth.loginStart({ phone, password: 'Wrong#2026' })).rejects.toMatchObject({
      status: 401,
    });
    expect(issued).toBe(before);
    await expect(auth.loginVerify({ phone, code: '123456' })).rejects.toThrow('password again');
    await auth.loginStart({ phone, password });
    expect(issued).toBe(before + 1);
    await auth.loginVerify({ phone, code: '123456' });
    expect(session).toHaveBeenLastCalledWith(users.get(phone)!.id);
  });
  it('locks login for 15 minutes after five wrong passwords', async () => {
    await auth.registerStart({ phone, name: 'Asha', password });
    await auth.registerVerify({ phone, code: '123456' });
    for (let n = 0; n < 5; n++)
      await expect(auth.loginStart({ phone, password: 'Wrong#2026' })).rejects.toMatchObject({
        status: 401,
      });
    await expect(auth.loginStart({ phone, password })).rejects.toMatchObject({ status: 429 });
  });
  it('resets a forgotten password with an SMS code and signs out other devices', async () => {
    await auth.registerStart({ phone, name: 'Asha', password });
    await auth.registerVerify({ phone, code: '123456' });
    const oldHash = users.get(phone)!.passwordHash;
    await auth.resetStart(phone);
    await auth.resetVerify({ phone, code: '123456', password: 'NewPass#2027' });
    expect(users.get(phone)!.passwordHash).not.toBe(oldHash);
    await auth.loginStart({ phone, password: 'NewPass#2027' });
  });
});
