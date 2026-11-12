import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { effectivePermissions, type AdminRole, type Permission } from '@kheldim/domain';
import { Database, REDIS } from '../core';
import { adminKeyConfigured, sha256 } from './crypto';

export const ADMIN_IDLE_MS = 30 * 60000;
export const ADMIN_SESSION_MS = 12 * 3600000;
export const STEP_UP_MS = 10 * 60000;
export const ADMIN = 'adminRoute';
export const ADMIN_PUBLIC = 'adminPublic';
export const PERMISSIONS = 'adminPermissions';
export const STEP_UP = 'adminStepUp';

export type AdminIdentity = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  permissions: Permission[];
  sessionId: string;
  stepUpAt: Date | null;
  requestId: string;
};
export type AdminRequest = { admin: AdminIdentity; ip?: string; headers: Record<string, unknown> };

/** Marks a controller as admin-only. The customer SessionGuard skips it; AdminGuard owns it. */
export const AdminController = (tag: string) =>
  applyDecorators(SetMetadata(ADMIN, true), ApiTags(`Admin · ${tag}`), ApiBearerAuth());
/** Sign-in and invite acceptance. Rate limited by the default throttler, not by session. */
export const AdminPublic = () => SetMetadata(ADMIN_PUBLIC, true);
/** Every listed permission is required. An admin route without @Allow is refused. */
export const Allow = (...permissions: (Permission | 'self')[]) =>
  applyDecorators(SetMetadata(PERMISSIONS, permissions), SkipThrottle());
/** Requires a fresh MFA confirmation (within 10 minutes) for sensitive changes. */
export const StepUp = () => SetMetadata(STEP_UP, true);
export const isAdminRoute = (reflector: Reflector, ctx: ExecutionContext) =>
  !!reflector.getAllAndOverride<boolean>(ADMIN, [ctx.getHandler(), ctx.getClass()]);

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private reflector: Reflector,
    @Inject(Database) private db: Database,
    @Inject(REDIS) private redis: Redis,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    if (!isAdminRoute(this.reflector, ctx)) return true;
    if (!adminKeyConfigured())
      throw new ServiceUnavailableException('The admin portal is not configured on this server.');
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(ADMIN_PUBLIC, targets)) return true;
    const req = ctx.switchToHttp().getRequest();
    const token = String(req.headers.authorization ?? '').match(
      /^Bearer ([A-Za-z0-9_-]{20,200})$/,
    )?.[1];
    if (!token) throw new UnauthorizedException('Please sign in to the admin portal.');
    const session = await this.db.adminSession.findUnique({
      where: { tokenHash: sha256(token) },
      include: { admin: true },
    });
    const now = Date.now();
    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now ||
      session.lastSeenAt.getTime() + ADMIN_IDLE_MS <= now ||
      session.admin.status !== 'ACTIVE'
    )
      throw new UnauthorizedException('Your admin session ended. Please sign in again.');
    const required = this.reflector.getAllAndOverride<(Permission | 'self')[]>(
      PERMISSIONS,
      targets,
    );
    // Fail closed: a route that forgot to declare its permission is not reachable.
    if (!required?.length) throw new ForbiddenException('This action is not available.');
    const permissions = effectivePermissions(session.admin.role, session.admin.permissions);
    const missing = required.find((p) => p !== 'self' && !permissions.includes(p));
    if (missing)
      throw new HttpException(
        { message: 'You do not have permission for this action.', reason: 'PERMISSION_DENIED' },
        403,
      );
    if (
      this.reflector.getAllAndOverride<boolean>(STEP_UP, targets) &&
      (!session.stepUpAt || session.stepUpAt.getTime() + STEP_UP_MS <= now)
    )
      throw new HttpException(
        {
          message: 'Confirm with your authenticator code to continue.',
          reason: 'STEP_UP_REQUIRED',
        },
        403,
      );
    // Per-session ceiling. Admin traffic arrives through the portal server, so IP limits would
    // make all staff share a single bucket.
    const bucket = `admin-rate:{${session.id}}:${Math.floor(now / 60000)}`;
    const count = await this.redis.incr(bucket);
    if (count === 1) await this.redis.expire(bucket, 120);
    if (count > 600)
      throw new HttpException(
        { message: 'Too many requests. Please slow down.', retryAfterSeconds: 60 },
        429,
      );
    if (now - session.lastSeenAt.getTime() > 60000)
      await this.db.adminSession.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(now) },
      });
    const header = String(req.headers['x-request-id'] ?? '');
    req.admin = {
      id: session.admin.id,
      email: session.admin.email,
      name: session.admin.name,
      role: session.admin.role,
      permissions,
      sessionId: session.id,
      stepUpAt: session.stepUpAt,
      requestId: /^[A-Za-z0-9-]{8,64}$/.test(header) ? header : randomUUID(),
    } satisfies AdminIdentity;
    return true;
  }
}
