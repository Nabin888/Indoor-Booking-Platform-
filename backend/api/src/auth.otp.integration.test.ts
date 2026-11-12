import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import Redis from 'ioredis';
import { AuthService } from './auth';
import { Database } from './core';
import { NestSmsError, NestSmsService } from './nestsms';

describe.skipIf(process.env.RUN_INTEGRATION !== 'true')(
  'real Redis OTP concurrency and expiry',
  () => {
    const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
    });
    const otpSecret = `integration-only-otp-${randomUUID()}`;
    const keys = new Set<string>();
    const canonical = (phone: string) => (phone.startsWith('+977') ? phone : `+977${phone}`);
    const keyFor = (phone: string) => {
      const key = `otp:{${createHmac('sha256', otpSecret).update(canonical(phone)).digest('hex')}}`;
      [key, `${key}:cooldown`, `${key}:hour`, `${key}:day`].forEach((value) => keys.add(value));
      return key;
    };
    let phone = '';
    let sentCode = '';
    let auth: AuthService;
    let sms: { assertOtpConfigured: ReturnType<typeof vi.fn>; sendOtp: ReturnType<typeof vi.fn> };
    let userUpsert: ReturnType<typeof vi.fn>;
    beforeAll(async () => {
      await redis.connect();
    });
    beforeEach(() => {
      vi.stubEnv('OTP_SECRET', otpSecret);
      vi.stubEnv('SMS_MODE', 'nestsms');
      phone = `+97798${String(randomInt(100_000_000)).padStart(8, '0')}`;
      keyFor(phone);
      sms = {
        assertOtpConfigured: vi.fn(),
        sendOtp: vi.fn().mockImplementation(async (_phone: string, code: string) => {
          sentCode = code;
          return { status: 'queued' };
        }),
      };
      userUpsert = vi.fn().mockResolvedValue({ id: 'test-user' });
      auth = new AuthService(
        {
          user: { upsert: userUpsert },
          smsDelivery: { upsert: vi.fn().mockResolvedValue({}) },
        } as unknown as Database,
        redis,
        {} as JwtService,
        sms as unknown as NestSmsService,
      );
      vi.spyOn(auth, 'session').mockResolvedValue({
        accessToken: 'test',
        refreshToken: 'test',
        user: { id: 'test-user', name: 'Test', phone, role: 'PLAYER', points: 0 },
      });
    });
    afterEach(async () => {
      if (keys.size) await redis.del(...keys);
      keys.clear();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });
    afterAll(async () => {
      await redis.quit();
    });

    it('persists only a hash for five minutes, enforces cooldown, and consumes a code once', async () => {
      await auth.send(phone);
      const key = keyFor(phone);
      const challenge = await redis.hgetall(key);
      expect(challenge.digest).toMatch(/^[a-f0-9]{64}$/);
      expect(Object.values(challenge)).not.toContain(sentCode);
      expect(await redis.ttl(key)).toBeGreaterThanOrEqual(299);
      await expect(auth.send(phone)).rejects.toMatchObject({ status: 429 });
      await auth.verifyCode(phone, sentCode);
      await expect(auth.verifyCode(phone, sentCode)).rejects.toMatchObject({ status: 401 });
    });
    it('lifts the resend wait once a code is used, so log in can follow create account', async () => {
      await auth.send(phone);
      await auth.verifyCode(phone, sentCode);
      await expect(auth.send(phone)).resolves.toEqual({ expiresIn: 300, resendAfter: 60 });
      expect(sms.sendOtp).toHaveBeenCalledTimes(2);
    });
    it('rejects an expired code without verifying the phone', async () => {
      await auth.send(phone);
      await redis.pexpire(keyFor(phone), 1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await expect(auth.verifyCode(phone, sentCode)).rejects.toMatchObject({ status: 401 });
    });
    it('invalidates a challenge after five failed attempts, including its correct code', async () => {
      await auth.send(phone);
      const wrong = sentCode === '111111' ? '222222' : '111111';
      for (let n = 0; n < 5; n++)
        await expect(auth.verifyCode(phone, wrong)).rejects.toMatchObject({ status: 401 });
      await expect(auth.verifyCode(phone, sentCode)).rejects.toMatchObject({ status: 401 });
    });
    it('allows only one successful concurrent verification', async () => {
      await auth.send(phone);
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, () => auth.verifyCode(phone, sentCode)),
      );
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    });
    it('atomically issues just one challenge for simultaneous requests', async () => {
      const results = await Promise.allSettled(Array.from({ length: 6 }, () => auth.send(phone)));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(sms.sendOtp).toHaveBeenCalledTimes(1);
    });
    it('replaces the previous code and enforces the rolling per-phone hourly limit', async () => {
      await auth.send(phone);
      const key = keyFor(phone);
      const previous = sentCode;
      await redis.del(`${key}:cooldown`);
      await auth.send(phone);
      if (previous !== sentCode)
        await expect(auth.verifyCode(phone, previous)).rejects.toMatchObject({ status: 401 });
      for (let n = 2; n < 5; n++) {
        await redis.del(`${key}:cooldown`);
        await auth.send(phone);
      }
      await redis.del(`${key}:cooldown`);
      await expect(auth.send(phone)).rejects.toMatchObject({ status: 429 });
      expect(sms.sendOtp).toHaveBeenCalledTimes(5);
    });
    it('purges expired sliding-window entries while enforcing the daily limit', async () => {
      const key = keyFor(phone);
      for (let n = 0; n < 5; n++) await redis.zadd(`${key}:hour`, Date.now() - 3600001, `old-${n}`);
      await auth.send(phone);
      expect(await redis.zcard(`${key}:hour`)).toBe(1);
      await redis.del(`${key}:cooldown`, `${key}:hour`, `${key}:day`);
      for (let n = 0; n < 10; n++) await redis.zadd(`${key}:day`, Date.now(), `recent-${n}`);
      await expect(auth.send(phone)).rejects.toMatchObject({ status: 429 });
      expect(sms.sendOtp).toHaveBeenCalledTimes(1);
    });
    it('shares the IP request limit across different phone numbers', async () => {
      const ip = '192.0.2.123';
      const ipKey = `otp-ip:{${createHmac('sha256', otpSecret).update(ip).digest('hex')}}`;
      keys.add(`${ipKey}:minute`);
      keys.add(`${ipKey}:hour`);
      for (let n = 0; n < 5; n++) {
        const other = `+97797${String(randomInt(100_000_000)).padStart(8, '0')}`;
        keyFor(other);
        await auth.send(other, ip);
      }
      await expect(auth.send(phone, ip)).rejects.toMatchObject({ status: 429 });
      expect(sms.sendOtp).toHaveBeenCalledTimes(5);
    });
    it('keeps a replacement challenge if an older rejected request finishes late', async () => {
      let rejectFirst!: (reason: unknown) => void;
      const pending = new Promise((_resolve, reject) => {
        rejectFirst = reject;
      });
      sms.sendOtp.mockImplementationOnce(() => pending);
      const first = auth.send(phone);
      await vi.waitFor(() => expect(sms.sendOtp).toHaveBeenCalledTimes(1));
      await redis.del(`${keyFor(phone)}:cooldown`);
      await auth.send(phone);
      const current = sentCode;
      rejectFirst(new NestSmsError('INSUFFICIENT_BALANCE'));
      await expect(first).rejects.toMatchObject({ status: 503 });
      await expect(auth.verifyCode(phone, current)).resolves.toBeDefined();
    });
    it('retains a possibly delivered code on ambiguous provider timeout without a resend', async () => {
      sms.sendOtp.mockImplementationOnce(async (_phone: string, code: string) => {
        sentCode = code;
        throw new NestSmsError('TIMEOUT', false, true);
      });
      await expect(auth.send(phone)).rejects.toMatchObject({ status: 503 });
      await auth.verifyCode(phone, sentCode);
      expect(sms.sendOtp).toHaveBeenCalledTimes(1);
    });
  },
);
