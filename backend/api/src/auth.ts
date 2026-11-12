import {
  CanActivate,
  Controller,
  ExecutionContext,
  Get,
  Inject,
  Injectable,
  Post,
  Body,
  Req,
  SetMetadata,
  UnauthorizedException,
  HttpException,
  ServiceUnavailableException,
  Patch,
  ForbiddenException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type Redis from 'ioredis';
import type { Request } from 'express';
import { z } from 'zod';
import {
  codeSchema,
  loginStartSchema,
  normalizeNepalPhone,
  otpRequestSchema,
  registerStartSchema,
  resetVerifySchema,
  type User,
} from '@kheldim/domain';
import { Database, REDIS, ok, secret } from './core';
import { NestSmsError, NestSmsService } from './nestsms';
import { isAdminRoute } from './admin/guard';
import { hashPassword, verifyPassword } from './admin/crypto';
export const Public = () => SetMetadata('public', true);
export type AuthRequest = { user: { id: string; role: string; sessionId: string } };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const clientIp = (req: Request) => req.ip ?? req.socket?.remoteAddress;
/** How long the first half of a sign-in (password checked, sign-up details) waits for the code. */
const FLOW_SECONDS = 600;
const LOCK_AFTER = 5;
const LOCK_SECONDS = 15 * 60;
/**
 * Development-only sign-in code (OTP_DEV_CODE) for local testing without an SMS provider.
 * Ignored unless SMS_MODE=development and NODE_ENV is not production; startup refuses it in production.
 */
export function developmentOtpCode() {
  const code = process.env.OTP_DEV_CODE ?? '';
  return process.env.NODE_ENV !== 'production' &&
    process.env.SMS_MODE === 'development' &&
    /^\d{6}$/.test(code)
    ? code
    : null;
}
export const OTP_EXPIRES_SECONDS = 300;
export const OTP_RESEND_SECONDS = 60;
// A single Lua operation invalidates the old challenge and starts its limits together.
const ISSUE_OTP = `
local cooldown=redis.call('TTL',KEYS[2])
if cooldown>0 then return {0,cooldown} end
local clock=redis.call('TIME'); local now=tonumber(clock[1])*1000+math.floor(tonumber(clock[2])/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',now-3600000)
redis.call('ZREMRANGEBYSCORE',KEYS[4],'-inf',now-86400000)
if redis.call('ZCARD',KEYS[3])>=5 then
  local oldest=redis.call('ZRANGE',KEYS[3],0,0,'WITHSCORES')
  return {-1,math.max(1,math.ceil((tonumber(oldest[2])+3600000-now)/1000))}
end
if redis.call('ZCARD',KEYS[4])>=10 then
  local oldest=redis.call('ZRANGE',KEYS[4],0,0,'WITHSCORES')
  return {-1,math.max(1,math.ceil((tonumber(oldest[2])+86400000-now)/1000))}
end
redis.call('ZADD',KEYS[3],now,ARGV[2]); redis.call('EXPIRE',KEYS[3],3600)
redis.call('ZADD',KEYS[4],now,ARGV[2]); redis.call('EXPIRE',KEYS[4],86400)
redis.call('SET',KEYS[2],'1','EX',60)
redis.call('DEL',KEYS[1])
redis.call('HSET',KEYS[1],'digest',ARGV[1],'challengeId',ARGV[2],'attempts',0)
redis.call('EXPIRE',KEYS[1],300)
return {1,60}`;
// A used code also lifts the resend wait, so the next step (log in right after creating the
// account) can text a fresh code. The hourly and daily limits still apply.
const CONSUME_OTP = `
local digest=redis.call('HGET',KEYS[1],'digest')
if not digest then return 0 end
local attempts=redis.call('HINCRBY',KEYS[1],'attempts',1)
if attempts>5 then redis.call('DEL',KEYS[1]); return 0 end
if digest==ARGV[1] then redis.call('DEL',KEYS[1],KEYS[2]); return 1 end
if attempts>=5 then redis.call('DEL',KEYS[1]) end
return 0`;
const DISCARD_OTP = `
if redis.call('HGET',KEYS[1],'challengeId')==ARGV[1] then redis.call('DEL',KEYS[1]); return 1 end
return 0`;
const LIMIT_IP = `
if tonumber(redis.call('GET',KEYS[1]) or '0')>=5 then return redis.call('TTL',KEYS[1]) end
if tonumber(redis.call('GET',KEYS[2]) or '0')>=30 then return redis.call('TTL',KEYS[2]) end
local minute=redis.call('INCR',KEYS[1]); if minute==1 then redis.call('EXPIRE',KEYS[1],60) end
local hour=redis.call('INCR',KEYS[2]); if hour==1 then redis.call('EXPIRE',KEYS[2],3600) end
return 0`;
@Injectable()
export class AuthService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
    @Inject(JwtService) private jwt: JwtService,
    @Inject(NestSmsService) private sms: NestSmsService,
  ) {}
  private otpKey(phone: string) {
    return `otp:{${createHmac('sha256', secret('OTP_SECRET')).update(phone).digest('hex')}}`;
  }
  async send(phone: string, ip?: string) {
    phone = normalizeNepalPhone(phone);
    const devCode = developmentOtpCode();
    if (process.env.SMS_MODE !== 'nestsms' && !devCode)
      throw new ServiceUnavailableException(
        'Phone verification is not configured yet. Please try again later.',
      );
    if (!devCode)
      try {
        this.sms.assertOtpConfigured();
      } catch {
        throw new ServiceUnavailableException(
          'Phone verification is not configured yet. Please try again later.',
        );
      }
    if (ip) {
      const ipKey = `otp-ip:{${createHmac('sha256', secret('OTP_SECRET')).update(ip).digest('hex')}}`;
      const wait = Number(await this.redis.eval(LIMIT_IP, 2, `${ipKey}:minute`, `${ipKey}:hour`));
      if (wait > 0)
        throw new HttpException(
          {
            message: 'Too many verification requests. Please try again later.',
            retryAfterSeconds: wait,
          },
          429,
        );
    }
    const key = this.otpKey(phone);
    const code = devCode ?? String(randomInt(100000, 1000000));
    const challengeId = randomBytes(16).toString('hex');
    const digest = createHmac('sha256', secret('OTP_SECRET'))
      .update(`${phone}:${code}`)
      .digest('hex');
    const [issued, retryAfterSeconds] = (await this.redis.eval(
      ISSUE_OTP,
      4,
      key,
      `${key}:cooldown`,
      `${key}:hour`,
      `${key}:day`,
      digest,
      challengeId,
    )) as [number, number];
    if (issued !== 1)
      throw new HttpException(
        {
          message:
            issued === 0
              ? 'Please wait before requesting another verification code.'
              : 'Too many verification codes requested. Please try again later.',
          retryAfterSeconds: Math.max(1, retryAfterSeconds),
        },
        429,
      );
    // Local development without SMS: the fixed code is accepted and nothing is sent.
    if (devCode) return { expiresIn: OTP_EXPIRES_SECONDS, resendAfter: OTP_RESEND_SECONDS };
    let receipt;
    try {
      receipt = await this.sms.sendOtp(phone, code);
    } catch (error) {
      // Timeouts may have reached the provider. Keep the hash usable, but never retry the send.
      // A rejected older request must not remove a newer challenge issued after its cooldown.
      if (!(error instanceof NestSmsError) || !error.ambiguous) {
        try {
          await this.redis.eval(DISCARD_OTP, 1, key, challengeId);
        } catch {
          /* Keep provider errors private. */
        }
      }
      if (error instanceof NestSmsError && error.code === 'RATE_LIMIT_EXCEEDED')
        throw new HttpException(
          {
            message: 'SMS service is busy. Please try again shortly.',
            retryAfterSeconds: error.retryAfterSeconds ?? 60,
          },
          429,
        );
      throw new ServiceUnavailableException(
        'Could not request your code. If it arrives, you can still verify it. Otherwise try again after a minute.',
      );
    }
    const trackable = Boolean(receipt.messageId || receipt.batchId);
    try {
      await this.db.smsDelivery.upsert({
        where: { reference: `otp:${challengeId}` },
        create: {
          reference: `otp:${challengeId}`,
          purpose: 'OTP',
          messageId: receipt.messageId,
          batchId: receipt.batchId,
          status: 'QUEUED',
          nextStatusAt: trackable ? new Date(Date.now() + 60000) : null,
          lastErrorCode: trackable ? null : 'NO_DELIVERY_ID',
          expiresAt: new Date(Date.now() + 86400000),
        },
        update: {},
      });
    } catch {
      // Delivery telemetry must not invalidate an already accepted verification code.
      console.warn('SMS delivery metadata could not be recorded');
    }
    return { expiresIn: OTP_EXPIRES_SECONDS, resendAfter: OTP_RESEND_SECONDS };
  }
  /** Uses up the number's SMS code once. Wrong, reused or expired codes are rejected. */
  async verifyCode(phone: string, code: string) {
    phone = normalizeNepalPhone(phone);
    const candidate = createHmac('sha256', secret('OTP_SECRET'))
      .update(`${phone}:${code}`)
      .digest('hex');
    const key = this.otpKey(phone);
    const valid = await this.redis.eval(CONSUME_OTP, 2, key, `${key}:cooldown`, candidate);
    if (valid !== 1) throw new UnauthorizedException('Incorrect or expired verification code');
    return true;
  }
  /** Each sign-in step remembers its first half (password checked, sign-up details) for 10 minutes. */
  private flowKey(kind: 'register' | 'login' | 'reset', phone: string) {
    return `auth-${kind}:{${createHmac('sha256', secret('OTP_SECRET')).update(phone).digest('hex')}}`;
  }

  /** Create account, step 1: name, number and password; the account exists only after step 2. */
  async registerStart(input: z.infer<typeof registerStartSchema>, ip?: string) {
    const existing = await this.db.user.findUnique({ where: { phone: input.phone } });
    if (existing?.passwordHash)
      throw new ConflictException('This number already has an account. Please log in.');
    if (existing?.suspendedAt)
      throw new ForbiddenException('This account is suspended. Please contact Kheldim support.');
    const pending = { name: input.name, passwordHash: await hashPassword(input.password) };
    await this.redis.set(
      this.flowKey('register', input.phone),
      JSON.stringify(pending),
      'EX',
      FLOW_SECONDS,
    );
    return this.send(input.phone, ip);
  }
  /**
   * Create account, step 2: the SMS code proves the number, then the account is saved. It does
   * not sign in: the new account logs in like any other (number, password, then a code).
   */
  async registerVerify(input: z.infer<typeof codeSchema>) {
    const key = this.flowKey('register', input.phone);
    const raw = await this.redis.get(key);
    if (!raw) throw new UnauthorizedException('Your sign-up timed out. Please start again.');
    await this.verifyCode(input.phone, input.code);
    await this.redis.del(key);
    const pending = JSON.parse(raw) as { name: string; passwordHash: string };
    const now = new Date();
    const secured = {
      name: pending.name,
      passwordHash: pending.passwordHash,
      passwordChangedAt: now,
      phoneVerifiedAt: now,
      failedLogins: 0,
      lockedUntil: null,
    };
    // Owners and staff added by number (no password yet) claim their existing account here.
    await this.db.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { phone: input.phone } });
      if (existing?.passwordHash)
        throw new ConflictException('This number already has an account. Please log in.');
      return existing
        ? tx.user.update({ where: { id: existing.id }, data: secured })
        : tx.user.create({ data: { phone: input.phone, ...secured } });
    });
    return { registered: true as const };
  }

  /** Log in, step 1: number and password. Five wrong passwords lock login for 15 minutes. */
  async loginStart(input: z.infer<typeof loginStartSchema>, ip?: string) {
    const user = await this.db.user.findUnique({ where: { phone: input.phone } });
    if (user?.lockedUntil && user.lockedUntil > new Date())
      throw new HttpException(
        {
          message: 'Too many wrong passwords. Try again later or reset your password.',
          retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - Date.now()) / 1000),
        },
        429,
      );
    // Always runs the hash check, so unknown numbers take as long as wrong passwords.
    const correct = await verifyPassword(input.password, user?.passwordHash);
    if (!user?.passwordHash)
      throw new UnauthorizedException(
        'This number has no account yet. Tap "Create account" to set one up.',
      );
    if (!correct) {
      const { failedLogins } = await this.db.user.update({
        where: { id: user.id },
        data: { failedLogins: { increment: 1 } },
      });
      if (failedLogins >= LOCK_AFTER)
        await this.db.user.update({
          where: { id: user.id },
          data: { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_SECONDS * 1000) },
        });
      throw new UnauthorizedException('Mobile number or password is incorrect.');
    }
    if (user.suspendedAt)
      throw new ForbiddenException('This account is suspended. Please contact Kheldim support.');
    if (user.failedLogins || user.lockedUntil)
      await this.db.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: null },
      });
    await this.redis.set(this.flowKey('login', input.phone), user.id, 'EX', FLOW_SECONDS);
    return this.send(input.phone, ip);
  }
  /** Log in, step 2: the SMS code, only after the password was right. */
  async loginVerify(input: z.infer<typeof codeSchema>) {
    const key = this.flowKey('login', input.phone);
    const userId = await this.redis.get(key);
    if (!userId) throw new UnauthorizedException('Please enter your password again.');
    await this.verifyCode(input.phone, input.code);
    await this.redis.del(key);
    await this.db.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } });
    return this.session(userId);
  }

  /** Forgot password, step 1: an SMS code to the account's number. */
  async resetStart(phone: string, ip?: string) {
    const user = await this.db.user.findUnique({ where: { phone } });
    if (!user)
      throw new NotFoundException(
        'This number has no account yet. Tap "Create account" to set one up.',
      );
    await this.redis.set(this.flowKey('reset', phone), user.id, 'EX', FLOW_SECONDS);
    return this.send(phone, ip);
  }
  /** Forgot password, step 2: code + new password. Signs out every other device. */
  async resetVerify(input: z.infer<typeof resetVerifySchema>) {
    const key = this.flowKey('reset', input.phone);
    const userId = await this.redis.get(key);
    if (!userId) throw new UnauthorizedException('Your reset timed out. Please start again.');
    await this.verifyCode(input.phone, input.code);
    await this.redis.del(key);
    const now = new Date();
    const passwordHash = await hashPassword(input.password);
    await this.db.$transaction([
      this.db.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          passwordChangedAt: now,
          phoneVerifiedAt: now,
          failedLogins: 0,
          lockedUntil: null,
        },
      }),
      this.db.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return this.session(userId);
  }
  async session(userId: string) {
    const account = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (account.suspendedAt)
      throw new ForbiddenException('This account is suspended. Please contact Kheldim support.');
    const refreshToken = randomBytes(48).toString('base64url');
    const session = await this.db.session.create({
      data: {
        userId,
        refreshHash: hash(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400000),
      },
    });
    const user = await this.profile(userId);
    return {
      accessToken: await this.jwt.signAsync({ sub: userId, role: user.role, sid: session.id }),
      refreshToken,
      user,
    };
  }
  async refresh(token: string) {
    const session = await this.db.session.findUnique({ where: { refreshHash: hash(token) } });
    if (!session || session.revokedAt || session.expiresAt <= new Date())
      throw new UnauthorizedException('Session expired');
    const changed = await this.db.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!changed.count) throw new UnauthorizedException('Refresh token already used');
    return this.session(session.userId);
  }
  async profile(id: string): Promise<User> {
    const user = await this.db.user.findUniqueOrThrow({ where: { id } });
    const [points, staffOf] = await Promise.all([
      this.db.rewardEntry.aggregate({ where: { userId: id }, _sum: { points: true } }),
      this.db.venueStaff.count({ where: { userId: id, venue: { status: 'APPROVED' } } }),
    ]);
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      points: points._sum.points ?? 0,
      // Owners and venue staff can open the turf owner workspace (POS).
      workspace: user.role === 'VENUE_OWNER' || staffOf > 0,
    };
  }
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(JwtService) private jwt: JwtService,
    @Inject(Database) private db: Database,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>('public', [ctx.getHandler(), ctx.getClass()]))
      return true;
    // Admin routes use separate staff sessions, enforced by AdminGuard.
    if (isAdminRoute(this.reflector, ctx)) return true;
    const req = ctx.switchToHttp().getRequest();
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new UnauthorizedException('Please sign in');
    try {
      const claim = await this.jwt.verifyAsync<{ sub: string; sid: string }>(token);
      const session = await this.db.session.findUnique({
        where: { id: claim.sid },
        include: { user: true },
      });
      if (
        !session ||
        session.userId !== claim.sub ||
        session.revokedAt ||
        session.expiresAt <= new Date() ||
        session.user.suspendedAt
      )
        throw new Error();
      req.user = { id: claim.sub, role: session.user.role, sessionId: claim.sid };
      return true;
    } catch {
      throw new UnauthorizedException('Your session expired. Please sign in again.');
    }
  }
}
@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(Database) private db: Database,
  ) {}
  // Create account: name + number + password, then the SMS code.
  @Public()
  @Post('register/start')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  registerStart(@Body() body: unknown, @Req() req: Request) {
    return this.auth
      .registerStart(registerStartSchema.strict().parse(body), clientIp(req))
      .then(ok);
  }
  @Public()
  @Post('register/verify')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  registerVerify(@Body() body: unknown) {
    return this.auth.registerVerify(codeSchema.strict().parse(body)).then(ok);
  }
  // Log in: number + password, then the SMS code.
  @Public()
  @Post('login/start')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['phone', 'password'],
      properties: {
        phone: { type: 'string', example: '+9779800000000' },
        password: { type: 'string' },
      },
    },
  })
  loginStart(@Body() body: unknown, @Req() req: Request) {
    return this.auth.loginStart(loginStartSchema.strict().parse(body), clientIp(req)).then(ok);
  }
  @Public()
  @Post('login/verify')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  loginVerify(@Body() body: unknown) {
    return this.auth.loginVerify(codeSchema.strict().parse(body)).then(ok);
  }
  // Forgot password: SMS code, then a new password.
  @Public()
  @Post('password/reset/start')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  resetStart(@Body() body: unknown, @Req() req: Request) {
    return this.auth
      .resetStart(otpRequestSchema.strict().parse(body).phone, clientIp(req))
      .then(ok);
  }
  @Public()
  @Post('password/reset/verify')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  resetVerify(@Body() body: unknown) {
    return this.auth.resetVerify(resetVerifySchema.strict().parse(body)).then(ok);
  }
  @Public() @Post('refresh') refresh(@Body() body: unknown) {
    return this.auth
      .refresh(
        z
          .object({ refreshToken: z.string().min(20).max(200) })
          .strict()
          .parse(body).refreshToken,
      )
      .then(ok);
  }
  @Post('logout') async logout(@Req() req: AuthRequest) {
    await this.db.$transaction(async (tx) => {
      await tx.session.update({
        where: { id: req.user.sessionId },
        data: { revokedAt: new Date() },
      });
      await tx.pushDevice.updateMany({
        where: { userId: req.user.id, sessionId: req.user.sessionId },
        data: { active: false },
      });
    });
    return ok(null);
  }
}
@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    @Inject(AuthService) private auth: AuthService,
    @Inject(Database) private db: Database,
  ) {}
  @Get('me') me(@Req() req: AuthRequest) {
    return this.auth.profile(req.user.id).then(ok);
  }
  @Patch('me') async update(@Req() req: AuthRequest, @Body() body: unknown) {
    const data = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        // Marketing campaigns respect this; booking and payment updates are always sent.
        marketingPushOptOut: z.boolean().optional(),
      })
      .strict()
      .refine((v) => Object.keys(v).length > 0, 'Nothing to update')
      .parse(body);
    await this.db.user.update({ where: { id: req.user.id }, data });
    return ok(await this.auth.profile(req.user.id));
  }
  @Get('me/rewards') rewards(@Req() req: AuthRequest) {
    return this.db.rewardEntry
      .findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 100 })
      .then(ok);
  }
  @Get('me/notifications') notifications(@Req() req: AuthRequest) {
    return this.db.notification
      .findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 100 })
      .then(ok);
  }
}
