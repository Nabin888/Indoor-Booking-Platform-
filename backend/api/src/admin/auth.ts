import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AdminUser } from '@prisma/client';
import type Redis from 'ioredis';
import { z } from 'zod';
import { effectivePermissions } from '@kheldim/domain';
import { Database, REDIS, ok } from '../core';
import { audit } from './audit';
import {
  decrypt,
  encrypt,
  hashPassword,
  keyedHash,
  matchTotp,
  newToken,
  newTotpSecret,
  otpauthUri,
  passwordProblem,
  recoveryCodes,
  recoveryDigest,
  seal,
  sha256,
  unseal,
  verifyPassword,
} from './crypto';
import { ADMIN_SESSION_MS, AdminController, AdminPublic, Allow, type AdminRequest } from './guard';

const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60000;
/**
 * Two-step sign-in (authenticator app) is off unless ADMIN_MFA_REQUIRED=true. When off, staff sign
 * in with email + password and confirm sensitive actions by re-entering their password.
 */
export const mfaRequired = () => process.env.ADMIN_MFA_REQUIRED === 'true';
const email = z.string().trim().toLowerCase().email().max(200);
const password = z.string().min(1).max(200);
const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Enter the 6-digit code');
const generic = () =>
  new UnauthorizedException(
    mfaRequired() ? 'Incorrect email, password or code.' : 'Incorrect email or password.',
  );
const clientIp = (req: { ip?: string; headers: Record<string, unknown> }) =>
  String(req.headers['x-forwarded-for'] ?? req.ip ?? '')
    .split(',')[0]!
    .trim();
type Meta = { ip: string; userAgent: string };
const meta = (req: AdminRequest): Meta => ({
  ip: clientIp(req),
  userAgent: String(req.headers['user-agent'] ?? ''),
});

export function adminProfile(admin: AdminUser) {
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    status: admin.status,
    permissions: effectivePermissions(admin.role, admin.permissions),
    mfaRequired: mfaRequired(),
    mfaEnabled: !!admin.mfaEnabledAt,
    recoveryCodesLeft: admin.recoveryCodes.length,
    lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
  };
}

@Injectable()
export class AdminAuthService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
  ) {}

  /** Per-email attempt ceiling, independent of whether the account exists. */
  private async limit(address: string) {
    const key = `admin-login:{${keyedHash('login-limit', address)}}`;
    const count = await this.redis.incr(key);
    if (count === 1) await this.redis.expire(key, 900);
    if (count > 10)
      throw new HttpException(
        { message: 'Too many sign-in attempts. Try again later.', retryAfterSeconds: 900 },
        429,
      );
  }
  private async fail(admin: AdminUser, ip: string) {
    const failures = admin.failedLogins + 1;
    const lock = failures >= MAX_FAILURES;
    await this.db.$transaction(async (tx) => {
      await tx.adminUser.update({
        where: { id: admin.id },
        data: lock
          ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MS) }
          : { failedLogins: failures },
      });
      if (lock)
        await audit(tx, {
          actorType: 'system',
          actorId: 'admin-auth',
          action: 'admin.account_locked',
          entityType: 'AdminUser',
          entityId: admin.id,
          after: { lockedMinutes: LOCK_MS / 60000, ipHash: ip ? keyedHash('ip', ip) : null },
        });
    });
  }
  private assertUsable(admin: AdminUser | null): asserts admin is AdminUser {
    if (
      !admin ||
      admin.status === 'INVITED' ||
      !admin.passwordHash ||
      (mfaRequired() && !admin.mfaSecret)
    )
      throw generic();
    if (admin.lockedUntil && admin.lockedUntil > new Date())
      throw new HttpException(
        { message: 'Too many sign-in attempts. Try again later.', retryAfterSeconds: 900 },
        429,
      );
  }
  /** One-time use per 30-second step, so an observed code cannot be replayed. */
  private async consumeTotp(admin: AdminUser, candidate: string) {
    if (!admin.mfaSecret) return false;
    const step = matchTotp(decrypt('mfa-secret', admin.mfaSecret), candidate);
    if (step === null) return false;
    return (
      (await this.redis.set(`admin-totp:{${admin.id}}:${step}`, '1', 'EX', 120, 'NX')) === 'OK'
    );
  }
  /** Re-authentication for sensitive actions: authenticator code when required, else password. */
  private async confirmIdentity(admin: AdminUser, proof: { code?: string; password?: string }) {
    const valid = mfaRequired()
      ? !!proof.code && (await this.consumeTotp(admin, proof.code))
      : !!proof.password && (await verifyPassword(proof.password, admin.passwordHash));
    if (!valid) {
      await this.fail(admin, '');
      throw new UnauthorizedException(
        mfaRequired()
          ? 'That code is not valid. Try the current code.'
          : 'That password is not correct.',
      );
    }
  }
  private async openSession(admin: AdminUser, info: Meta, action: string) {
    const token = newToken();
    const session = await this.db.$transaction(async (tx) => {
      const now = new Date();
      await tx.adminUser.update({
        where: { id: admin.id },
        data: { failedLogins: 0, lockedUntil: null, lastLoginAt: now },
      });
      const created = await tx.adminSession.create({
        data: {
          adminId: admin.id,
          tokenHash: sha256(token),
          expiresAt: new Date(now.getTime() + ADMIN_SESSION_MS),
          // Signing in counts as a fresh confirmation for the next 10 minutes.
          stepUpAt: now,
          ipHash: info.ip ? keyedHash('ip', info.ip) : null,
          userAgent: info.userAgent.slice(0, 200) || null,
        },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action,
        entityType: 'AdminSession',
        entityId: created.id,
        after: { method: mfaRequired() ? 'password+authenticator' : 'password' },
      });
      return created;
    });
    const fresh = await this.db.adminUser.findUniqueOrThrow({ where: { id: admin.id } });
    return { token, expiresAt: session.expiresAt.toISOString(), admin: adminProfile(fresh) };
  }

  async login(input: { email: string; password: string }, info: Meta) {
    await this.limit(input.email);
    const admin = await this.db.adminUser.findUnique({ where: { email: input.email } });
    const valid = await verifyPassword(input.password, admin?.passwordHash);
    this.assertUsable(admin);
    if (!valid) {
      await this.fail(admin, info.ip);
      throw generic();
    }
    if (admin.status === 'SUSPENDED')
      throw new ForbiddenException('This staff account is suspended. Contact a Super Admin.');
    if (!mfaRequired())
      return {
        mfaRequired: false as const,
        ...(await this.openSession(admin, info, 'admin.login')),
      };
    return {
      mfaRequired: true as const,
      challenge: seal(
        'mfa-challenge',
        { adminId: admin.id, changed: admin.passwordChangedAt?.getTime() ?? 0 },
        5 * 60000,
      ),
    };
  }

  async completeMfa(
    input: { challenge: string; code?: string; recoveryCode?: string },
    info: Meta,
  ) {
    if (!mfaRequired()) throw new NotFoundException('Two-step sign-in is turned off.');
    const claim = unseal<{ adminId: string; changed: number }>('mfa-challenge', input.challenge);
    if (!claim) throw new UnauthorizedException('Sign-in expired. Please start again.');
    const admin = await this.db.adminUser.findUnique({ where: { id: claim.adminId } });
    this.assertUsable(admin);
    if (admin.status !== 'ACTIVE' || (admin.passwordChangedAt?.getTime() ?? 0) !== claim.changed)
      throw new UnauthorizedException('Sign-in expired. Please start again.');
    if (input.code) {
      if (!(await this.consumeTotp(admin, input.code))) {
        await this.fail(admin, info.ip);
        throw generic();
      }
      return this.openSession(admin, info, 'admin.login');
    }
    if (input.recoveryCode) {
      const digest = recoveryDigest(input.recoveryCode);
      // Conditional update: two concurrent uses of one recovery code cannot both succeed.
      const used = await this.db.$executeRaw`
        UPDATE "AdminUser" SET "recoveryCodes" = array_remove("recoveryCodes", ${digest})
        WHERE "id" = ${admin.id}::uuid AND ${digest} = ANY("recoveryCodes")`;
      if (!used) {
        await this.fail(admin, info.ip);
        throw generic();
      }
      return this.openSession(admin, info, 'admin.login_recovery_code');
    }
    throw generic();
  }

  async stepUp(identity: AdminRequest['admin'], proof: { code?: string; password?: string }) {
    const admin = await this.db.adminUser.findUniqueOrThrow({ where: { id: identity.id } });
    await this.confirmIdentity(admin, proof);
    const stepUpAt = new Date();
    await this.db.adminSession.update({ where: { id: identity.sessionId }, data: { stepUpAt } });
    return { stepUpAt: stepUpAt.toISOString() };
  }

  async changePassword(
    identity: AdminRequest['admin'],
    input: { currentPassword: string; newPassword: string; code?: string },
  ) {
    const admin = await this.db.adminUser.findUniqueOrThrow({ where: { id: identity.id } });
    if (!(await verifyPassword(input.currentPassword, admin.passwordHash)))
      throw new UnauthorizedException('Your current password is incorrect.');
    if (mfaRequired() && !(input.code && (await this.consumeTotp(admin, input.code))))
      throw new UnauthorizedException('That code is not valid. Try the current code.');
    const problem = passwordProblem(input.newPassword, admin.email);
    if (problem) throw new ConflictException(problem);
    const passwordHash = await hashPassword(input.newPassword);
    await this.db.$transaction(async (tx) => {
      await tx.adminUser.update({
        where: { id: admin.id },
        data: { passwordHash, passwordChangedAt: new Date() },
      });
      // Every other session ends; this one continues.
      await tx.adminSession.updateMany({
        where: { adminId: admin.id, revokedAt: null, id: { not: identity.sessionId } },
        data: { revokedAt: new Date(), revokedReason: 'password_changed' },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'admin.password_changed',
        entityType: 'AdminUser',
        entityId: admin.id,
        requestId: identity.requestId,
      });
    });
    return null;
  }

  private async setupToken(token: string) {
    const row = await this.db.adminSetupToken.findUnique({
      where: { tokenHash: sha256(token) },
      include: { admin: true },
    });
    if (!row || row.usedAt || row.expiresAt <= new Date())
      throw new NotFoundException(
        'This link is invalid or has expired. Ask a Super Admin for a new one.',
      );
    return row;
  }
  async describeSetup(token: string) {
    const row = await this.setupToken(token);
    return {
      email: row.admin.email,
      name: row.admin.name,
      purpose: row.purpose,
      mfa: mfaRequired(),
    };
  }
  /** Authenticator enrollment (only when two-step sign-in is required), sealed to this link. */
  async beginSetup(token: string) {
    if (!mfaRequired()) throw new NotFoundException('Two-step sign-in is turned off.');
    const row = await this.setupToken(token);
    const secret = newTotpSecret();
    return {
      secret,
      otpauthUri: otpauthUri(secret, row.admin.email),
      enrollment: seal('mfa-enrollment', { tokenId: row.id, secret }, 20 * 60000),
    };
  }
  /** Sets the password (and authenticator, when required). Consumes the link exactly once. */
  async completeSetup(
    token: string,
    input: { password: string; enrollment?: string; code?: string },
  ) {
    const row = await this.setupToken(token);
    let secret: string | null = null;
    if (mfaRequired()) {
      const enrollment = input.enrollment
        ? unseal<{ tokenId: string; secret: string }>('mfa-enrollment', input.enrollment)
        : null;
      if (!enrollment || enrollment.tokenId !== row.id)
        throw new ConflictException('Authenticator setup expired. Reload the page and scan again.');
      if (!input.code || matchTotp(enrollment.secret, input.code) === null)
        throw new UnauthorizedException('That code is not valid. Check your authenticator app.');
      secret = enrollment.secret;
    }
    const problem = passwordProblem(input.password, row.admin.email);
    if (problem) throw new ConflictException(problem);
    const passwordHash = await hashPassword(input.password);
    const codes = secret ? recoveryCodes() : [];
    await this.db.$transaction(async (tx) => {
      const claimed = await tx.adminSetupToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (!claimed.count) throw new ConflictException('This link was already used.');
      await tx.adminUser.update({
        where: { id: row.adminId },
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          // A reset replaces any previous authenticator.
          mfaSecret: secret ? encrypt('mfa-secret', secret) : null,
          mfaEnabledAt: secret ? new Date() : null,
          recoveryCodes: codes.map(recoveryDigest),
          failedLogins: 0,
          lockedUntil: null,
          // A reset never reactivates a suspended account.
          ...(row.admin.status === 'INVITED' ? { status: 'ACTIVE' as const } : {}),
        },
      });
      await tx.adminSession.updateMany({
        where: { adminId: row.adminId, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'credentials_reset' },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: row.adminId,
        action: row.purpose === 'INVITE' ? 'admin.invite_accepted' : 'admin.credentials_reset',
        entityType: 'AdminUser',
        entityId: row.adminId,
      });
    });
    return { recoveryCodes: codes };
  }

  async regenerateRecoveryCodes(identity: AdminRequest['admin']) {
    if (!mfaRequired()) throw new ConflictException('Two-step sign-in is turned off.');
    const codes = recoveryCodes();
    await this.db.$transaction(async (tx) => {
      await tx.adminUser.update({
        where: { id: identity.id },
        data: { recoveryCodes: codes.map(recoveryDigest) },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: identity.id,
        action: 'admin.recovery_codes_regenerated',
        entityType: 'AdminUser',
        entityId: identity.id,
        requestId: identity.requestId,
      });
    });
    return { recoveryCodes: codes };
  }
}

const proofSchema = z
  .object({ code: code.optional(), password: password.optional() })
  .strict()
  .refine((v) => !!v.code || !!v.password, 'Enter your password');

@AdminController('Authentication')
@Controller('admin/auth')
export class AdminAuthController {
  constructor(
    @Inject(AdminAuthService) private auth: AdminAuthService,
    @Inject(Database) private db: Database,
  ) {}
  @AdminPublic()
  @Post('login')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  login(@Body() body: unknown, @Req() req: AdminRequest) {
    const input = z.object({ email, password }).strict().parse(body);
    return this.auth.login(input, meta(req)).then(ok);
  }
  @AdminPublic()
  @Post('mfa')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  mfa(@Body() body: unknown, @Req() req: AdminRequest) {
    const input = z
      .object({
        challenge: z.string().min(20).max(2000),
        code: code.optional(),
        recoveryCode: z.string().trim().max(20).optional(),
      })
      .strict()
      .refine((v) => !!v.code !== !!v.recoveryCode, 'Enter an authenticator or recovery code')
      .parse(body);
    return this.auth.completeMfa(input, meta(req)).then(ok);
  }
  @AdminPublic()
  @Get('setup/:token')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  describeSetup(@Param('token') token: string) {
    return this.auth.describeSetup(z.string().min(20).max(200).parse(token)).then(ok);
  }
  @AdminPublic()
  @Post('setup/:token/mfa')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  beginSetup(@Param('token') token: string) {
    return this.auth.beginSetup(z.string().min(20).max(200).parse(token)).then(ok);
  }
  @AdminPublic()
  @Post('setup/:token')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  completeSetup(@Param('token') token: string, @Body() body: unknown) {
    const input = z
      .object({
        password: z.string().max(200),
        enrollment: z.string().min(20).max(2000).optional(),
        code: code.optional(),
      })
      .strict()
      .parse(body);
    return this.auth.completeSetup(z.string().min(20).max(200).parse(token), input).then(ok);
  }

  @Allow('self')
  @Get('me')
  async me(@Req() req: AdminRequest) {
    const admin = await this.db.adminUser.findUniqueOrThrow({ where: { id: req.admin.id } });
    return ok({ ...adminProfile(admin), stepUpAt: req.admin.stepUpAt?.toISOString() ?? null });
  }
  @Allow('self')
  @Post('logout')
  async logout(@Req() req: AdminRequest) {
    await this.db.adminSession.updateMany({
      where: { id: req.admin.sessionId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'logout' },
    });
    return ok(null);
  }
  @Allow('self')
  @Post('step-up')
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  stepUp(@Req() req: AdminRequest, @Body() body: unknown) {
    return this.auth.stepUp(req.admin, proofSchema.parse(body)).then(ok);
  }
  @Allow('self')
  @Post('password')
  changePassword(@Req() req: AdminRequest, @Body() body: unknown) {
    const input = z
      .object({
        currentPassword: password,
        newPassword: z.string().max(200),
        code: code.optional(),
      })
      .strict()
      .parse(body);
    return this.auth.changePassword(req.admin, input).then(ok);
  }
  @Allow('self')
  @Post('recovery-codes')
  async recovery(@Req() req: AdminRequest, @Body() body: unknown) {
    // Requires a fresh code in the request itself, not only a recent step-up.
    await this.auth.stepUp(req.admin, proofSchema.parse(body));
    return ok(await this.auth.regenerateRecoveryCodes(req.admin));
  }
  @Allow('self')
  @Get('sessions')
  async sessions(@Req() req: AdminRequest) {
    const rows = await this.db.adminSession.findMany({
      where: { adminId: req.admin.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
      take: 50,
    });
    return ok(
      rows.map((s) => ({
        id: s.id,
        current: s.id === req.admin.sessionId,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        userAgent: s.userAgent,
      })),
    );
  }
  @Allow('self')
  @Delete('sessions/:id')
  async revoke(@Req() req: AdminRequest, @Param('id') id: string) {
    const changed = await this.db.adminSession.updateMany({
      where: { id: z.string().uuid().parse(id), adminId: req.admin.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'revoked_by_owner' },
    });
    if (!changed.count) throw new NotFoundException('Session not found');
    return ok(null);
  }
}
