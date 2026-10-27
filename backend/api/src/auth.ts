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
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type Redis from 'ioredis';
import type { Request } from 'express';
import { z } from 'zod';
import { normalizeNepalPhone, otpRequestSchema, otpVerifySchema, type User } from '@kheldim/domain';
import { Database, REDIS, ok, secret } from './core';
import { NestSmsError, NestSmsService } from './nestsms';
export const Public = () => SetMetadata('public', true);
export type AuthRequest = { user: { id: string; role: string; sessionId: string } };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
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
const CONSUME_OTP = `
local digest=redis.call('HGET',KEYS[1],'digest')
if not digest then return 0 end
local attempts=redis.call('HINCRBY',KEYS[1],'attempts',1)
if attempts>5 then redis.call('DEL',KEYS[1]); return 0 end
if digest==ARGV[1] then redis.call('DEL',KEYS[1]); return 1 end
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
    if (process.env.SMS_MODE !== 'nestsms')
      throw new ServiceUnavailableException(
        'Phone verification is not configured yet. Please try again later.',
      );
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
    const code = String(randomInt(100000, 1000000));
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
  async verify(input: z.infer<typeof otpVerifySchema>) {
    input = { ...input, phone: normalizeNepalPhone(input.phone) };
    const key = this.otpKey(input.phone);
    const candidate = createHmac('sha256', secret('OTP_SECRET'))
      .update(`${input.phone}:${input.code}`)
      .digest('hex');
    const valid = await this.redis.eval(CONSUME_OTP, 1, key, candidate);
    if (valid !== 1) throw new UnauthorizedException('Incorrect or expired verification code');
    const user = await this.db.user.upsert({
      where: { phone: input.phone },
      update: { phoneVerifiedAt: new Date() },
      create: {
        phone: input.phone,
        name: input.name ?? 'Kheldim player',
        phoneVerifiedAt: new Date(),
      },
    });
    return this.session(user.id);
  }
  async session(userId: string) {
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
    const points = await this.db.rewardEntry.aggregate({
      where: { userId: id },
      _sum: { points: true },
    });
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      points: points._sum.points ?? 0,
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
        session.expiresAt <= new Date()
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
  @Public()
  @Post('otp/send')
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['phone'],
      properties: { phone: { type: 'string', example: '+9779800000000' } },
    },
  })
  send(@Body() body: unknown, @Req() req: Request) {
    return this.auth
      .send(otpRequestSchema.strict().parse(body).phone, req.ip ?? req.socket?.remoteAddress)
      .then(ok);
  }
  @Public()
  @Post('otp/verify')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  verify(@Body() body: unknown) {
    return this.auth.verify(otpVerifySchema.strict().parse(body)).then(ok);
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
      .object({ name: z.string().trim().min(2).max(80) })
      .strict()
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
