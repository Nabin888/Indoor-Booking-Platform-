import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { Prisma, type AdminUser } from '@prisma/client';
import { z } from 'zod';
import {
  ADMIN_ROLES,
  effectivePermissions,
  staffChangeDenied,
  type AdminRole,
  type StaffChange,
} from '@kheldim/domain';
import { Database, ok } from '../core';
import { audit } from './audit';
import { newToken, sha256 } from './crypto';
import { AdminController, Allow, StepUp, type AdminIdentity, type AdminRequest } from './guard';

const INVITE_MS = 72 * 3600000;
const RESET_MS = 24 * 3600000;
export const portalUrl = () =>
  (process.env.ADMIN_PORTAL_URL ?? 'http://localhost:3100').replace(/\/+$/, '');

/** Creates a single-use link. Only its digest is stored; the URL is shown once to the issuer. */
export async function issueSetupToken(
  tx: Prisma.TransactionClient,
  adminId: string,
  purpose: 'INVITE' | 'RESET',
  createdById: string | null,
) {
  // A newer link always replaces older unused ones.
  await tx.adminSetupToken.updateMany({
    where: { adminId, usedAt: null },
    data: { usedAt: new Date() },
  });
  const token = newToken();
  const row = await tx.adminSetupToken.create({
    data: {
      adminId,
      tokenHash: sha256(token),
      purpose,
      createdById,
      expiresAt: new Date(Date.now() + (purpose === 'INVITE' ? INVITE_MS : RESET_MS)),
    },
  });
  return { setupUrl: `${portalUrl()}/setup/${token}`, expiresAt: row.expiresAt.toISOString() };
}

export function staffDto(admin: AdminUser & { _count?: { sessions: number } }) {
  return {
    id: admin.id,
    email: admin.email,
    name: admin.name,
    role: admin.role,
    status: admin.status,
    permissions: effectivePermissions(admin.role, admin.permissions),
    grantedPermissions: admin.permissions,
    mfaEnabled: !!admin.mfaEnabledAt,
    lockedUntil: admin.lockedUntil?.toISOString() ?? null,
    lastLoginAt: admin.lastLoginAt?.toISOString() ?? null,
    createdAt: admin.createdAt.toISOString(),
    activeSessions: admin._count?.sessions,
  };
}

@Injectable()
export class StaffService {
  constructor(@Inject(Database) private db: Database) {}

  /**
   * Serializes every change that could affect Super Admin coverage, re-checks the actor's own
   * current authority under the lock, and refuses to leave zero active Super Admins.
   */
  private async guarded<T>(
    actor: AdminIdentity,
    targetId: string | null,
    change: StaffChange,
    apply: (tx: Prisma.TransactionClient, target: AdminUser | null) => Promise<T>,
  ) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "AdminUser" WHERE "role" = 'SUPER_ADMIN' AND "status" = 'ACTIVE' ORDER BY "id" FOR UPDATE`;
        const current = await tx.adminUser.findUnique({ where: { id: actor.id } });
        if (!current || current.status !== 'ACTIVE')
          throw new ForbiddenException('Your staff account is no longer active.');
        const fresh = {
          id: current.id,
          role: current.role,
          permissions: effectivePermissions(current.role, current.permissions),
        };
        const target = targetId ? await tx.adminUser.findUnique({ where: { id: targetId } }) : null;
        if (targetId && !target) throw new NotFoundException('Staff member not found');
        if (
          target &&
          change.role &&
          change.role !== target.role &&
          !fresh.permissions.includes('admin.roles.manage')
        )
          throw new ForbiddenException('Only a Super Admin can change roles.');
        const denied = staffChangeDenied(fresh, target, change);
        if (denied) throw new ForbiddenException(denied);
        if (target?.role === 'SUPER_ADMIN' && target.status === 'ACTIVE') {
          const losesCoverage =
            (change.role && change.role !== 'SUPER_ADMIN') ||
            (change.status && change.status !== 'ACTIVE');
          if (losesCoverage) {
            const supers = await tx.adminUser.count({
              where: { role: 'SUPER_ADMIN', status: 'ACTIVE' },
            });
            if (supers <= 1)
              throw new ConflictException(
                'The last active Super Admin cannot be demoted or suspended. Appoint another Super Admin first.',
              );
          }
        }
        return apply(tx, target);
      },
      { timeout: 15000 },
    );
  }

  list() {
    return this.db.adminUser
      .findMany({
        orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
        include: {
          _count: {
            select: { sessions: { where: { revokedAt: null, expiresAt: { gt: new Date() } } } },
          },
        },
        take: 500,
      })
      .then((rows) => rows.map(staffDto));
  }

  invite(
    actor: AdminIdentity,
    input: { email: string; name: string; role: AdminRole; permissions: string[] },
  ) {
    const permissions = input.role === 'SUPER_ADMIN' ? [] : [...new Set(input.permissions)];
    return this.guarded(actor, null, { role: input.role, permissions }, async (tx) => {
      if (await tx.adminUser.findUnique({ where: { email: input.email } }))
        throw new ConflictException('A staff account with this email already exists.');
      const admin = await tx.adminUser.create({
        data: {
          email: input.email,
          name: input.name,
          role: input.role,
          permissions,
          recoveryCodes: [],
          invitedById: actor.id,
        },
      });
      const link = await issueSetupToken(tx, admin.id, 'INVITE', actor.id);
      await audit(tx, {
        actorType: 'admin',
        actorId: actor.id,
        action: 'admin.staff_invited',
        entityType: 'AdminUser',
        entityId: admin.id,
        after: { email: admin.email, role: admin.role, permissions },
        requestId: actor.requestId,
      });
      return { staff: staffDto(admin), ...link };
    });
  }

  update(
    actor: AdminIdentity,
    id: string,
    input: { role?: AdminRole; permissions?: string[]; reason: string },
  ) {
    return this.guarded(
      actor,
      id,
      { role: input.role, permissions: input.permissions },
      async (tx, target) => {
        const role = input.role ?? target!.role;
        const permissions =
          role === 'SUPER_ADMIN' ? [] : [...new Set(input.permissions ?? target!.permissions)];
        const updated = await tx.adminUser.update({ where: { id }, data: { role, permissions } });
        if (role !== target!.role)
          // A role change takes effect immediately and requires a fresh sign-in.
          await tx.adminSession.updateMany({
            where: { adminId: id, revokedAt: null },
            data: { revokedAt: new Date(), revokedReason: 'role_changed' },
          });
        await audit(tx, {
          actorType: 'admin',
          actorId: actor.id,
          action: role !== target!.role ? 'admin.role_changed' : 'admin.permissions_changed',
          entityType: 'AdminUser',
          entityId: id,
          before: { role: target!.role, permissions: target!.permissions },
          after: { role, permissions },
          reason: input.reason,
          requestId: actor.requestId,
        });
        return staffDto(updated);
      },
    );
  }

  setStatus(actor: AdminIdentity, id: string, status: 'ACTIVE' | 'SUSPENDED', reason: string) {
    return this.guarded(actor, id, { status }, async (tx, target) => {
      if (target!.status === 'INVITED' && status === 'ACTIVE')
        throw new ConflictException('Invited staff become active by accepting their invitation.');
      if (status === 'ACTIVE' && !target!.passwordHash)
        throw new ConflictException('Send a reset link so this person can set up their sign-in.');
      const updated = await tx.adminUser.update({ where: { id }, data: { status } });
      if (status === 'SUSPENDED')
        await tx.adminSession.updateMany({
          where: { adminId: id, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: 'suspended' },
        });
      await audit(tx, {
        actorType: 'admin',
        actorId: actor.id,
        action: status === 'SUSPENDED' ? 'admin.staff_suspended' : 'admin.staff_reactivated',
        entityType: 'AdminUser',
        entityId: id,
        before: { status: target!.status },
        after: { status },
        reason,
        requestId: actor.requestId,
      });
      return staffDto(updated);
    });
  }

  reset(actor: AdminIdentity, id: string, reason: string) {
    return this.guarded(actor, id, {}, async (tx, target) => {
      const link = await issueSetupToken(
        tx,
        id,
        target!.status === 'INVITED' ? 'INVITE' : 'RESET',
        actor.id,
      );
      await audit(tx, {
        actorType: 'admin',
        actorId: actor.id,
        action: 'admin.reset_link_issued',
        entityType: 'AdminUser',
        entityId: id,
        reason,
        requestId: actor.requestId,
      });
      return link;
    });
  }

  revokeSessions(actor: AdminIdentity, id: string, reason: string) {
    return this.guarded(actor, id, {}, async (tx) => {
      const { count } = await tx.adminSession.updateMany({
        where: { adminId: id, revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'revoked_by_admin' },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: actor.id,
        action: 'admin.sessions_revoked',
        entityType: 'AdminUser',
        entityId: id,
        after: { count },
        reason,
        requestId: actor.requestId,
      });
      return { revoked: count };
    });
  }
}

const reason = z.string().trim().min(3, 'Give a short reason').max(500);
@AdminController('Staff')
@Controller('admin/staff')
export class StaffController {
  constructor(@Inject(StaffService) private staff: StaffService) {}
  @Allow('admin.users.view') @Get() list() {
    return this.staff.list().then(ok);
  }
  @Allow('admin.users.manage') @StepUp() @Post() invite(
    @Req() req: AdminRequest,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        email: z.string().trim().toLowerCase().email().max(200),
        name: z.string().trim().min(2).max(80),
        role: z.enum(ADMIN_ROLES),
        permissions: z.array(z.string().max(60)).max(60).default([]),
      })
      .strict()
      .parse(body);
    return this.staff.invite(req.admin, input).then(ok);
  }
  @Allow('admin.users.manage') @StepUp() @Patch(':id') update(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        role: z.enum(ADMIN_ROLES).optional(),
        permissions: z.array(z.string().max(60)).max(60).optional(),
        reason,
      })
      .strict()
      .parse(body);
    return this.staff.update(req.admin, z.string().uuid().parse(id), input).then(ok);
  }
  @Allow('admin.users.manage') @StepUp() @Post(':id/suspend') suspend(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.staff
      .setStatus(req.admin, z.string().uuid().parse(id), 'SUSPENDED', input.reason)
      .then(ok);
  }
  @Allow('admin.users.manage') @StepUp() @Post(':id/reactivate') reactivate(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.staff
      .setStatus(req.admin, z.string().uuid().parse(id), 'ACTIVE', input.reason)
      .then(ok);
  }
  @Allow('admin.users.manage') @StepUp() @Post(':id/reset') reset(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.staff.reset(req.admin, z.string().uuid().parse(id), input.reason).then(ok);
  }
  @Allow('admin.users.manage') @Delete(':id/sessions') revoke(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ reason })
      .strict()
      .parse(body ?? {});
    return this.staff.revokeSessions(req.admin, z.string().uuid().parse(id), input.reason).then(ok);
  }
}
