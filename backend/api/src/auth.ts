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
  Patch,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiBody, ApiTags } from '@nestjs/swagger';
import { createHash, createHmac, randomBytes, randomInt } from 'node:crypto';
import type Redis from 'ioredis';
import { z } from 'zod';
import { otpRequestSchema, otpVerifySchema, type User } from '@kheldim/domain';
import { Database, REDIS, ok, secret, production } from './core';
export const Public = () => SetMetadata('public', true);
export type AuthRequest = { user: { id: string; role: string; sessionId: string } };
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
@Injectable()
export class AuthService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
    @Inject(JwtService) private jwt: JwtService,
  ) {}
  private otpKey(phone: string) {
    return `otp:${createHmac('sha256', secret('OTP_SECRET')).update(phone).digest('hex')}`;
  }
  async send(phone: string) {
    const key = this.otpKey(phone);
    if (!(await this.redis.set(`${key}:cooldown`, '1', 'EX', 60, 'NX')))
      throw new HttpException('Please wait a minute before requesting another code', 429);
    const code = String(randomInt(100000, 1000000));
    await this.redis.set(
      key,
      createHmac('sha256', secret('OTP_SECRET')).update(`${phone}:${code}`).digest('hex'),
      'EX',
      300,
    );
    await this.redis.del(`${key}:attempts`);
    if (process.env.SMS_MODE === 'development' && !production())
      return { expiresIn: 300, developmentCode: code };
    try {
      const response = await fetch(process.env.SMS_GATEWAY_URL!, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.SMS_GATEWAY_TOKEN}`,
        },
        body: JSON.stringify({
          to: phone,
          message: `Your Kheldim code is ${code}. Expires in 5 minutes.`,
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('SMS delivery failed');
    } catch {
      await this.redis.del(key);
      throw new HttpExceptionForSms();
    }
    return { expiresIn: 300 };
  }
  async verify(input: z.infer<typeof otpVerifySchema>) {
    const key = this.otpKey(input.phone);
    const candidate = createHmac('sha256', secret('OTP_SECRET'))
      .update(`${input.phone}:${input.code}`)
      .digest('hex');
    const valid = await this.redis.eval(
      "local n=redis.call('INCR',KEYS[2]); redis.call('EXPIRE',KEYS[2],300); if n>5 then redis.call('DEL',KEYS[1]); return 0 end; if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('DEL',KEYS[1]); return 1 end; return 0",
      2,
      key,
      `${key}:attempts`,
      candidate,
    );
    if (valid !== 1) throw new UnauthorizedException('Incorrect or expired verification code');
    const user = await this.db.user.upsert({
      where: { phone: input.phone },
      update: {},
      create: { phone: input.phone, name: input.name ?? 'Kheldim player' },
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
import { ServiceUnavailableException } from '@nestjs/common';
class HttpExceptionForSms extends ServiceUnavailableException {
  constructor() {
    super('Could not deliver your code. Please try again shortly.');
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
  @ApiBody({
    schema: {
      type: 'object',
      required: ['phone'],
      properties: { phone: { type: 'string', example: '+9779800000000' } },
    },
  })
  send(@Body() body: unknown) {
    return this.auth.send(otpRequestSchema.strict().parse(body).phone).then(ok);
  }
  @Public() @Post('otp/verify') verify(@Body() body: unknown) {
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
    await this.db.session.update({
      where: { id: req.user.sessionId },
      data: { revokedAt: new Date() },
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
