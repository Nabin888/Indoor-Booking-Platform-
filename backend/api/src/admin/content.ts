import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Announcement, Prisma } from '@prisma/client';
import type { Response } from 'express';
import { z } from 'zod';
import { parseDeepLink } from '@kheldim/domain';
import { Database, ok } from '../core';
import { Public, type AuthRequest } from '../auth';
import { audit } from './audit';
import { AdminController, Allow, type AdminRequest } from './guard';

export const deepLink = z
  .string()
  .trim()
  .max(160)
  .refine(
    (v) => parseDeepLink(v) !== null,
    'Choose an in-app destination such as /book or /venue/<id>',
  );
export const httpsUrl = z
  .string()
  .trim()
  .url()
  .max(500)
  .regex(/^https:\/\//, 'Use an https:// URL');
const fields = z
  .object({
    title: z.string().trim().min(3).max(80),
    body: z.string().trim().min(3).max(600),
    kind: z.enum(['PROMOTION', 'FEATURE', 'EVENT', 'POLICY', 'MAINTENANCE', 'CRITICAL']),
    placement: z.enum(['HOME_BANNER', 'CARD', 'POPUP']),
    audience: z.enum(['ALL', 'PLAYERS', 'VENUE_OWNERS']).default('ALL'),
    priority: z.number().int().min(0).max(100).default(0),
    imageUrl: httpsUrl.nullable().default(null),
    ctaLabel: z.string().trim().min(2).max(30).nullable().default(null),
    ctaLink: deepLink.nullable().default(null),
    publishAt: z.coerce.date().nullable().default(null),
    expiresAt: z.coerce.date().nullable().default(null),
    frequency: z.enum(['ALWAYS', 'ONCE_PER_USER', 'ONCE_PER_SESSION']).default('ALWAYS'),
    dismissible: z.boolean().default(true),
  })
  .strict();
type Fields = z.infer<typeof fields>;
function rules(value: {
  kind: string;
  dismissible: boolean;
  ctaLabel: string | null;
  ctaLink: string | null;
  publishAt: Date | null;
  expiresAt: Date | null;
}) {
  // Routine marketing must always be dismissible; only critical notices may persist.
  if (!value.dismissible && !['CRITICAL', 'MAINTENANCE'].includes(value.kind))
    throw new ConflictException('Only critical or maintenance notices can be non-dismissible.');
  if (!!value.ctaLabel !== !!value.ctaLink)
    throw new ConflictException('A button needs both a label and a destination.');
  if (value.publishAt && value.expiresAt && value.expiresAt <= value.publishAt)
    throw new ConflictException('The expiry must be after the publish time.');
}
export function announcementState(
  a: Pick<Announcement, 'status' | 'publishAt' | 'expiresAt'>,
  now = new Date(),
) {
  if (a.status !== 'PUBLISHED') return a.status;
  if (a.expiresAt && a.expiresAt <= now) return 'EXPIRED';
  if (a.publishAt && a.publishAt > now) return 'SCHEDULED';
  return 'LIVE';
}
const publicFields = (a: Announcement) => ({
  id: a.id,
  version: a.version,
  title: a.title,
  body: a.body,
  kind: a.kind,
  placement: a.placement,
  priority: a.priority,
  imageUrl: a.imageUrl,
  ctaLabel: a.ctaLabel,
  ctaLink: a.ctaLink,
  frequency: a.frequency,
  dismissible: a.dismissible,
  expiresAt: a.expiresAt?.toISOString() ?? null,
});

@Injectable()
export class ContentService {
  constructor(@Inject(Database) private db: Database) {}
  live(audiences: string[]) {
    const now = new Date();
    return this.db.announcement
      .findMany({
        where: {
          status: 'PUBLISHED',
          audience: { in: audiences },
          AND: [
            { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
            { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          ],
        },
        orderBy: [{ priority: 'desc' }, { publishAt: 'desc' }],
        take: 20,
      })
      .then((rows) => rows.map(publicFields));
  }
  private async change(
    admin: AdminRequest['admin'],
    id: string,
    action: string,
    data: (before: Announcement) => Prisma.AnnouncementUpdateInput,
    reason?: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Announcement" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const before = await tx.announcement.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Announcement not found');
      const next = data(before);
      const after = await tx.announcement.update({
        where: { id },
        data: { ...next, version: { increment: 1 }, updatedById: admin.id },
      });
      rules(after);
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action,
        entityType: 'Announcement',
        entityId: id,
        before,
        after,
        reason,
        requestId: admin.requestId,
      });
      return { ...after, state: announcementState(after) };
    });
  }
  async create(admin: AdminRequest['admin'], input: Fields) {
    rules(input);
    return this.db.$transaction(async (tx) => {
      const created = await tx.announcement.create({
        data: { ...input, status: 'DRAFT', createdById: admin.id, updatedById: admin.id },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'announcement.created',
        entityType: 'Announcement',
        entityId: created.id,
        after: created,
        requestId: admin.requestId,
      });
      return { ...created, state: announcementState(created) };
    });
  }
  update(admin: AdminRequest['admin'], id: string, input: Partial<Fields>, reason?: string) {
    return this.change(
      admin,
      id,
      'announcement.updated',
      (before) => {
        if (before.status === 'ARCHIVED')
          throw new ConflictException('Archived announcements cannot be edited.');
        return input;
      },
      reason,
    );
  }
  publish(admin: AdminRequest['admin'], id: string, publishAt: Date | null) {
    return this.change(admin, id, 'announcement.published', (before) => {
      if (before.status === 'ARCHIVED')
        throw new ConflictException('Archived announcements cannot be published.');
      return { status: 'PUBLISHED', publishAt: publishAt ?? before.publishAt ?? new Date() };
    });
  }
  archive(admin: AdminRequest['admin'], id: string, reason: string) {
    return this.change(admin, id, 'announcement.archived', () => ({ status: 'ARCHIVED' }), reason);
  }
}

@AdminController('Announcements')
@Controller('admin/announcements')
export class AdminContentController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(ContentService) private content: ContentService,
  ) {}
  @Allow('announcements.manage') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({ placement: z.enum(['HOME_BANNER', 'CARD', 'POPUP']).optional() })
      .parse(query);
    const rows = await this.db.announcement.findMany({
      where: q.placement ? { placement: q.placement } : {},
      orderBy: [{ updatedAt: 'desc' }],
      take: 300,
    });
    return ok(rows.map((a) => ({ ...a, state: announcementState(a) })));
  }
  @Allow('announcements.manage') @Get(':id/history') async history(@Param('id') id: string) {
    const rows = await this.db.auditEvent.findMany({
      where: { entityType: 'Announcement', entityId: z.string().uuid().parse(id) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const staff = await this.db.adminUser.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.actorId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((s) => [s.id, s.name]));
    return ok(rows.map((r) => ({ ...r, actorName: names.get(r.actorId) ?? r.actorId })));
  }
  @Allow('announcements.manage') @Post() create(@Req() req: AdminRequest, @Body() body: unknown) {
    return this.content.create(req.admin, fields.parse(body)).then(ok);
  }
  @Allow('announcements.manage') @Patch(':id') update(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = fields
      .partial()
      .extend({ reason: z.string().trim().max(500).optional() })
      .strict()
      .parse(body);
    const { reason, ...changes } = input;
    return this.content.update(req.admin, z.string().uuid().parse(id), changes, reason).then(ok);
  }
  @Allow('announcements.manage') @Post(':id/publish') publish(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ publishAt: z.coerce.date().nullable().default(null) })
      .strict()
      .parse(body ?? {});
    return this.content.publish(req.admin, z.string().uuid().parse(id), input.publishAt).then(ok);
  }
  @Allow('announcements.manage') @Post(':id/archive') archive(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ reason: z.string().trim().min(3).max(500) })
      .strict()
      .parse(body);
    return this.content.archive(req.admin, z.string().uuid().parse(id), input.reason).then(ok);
  }
}

@ApiTags('Content')
@Controller()
export class ContentController {
  constructor(@Inject(ContentService) private content: ContentService) {}
  /** Published player content. Short public caching keeps app start fast. */
  @Public() @Get('content/announcements') async announcements(
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return ok(await this.content.live(['ALL', 'PLAYERS']));
  }
  @ApiBearerAuth() @Get('owner/content/announcements') async owner(@Req() req: AuthRequest) {
    if (req.user.role !== 'VENUE_OWNER')
      throw new ForbiddenException('Venue owner access required');
    return ok(await this.content.live(['ALL', 'VENUE_OWNERS']));
  }
}
