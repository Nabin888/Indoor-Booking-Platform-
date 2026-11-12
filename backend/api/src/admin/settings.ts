import {
  Body,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Put,
  Req,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Database, ok } from '../core';
import { audit } from './audit';
import { AdminController, Allow, StepUp, type AdminRequest } from './guard';

const notice = z.object({ enabled: z.boolean(), message: z.string().trim().max(300) }).strict();
export const SETTINGS = {
  /** Shown by the apps; does not stop the API. */
  maintenance: { schema: notice, fallback: { enabled: false, message: '' } },
  /** Emergency control: new bookings and payment intents are refused while enabled. */
  bookingsPaused: { schema: notice, fallback: { enabled: false, message: '' } },
  /** null uses COMMISSION_BPS from the server environment. Applies to new bookings only. */
  commissionBps: {
    schema: z.number().int().min(0).max(5000).nullable(),
    fallback: null as number | null,
  },
  /** Campaigns reaching more people need a second staff member to approve. */
  campaignFourEyesAbove: {
    schema: z.number().int().min(0).max(10_000_000),
    fallback: 2000,
  },
} as const;
export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS)[K]['schema']>;
const isKey = (key: string): key is SettingKey => key in SETTINGS;

@Injectable()
export class PlatformSettings {
  private cache?: { at: number; values: Map<string, unknown> };
  constructor(@Inject(Database) private db: Database) {}
  private async load() {
    if (this.cache && Date.now() - this.cache.at < 10000) return this.cache.values;
    const rows = await this.db.platformSetting.findMany();
    this.cache = { at: Date.now(), values: new Map(rows.map((r) => [r.key, r.value])) };
    return this.cache.values;
  }
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    const stored = (await this.load()).get(key);
    const parsed = SETTINGS[key].schema.safeParse(stored);
    return (parsed.success ? parsed.data : SETTINGS[key].fallback) as SettingValue<K>;
  }
  async all() {
    const entries = await Promise.all(
      (Object.keys(SETTINGS) as SettingKey[]).map(async (key) => [key, await this.get(key)]),
    );
    return Object.fromEntries(entries) as { [K in SettingKey]: SettingValue<K> };
  }
  /** Commission for new bookings. Existing bookings keep the amount recorded when created. */
  async commissionBps() {
    return (await this.get('commissionBps')) ?? Number(process.env.COMMISSION_BPS);
  }
  async set(admin: AdminRequest['admin'], key: string, value: unknown, reason: string) {
    if (!isKey(key)) throw new NotFoundException('Unknown setting');
    const next = SETTINGS[key].schema.parse(value);
    const before = await this.get(key);
    await this.db.$transaction(async (tx) => {
      await tx.platformSetting.upsert({
        where: { key },
        create: { key, value: next as Prisma.InputJsonValue, updatedById: admin.id },
        update: { value: next as Prisma.InputJsonValue, updatedById: admin.id },
      });
      await audit(tx, {
        actorType: 'admin',
        actorId: admin.id,
        action: 'platform.setting_changed',
        entityType: 'PlatformSetting',
        entityId: key,
        before,
        after: next,
        reason,
        requestId: admin.requestId,
      });
    });
    this.cache = undefined;
    return next;
  }
}

@AdminController('Settings')
@Controller('admin/settings')
export class SettingsController {
  constructor(@Inject(PlatformSettings) private settings: PlatformSettings) {}
  @Allow('platform.settings.manage') @Get() async list() {
    return ok({
      values: await this.settings.all(),
      environment: {
        commissionBps: Number(process.env.COMMISSION_BPS),
        advanceBps: Number(process.env.ADVANCE_BPS),
      },
    });
  }
  @Allow('platform.settings.manage') @StepUp() @Put(':key') async set(
    @Req() req: AdminRequest,
    @Param('key') key: string,
    @Body() body: unknown,
  ) {
    const input = z
      .object({ value: z.unknown(), reason: z.string().trim().min(3).max(500) })
      .strict()
      .parse(body);
    return ok(await this.settings.set(req.admin, key, input.value, input.reason));
  }
}
