import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Prisma, type VenueStatus } from '@prisma/client';
import type { Response } from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { dateAfter, phoneSchema, priceFor } from '@kheldim/domain';
import { Database, ok } from '../core';
import type { AuthRequest } from '../auth';
import { enqueuePush } from '../push-events';
import { audit } from './audit';
import { AdminController, Allow, StepUp, type AdminRequest } from './guard';

const uploadDir = () => path.resolve(process.env.UPLOAD_DIR ?? '.data/private-uploads');
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const DOCUMENT_KINDS = [
  'BUSINESS_REGISTRATION',
  'PAN_VAT',
  'OWNER_ID',
  'VENUE_PHOTO',
  'OTHER',
] as const;
const EDITABLE: VenueStatus[] = ['DRAFT', 'CHANGES_REQUESTED'];
const IN_REVIEW: VenueStatus[] = ['SUBMITTED', 'UNDER_REVIEW'];

const httpsImage = z.union([
  z.literal(''),
  z
    .string()
    .url()
    .max(500)
    .regex(/^https:\/\//, 'Use an https:// image URL'),
]);
const courtSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    sportId: z.string().trim().min(1).max(50),
    format: z.string().trim().min(1).max(60),
    /** Paisa per hour. */
    basePrice: z.number().int().min(10000).max(5_000_000),
  })
  .strict();
const detailsSchema = z
  .object({
    businessName: z.string().trim().min(2).max(120),
    contactName: z.string().trim().min(2).max(80),
    contactPhone: phoneSchema,
    contactEmail: z.string().trim().toLowerCase().email().max(200).optional(),
    registrationNumber: z.string().trim().max(60).optional(),
    panNumber: z.string().trim().max(30).optional(),
    address: z.string().trim().min(3).max(200),
    settlementMethod: z.enum(['ESEWA', 'BANK']),
    settlementAccountName: z.string().trim().min(2).max(120),
    // Only the last four digits are stored; full account details are verified offline.
    settlementAccountLast4: z.string().regex(/^\d{4}$/, 'Enter the last 4 digits only'),
  })
  .strict();
const applicationFields = z
  .object({
    name: z.string().trim().min(3).max(100),
    location: z.string().trim().min(3).max(160),
    city: z.string().trim().min(2).max(60),
    // Nepal's bounding box: rejects swapped or default coordinates.
    latitude: z.number().min(26.3).max(30.5),
    longitude: z.number().min(80).max(88.3),
    image: httpsImage.default(''),
    amenities: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    cancellationHours: z.number().int().min(0).max(168).default(24),
    openingHour: z.number().int().min(0).max(23),
    closingHour: z.number().int().min(1).max(24),
    courts: z.array(courtSchema).min(1).max(20),
    details: detailsSchema,
  })
  .strict();
const hoursInOrder = (v: { openingHour: number; closingHour: number }) =>
  v.openingHour < v.closingHour;
const HOURS_MESSAGE = { message: 'Closing time must be after opening time', path: ['closingHour'] };
export const applicationSchema = applicationFields.refine(hoursInOrder, HOURS_MESSAGE);
/** Staff onboarding adds the owner's identity; still strict, so unknown keys are rejected. */
export const staffApplicationSchema = applicationFields
  .extend({ ownerName: z.string().trim().min(2).max(80), ownerPhone: phoneSchema })
  .strict()
  .refine(hoursInOrder, HOURS_MESSAGE);
type Application = z.infer<typeof applicationSchema>;

const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'venue';

/** Checks the file's leading bytes; the client-supplied MIME type is never trusted. */
export function sniffDocument(buffer: Buffer) {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (
    buffer.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

async function assertSports(db: Prisma.TransactionClient, courts: Application['courts']) {
  const ids = [...new Set(courts.map((c) => c.sportId))];
  const found = await db.sport.count({ where: { id: { in: ids } } });
  if (found !== ids.length) throw new BadRequestException('Choose sports from the Kheldim list.');
}
function venueFields(input: Application) {
  return {
    name: input.name,
    location: input.location,
    city: input.city,
    latitude: input.latitude,
    longitude: input.longitude,
    image: input.image,
    amenities: input.amenities,
    cancellationHours: input.cancellationHours,
    openingHour: input.openingHour,
    closingHour: input.closingHour,
    application: input.details as Prisma.InputJsonValue,
  };
}
async function replaceCourts(
  tx: Prisma.TransactionClient,
  venueId: string,
  courts: Application['courts'],
) {
  const used = await tx.slot.count({ where: { court: { venueId } } });
  if (used) throw new ConflictException('Courts with time slots cannot be replaced.');
  await tx.court.deleteMany({ where: { venueId } });
  await tx.court.createMany({
    data: courts.map((court, index) => ({ ...court, id: `${venueId}-c${index + 1}`, venueId })),
  });
}

/** Creates Nepal-time hourly slots for approved venues with opening hours, 14 days ahead. */
@Injectable()
export class SlotPlanner implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  constructor(@Inject(Database) private db: Database) {}
  onModuleInit() {
    if (process.env.SLOT_PLANNER_ENABLED === 'false') return;
    this.timer = setInterval(
      () => void this.plan().catch(() => console.error('Slot planning deferred')),
      3600000,
    );
    this.timer.unref();
    void this.plan().catch(() => console.error('Slot planning deferred'));
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async plan(venueId?: string, days = 14) {
    const venues = await this.db.venue.findMany({
      where: {
        status: 'APPROVED',
        openingHour: { not: null },
        closingHour: { not: null },
        ...(venueId ? { id: venueId } : {}),
      },
      include: { courts: { where: { active: true } }, priceRules: true },
    });
    let created = 0;
    const now = Date.now();
    for (const venue of venues) {
      const data: Prisma.SlotCreateManyInput[] = [];
      for (let day = 0; day < days; day++) {
        const date = dateAfter(day);
        for (let hour = venue.openingHour!; hour < venue.closingHour!; hour++) {
          const startsAt = new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+05:45`);
          if (startsAt.getTime() <= now) continue;
          for (const court of venue.courts)
            data.push({
              courtId: court.id,
              startsAt,
              endsAt: new Date(startsAt.getTime() + 3600000),
              price: priceFor(court.basePrice, venue.priceRules, court.id, date, hour),
            });
        }
      }
      if (data.length)
        created += (await this.db.slot.createMany({ data, skipDuplicates: true })).count;
    }
    return created;
  }
}

type Transition = {
  from: VenueStatus[];
  to: VenueStatus;
  action: string;
  needsReason: boolean;
  notify?: { title: string; body: string };
};
export const TRANSITIONS = {
  'start-review': {
    from: ['SUBMITTED'],
    to: 'UNDER_REVIEW',
    action: 'venue.review_started',
    needsReason: false,
  },
  'request-changes': {
    from: IN_REVIEW,
    to: 'CHANGES_REQUESTED',
    action: 'venue.changes_requested',
    needsReason: true,
    notify: {
      title: 'Changes needed for your venue',
      body: 'Open Kheldim to see what to update before approval.',
    },
  },
  approve: {
    from: IN_REVIEW,
    to: 'APPROVED',
    action: 'venue.approved',
    needsReason: false,
    notify: {
      title: 'Your venue is approved',
      body: 'Players can now find and book your venue on Kheldim.',
    },
  },
  reject: {
    from: IN_REVIEW,
    to: 'REJECTED',
    action: 'venue.rejected',
    needsReason: true,
    notify: {
      title: 'Venue application update',
      body: 'Your venue application was not approved. Open Kheldim for details.',
    },
  },
  suspend: {
    from: ['APPROVED'],
    to: 'SUSPENDED',
    action: 'venue.suspended',
    needsReason: true,
    notify: {
      title: 'Venue bookings paused',
      body: 'New bookings for your venue are paused. Open Kheldim for details.',
    },
  },
  reactivate: {
    from: ['SUSPENDED'],
    to: 'APPROVED',
    action: 'venue.reactivated',
    needsReason: true,
    notify: {
      title: 'Venue bookings resumed',
      body: 'Players can book your venue on Kheldim again.',
    },
  },
} satisfies Record<string, Transition>;
export type TransitionName = keyof typeof TRANSITIONS;

@Injectable()
export class VenueReviewService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(SlotPlanner) private planner: SlotPlanner,
  ) {}

  async transition(
    admin: AdminRequest['admin'],
    id: string,
    name: TransitionName,
    reason?: string,
  ) {
    const rule: Transition = TRANSITIONS[name];
    if (rule.needsReason && !reason?.trim()) throw new BadRequestException('A reason is required.');
    const venue = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Venue" WHERE "id" = ${id} FOR UPDATE`;
      const venue = await tx.venue.findUnique({
        where: { id },
        include: { courts: true, owner: true },
      });
      if (!venue) throw new NotFoundException('Venue not found');
      if (!rule.from.includes(venue.status))
        throw new ConflictException(
          `A ${venue.status.toLowerCase().replace('_', ' ')} venue cannot move to ${rule.to.toLowerCase().replace('_', ' ')}.`,
        );
      if (
        rule.to === 'APPROVED' &&
        (!venue.courts.some((c) => c.active) || venue.openingHour === null)
      )
        throw new ConflictException(
          'A venue needs at least one active court and opening hours before approval.',
        );
      const updated = await tx.venue.update({
        where: { id },
        data: {
          status: rule.to,
          statusReason: reason?.trim() || null,
          reviewedAt: new Date(),
        },
      });
      if (rule.to === 'APPROVED' && venue.owner.role === 'PLAYER')
        await tx.user.update({ where: { id: venue.ownerId }, data: { role: 'VENUE_OWNER' } });
      const event = await tx.venueReviewEvent.create({
        data: {
          venueId: id,
          actorType: 'admin',
          actorId: admin.id,
          fromStatus: venue.status,
          toStatus: rule.to,
          reason: reason?.trim() || null,
        },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: rule.action,
        entityType: 'Venue',
        entityId: id,
        before: { status: venue.status },
        after: { status: rule.to },
        reason,
        requestId: admin.requestId,
      });
      if (rule.notify)
        await enqueuePush(tx, {
          userId: venue.ownerId,
          reference: `venue-review:${event.id}`,
          type: 'venue_status',
          targetId: id,
          ...rule.notify,
        });
      return updated;
    });
    if (venue.status === 'APPROVED') await this.planner.plan(id).catch(() => undefined);
    return venue;
  }

  async adminCreate(
    admin: AdminRequest['admin'],
    input: Application & { ownerName: string; ownerPhone: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await assertSports(tx, input.courts);
      const owner = await tx.user.upsert({
        where: { phone: input.ownerPhone },
        update: {},
        create: { phone: input.ownerPhone, name: input.ownerName },
      });
      const id = `${slug(input.name)}-${randomBytes(3).toString('hex')}`;
      const venue = await tx.venue.create({
        data: {
          id,
          ownerId: owner.id,
          ...venueFields(input),
          status: 'SUBMITTED',
          submittedAt: new Date(),
        },
      });
      await replaceCourts(tx, id, input.courts);
      await tx.venueReviewEvent.create({
        data: {
          venueId: id,
          actorType: 'admin',
          actorId: admin.id,
          toStatus: 'SUBMITTED',
          reason: 'Onboarded by Kheldim staff',
        },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'venue.onboarded_by_staff',
        entityType: 'Venue',
        entityId: id,
        after: { name: venue.name, ownerId: owner.id, courts: input.courts.length },
        requestId: admin.requestId,
      });
      return venue;
    });
  }

  async adminEdit(
    admin: AdminRequest['admin'],
    id: string,
    input: Partial<
      Pick<
        Application,
        | 'name'
        | 'location'
        | 'city'
        | 'image'
        | 'amenities'
        | 'cancellationHours'
        | 'openingHour'
        | 'closingHour'
      >
    > & {
      featured?: boolean;
      reason: string;
    },
  ) {
    return this.db.$transaction(async (tx) => {
      const before = await tx.venue.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Venue not found');
      const { reason, ...changes } = input;
      const opening = changes.openingHour ?? before.openingHour;
      const closing = changes.closingHour ?? before.closingHour;
      if (
        (opening === null) !== (closing === null) ||
        (opening !== null && closing !== null && opening >= closing)
      )
        throw new BadRequestException('Closing time must be after opening time.');
      const venue = await tx.venue.update({ where: { id }, data: changes });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'venue.details_edited',
        entityType: 'Venue',
        entityId: id,
        before: Object.fromEntries(
          Object.keys(changes).map((k) => [k, before[k as keyof typeof before]]),
        ),
        after: changes,
        reason,
        requestId: admin.requestId,
      });
      return venue;
    });
  }
}

const reason = z.string().trim().min(3).max(500);
const venueId = z.string().min(1).max(120);
@AdminController('Venues')
@Controller('admin/venues')
export class AdminVenuesController {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(VenueReviewService) private reviews: VenueReviewService,
  ) {}
  @Allow('venues.view') @Get() async list(@Query() query: unknown) {
    const q = z
      .object({
        status: z
          .enum([
            'DRAFT',
            'SUBMITTED',
            'UNDER_REVIEW',
            'CHANGES_REQUESTED',
            'APPROVED',
            'REJECTED',
            'SUSPENDED',
            'PENDING',
          ])
          .optional(),
        q: z.string().trim().max(100).optional(),
        page: z.coerce.number().int().min(1).max(1000).default(1),
        pageSize: z.coerce.number().int().min(5).max(100).default(25),
      })
      .parse(query);
    const where: Prisma.VenueWhereInput = {
      ...(q.status === 'PENDING'
        ? { status: { in: IN_REVIEW } }
        : q.status
          ? { status: q.status }
          : {}),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: 'insensitive' } },
              { city: { contains: q.q, mode: 'insensitive' } },
              { owner: { phone: { contains: q.q } } },
            ],
          }
        : {}),
    };
    const [total, rows, counts] = await Promise.all([
      this.db.venue.count({ where }),
      this.db.venue.findMany({
        where,
        include: {
          owner: { select: { id: true, name: true, phone: true } },
          _count: { select: { courts: true, bookings: true, documents: true } },
        },
        orderBy: [{ submittedAt: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.db.venue.groupBy({ by: ['status'], _count: { _all: true } }),
    ]);
    return ok({
      total,
      page: q.page,
      pageSize: q.pageSize,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])),
      rows: rows.map((v) => ({
        id: v.id,
        name: v.name,
        city: v.city,
        location: v.location,
        status: v.status,
        statusReason: v.statusReason,
        featured: v.featured,
        submittedAt: v.submittedAt?.toISOString() ?? null,
        reviewedAt: v.reviewedAt?.toISOString() ?? null,
        owner: v.owner,
        courts: v._count.courts,
        bookings: v._count.bookings,
        documents: v._count.documents,
      })),
    });
  }
  @Allow('venues.view') @Get(':id') async detail(@Param('id') id: string) {
    const venue = await this.db.venue.findUnique({
      where: { id: venueId.parse(id) },
      include: {
        owner: { select: { id: true, name: true, phone: true, role: true, createdAt: true } },
        courts: { include: { sport: true } },
        documents: { orderBy: { createdAt: 'desc' } },
        reviews: { orderBy: { createdAt: 'desc' }, take: 100 },
      },
    });
    if (!venue) throw new NotFoundException('Venue not found');
    const [upcoming, staff] = await Promise.all([
      this.db.booking.count({
        where: { venueId: venue.id, status: 'CONFIRMED', startsAt: { gt: new Date() } },
      }),
      this.db.adminUser.findMany({
        where: {
          id: { in: venue.reviews.filter((r) => r.actorType === 'admin').map((r) => r.actorId) },
        },
        select: { id: true, name: true },
      }),
    ]);
    const names = new Map(staff.map((s) => [s.id, s.name]));
    return ok({
      ...venue,
      upcomingConfirmedBookings: upcoming,
      documents: venue.documents.map(({ storageKey: _key, ...doc }) => doc),
      reviews: venue.reviews.map((r) => ({
        ...r,
        actorName: r.actorType === 'admin' ? (names.get(r.actorId) ?? 'Staff') : 'Venue owner',
      })),
    });
  }
  @Allow('venues.view', 'venues.documents.view') @Get(':id/documents/:documentId') async document(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Param('documentId') documentId: string,
    @Res() res: Response,
  ) {
    const doc = await this.db.venueDocument.findFirst({
      where: { id: z.string().uuid().parse(documentId), venueId: venueId.parse(id) },
    });
    if (!doc) throw new NotFoundException('Document not found');
    const file = await readFile(path.join(uploadDir(), doc.storageKey)).catch(() => null);
    if (!file)
      throw new NotFoundException('The stored file is missing. Ask the owner to upload it again.');
    await this.db.$transaction((tx) =>
      audit(tx, {
        actorType: 'admin',
        actorId: req.admin.id,
        action: 'venue.document_viewed',
        entityType: 'VenueDocument',
        entityId: doc.id,
        requestId: req.admin.requestId,
      }),
    );
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${doc.fileName.replace(/[^\w.-]/g, '_')}"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.send(file);
  }
  @Allow('venues.review') @Post() async create(@Req() req: AdminRequest, @Body() body: unknown) {
    const input = staffApplicationSchema.parse(body);
    return ok(await this.reviews.adminCreate(req.admin, input));
  }
  @Allow('venues.review') @Patch(':id') async edit(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({
        name: z.string().trim().min(3).max(100).optional(),
        location: z.string().trim().min(3).max(160).optional(),
        city: z.string().trim().min(2).max(60).optional(),
        image: httpsImage.optional(),
        amenities: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
        cancellationHours: z.number().int().min(0).max(168).optional(),
        openingHour: z.number().int().min(0).max(23).optional(),
        closingHour: z.number().int().min(1).max(24).optional(),
        featured: z.boolean().optional(),
        reason,
      })
      .strict()
      .parse(body);
    return ok(await this.reviews.adminEdit(req.admin, venueId.parse(id), input));
  }
  @Allow('venues.review') @Post(':id/start-review') startReview(
    @Req() req: AdminRequest,
    @Param('id') id: string,
  ) {
    return this.reviews.transition(req.admin, venueId.parse(id), 'start-review').then(ok);
  }
  @Allow('venues.review') @Post(':id/request-changes') requestChanges(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.reviews
      .transition(req.admin, venueId.parse(id), 'request-changes', input.reason)
      .then(ok);
  }
  @Allow('venues.approve') @StepUp() @Post(':id/approve') approve(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ reason: z.string().trim().max(500).optional() })
      .strict()
      .parse(body ?? {});
    return this.reviews.transition(req.admin, venueId.parse(id), 'approve', input.reason).then(ok);
  }
  @Allow('venues.approve') @StepUp() @Post(':id/reject') reject(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.reviews.transition(req.admin, venueId.parse(id), 'reject', input.reason).then(ok);
  }
  @Allow('venues.suspend') @StepUp() @Post(':id/suspend') suspend(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.reviews.transition(req.admin, venueId.parse(id), 'suspend', input.reason).then(ok);
  }
  @Allow('venues.suspend') @StepUp() @Post(':id/reactivate') reactivate(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const input = z.object({ reason }).strict().parse(body);
    return this.reviews
      .transition(req.admin, venueId.parse(id), 'reactivate', input.reason)
      .then(ok);
  }
}

/** Reference lists for staff forms (sport and venue pickers). Not sensitive. */
@AdminController('Catalog')
@Controller('admin/catalog')
export class AdminCatalogController {
  constructor(@Inject(Database) private db: Database) {}
  @Allow('self') @Get('sports') sports() {
    return this.db.sport.findMany({ orderBy: { name: 'asc' } }).then(ok);
  }
  @Allow('self') @Get('venues') venues() {
    return this.db.venue
      .findMany({
        where: { status: 'APPROVED' },
        select: { id: true, name: true, city: true },
        orderBy: { name: 'asc' },
        take: 1000,
      })
      .then(ok);
  }
}

/** Venue owners (any signed-in player) apply, upload documents and submit for review. */
@ApiTags('Venue applications')
@ApiBearerAuth()
@Controller('owner/applications')
export class VenueApplicationsController {
  constructor(@Inject(Database) private db: Database) {}
  private async mine(userId: string, id: string) {
    const venue = await this.db.venue.findUnique({ where: { id: venueId.parse(id) } });
    if (!venue || venue.ownerId !== userId) throw new NotFoundException('Application not found');
    return venue;
  }
  @Get() async list(@Req() req: AuthRequest) {
    const rows = await this.db.venue.findMany({
      where: { ownerId: req.user.id },
      include: {
        courts: true,
        documents: {
          select: { id: true, kind: true, fileName: true, size: true, createdAt: true },
        },
        reviews: {
          orderBy: { createdAt: 'desc' },
          take: 20,
          select: { toStatus: true, reason: true, createdAt: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return ok(rows);
  }
  @Post() async create(@Req() req: AuthRequest, @Body() body: unknown) {
    const input = applicationSchema.parse(body);
    const drafts = await this.db.venue.count({
      where: {
        ownerId: req.user.id,
        status: { in: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED'] },
      },
    });
    if (drafts >= 5)
      throw new ConflictException('Finish your open applications before starting another.');
    return ok(
      await this.db.$transaction(async (tx) => {
        await assertSports(tx, input.courts);
        const id = `${slug(input.name)}-${randomBytes(3).toString('hex')}`;
        const venue = await tx.venue.create({
          data: { id, ownerId: req.user.id, ...venueFields(input), status: 'DRAFT' },
        });
        await replaceCourts(tx, id, input.courts);
        await tx.venueReviewEvent.create({
          data: { venueId: id, actorType: 'owner', actorId: req.user.id, toStatus: 'DRAFT' },
        });
        return venue;
      }),
    );
  }
  @Patch(':id') async update(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const venue = await this.mine(req.user.id, id);
    const input = applicationSchema.parse(body);
    return ok(
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Venue" WHERE "id" = ${venue.id} FOR UPDATE`;
        const current = await tx.venue.findUniqueOrThrow({ where: { id: venue.id } });
        if (!EDITABLE.includes(current.status))
          throw new ConflictException(
            'This application is being reviewed and cannot be edited now.',
          );
        await assertSports(tx, input.courts);
        await replaceCourts(tx, venue.id, input.courts);
        return tx.venue.update({ where: { id: venue.id }, data: venueFields(input) });
      }),
    );
  }
  @Post(':id/documents')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 } }))
  async upload(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file?: { originalname: string; size: number; buffer: Buffer },
  ) {
    const venue = await this.mine(req.user.id, id);
    if (!EDITABLE.includes(venue.status))
      throw new ConflictException(
        'Documents can be added while the application is a draft or needs changes.',
      );
    const { kind } = z.object({ kind: z.enum(DOCUMENT_KINDS) }).parse(body);
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file to upload.');
    const mimeType = sniffDocument(file.buffer);
    if (!mimeType) throw new BadRequestException('Upload a PDF, JPEG, PNG or WebP file.');
    if ((await this.db.venueDocument.count({ where: { venueId: venue.id } })) >= 20)
      throw new ConflictException('An application can have at most 20 documents.');
    const storageKey = randomUUID();
    await mkdir(uploadDir(), { recursive: true, mode: 0o700 });
    await writeFile(path.join(uploadDir(), storageKey), file.buffer, { mode: 0o600, flag: 'wx' });
    const doc = await this.db.venueDocument.create({
      data: {
        venueId: venue.id,
        kind,
        fileName: path.basename(file.originalname).slice(0, 120) || 'document',
        mimeType,
        size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
        storageKey,
        uploadedById: req.user.id,
      },
    });
    const { storageKey: _key, ...safe } = doc;
    return ok(safe);
  }
  @Post(':id/submit') async submit(@Req() req: AuthRequest, @Param('id') id: string) {
    const venue = await this.mine(req.user.id, id);
    return ok(
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Venue" WHERE "id" = ${venue.id} FOR UPDATE`;
        const current = await tx.venue.findUniqueOrThrow({
          where: { id: venue.id },
          include: { _count: { select: { courts: true, documents: true } } },
        });
        if (!EDITABLE.includes(current.status))
          throw new ConflictException('This application was already submitted.');
        if (!current._count.courts) throw new ConflictException('Add at least one court.');
        if (!current._count.documents)
          throw new ConflictException('Upload at least one verification document.');
        await tx.venueReviewEvent.create({
          data: {
            venueId: venue.id,
            actorType: 'owner',
            actorId: req.user.id,
            fromStatus: current.status,
            toStatus: 'SUBMITTED',
          },
        });
        return tx.venue.update({
          where: { id: venue.id },
          data: { status: 'SUBMITTED', submittedAt: new Date(), statusReason: null },
        });
      }),
    );
  }
}
