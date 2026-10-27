import { Injectable } from '@nestjs/common';
import { normalizeNepalPhone } from '@kheldim/domain';
import { z } from 'zod';

// Provider contract: https://nestsms.com/docs. Never send this server module to clients.
const BASE_URL = 'https://auth.nestsms.com/api/v1/sms';
const TIMEOUT_MS = 10_000;
const uuid = z.string().uuid();
const sendSchema = z.object({
  success: z.literal(true),
  data: z.object({
    message_id: uuid.optional(),
    batch_id: uuid.optional(),
    job_id: z.string().min(1).max(128).optional(),
  }),
});
const balanceSchema = z.object({
  success: z.literal(true),
  data: z.object({
    balance: z.number().finite().nonnegative(),
    currency: z.string().min(1).max(8),
    per_message_cost: z.number().finite().nonnegative(),
    messages_remaining: z.number().int().nonnegative(),
    usage: z.object({
      total_messages_sent: z.number().int().nonnegative(),
      successful: z.number().int().nonnegative(),
      delivered: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      total_spent: z.number().finite().nonnegative(),
    }),
  }),
});
const optionalDate = z.string().datetime({ offset: true }).nullable().optional();
const statusSchema = z.object({
  success: z.literal(true),
  data: z.object({
    message_id: uuid,
    status: z
      .string()
      .min(1)
      .max(64)
      .regex(/^[a-z_]+$/i),
    sent_at: optionalDate,
    delivered_at: optionalDate,
    failed_at: optionalDate,
    error_code: z
      .string()
      .max(64)
      .regex(/^[a-z0-9_-]+$/i)
      .nullable()
      .optional(),
  }),
});
const errorSchema = z.object({
  success: z.literal(false),
  code: z.string(),
  retry_after: z.number().int().positive().max(86_400).optional(),
});
const providerCodes = new Set([
  'NO_API_KEY',
  'INVALID_API_KEY',
  'API_KEY_EXPIRED',
  'ORG_INACTIVE',
  'IP_RESTRICTED',
  'INSUFFICIENT_PERMISSIONS',
  'MISSING_TO',
  'MISSING_MESSAGE',
  'INVALID_TO_FORMAT',
  'TOO_MANY_RECIPIENTS',
  'MESSAGE_TOO_LONG',
  'NO_SENDER_ID',
  'INVALID_SENDER_ID',
  'INSUFFICIENT_BALANCE',
  'MESSAGE_NOT_FOUND',
  'ACCESS_DENIED',
  'RATE_LIMIT_EXCEEDED',
]);

export type SmsReceipt = {
  messageId?: string;
  batchId?: string;
  // Older documented send responses contain only a queue ID. It is never a status ID.
  jobId?: string;
  status: 'queued';
};
export type SmsDeliveryStatus = {
  messageId: string;
  status: string;
  sentAt?: Date | null;
  deliveredAt?: Date | null;
  failedAt?: Date | null;
  errorCode?: string | null;
};
export type SmsBalance = z.infer<typeof balanceSchema>['data'];

/** Safe metadata only: never attach raw provider responses, request bodies or credentials. */
export class NestSmsError extends Error {
  constructor(
    readonly code: string,
    readonly retryable = false,
    readonly ambiguous = false,
    readonly retryAfterSeconds?: number,
  ) {
    super(`SMS service error: ${code}`);
    this.name = 'NestSmsError';
  }
}

function recipient(phone: string) {
  try {
    return normalizeNepalPhone(phone).slice(4);
  } catch {
    throw new NestSmsError('INVALID_PHONE');
  }
}

function apiKey() {
  const key = process.env.NESTSMS_API_KEY?.trim();
  if (!key || /[\r\n\s]/.test(key)) throw new NestSmsError('CONFIGURATION_MISSING');
  return key;
}

function otpTemplate() {
  const id = uuid.safeParse(process.env.NESTSMS_OTP_TEMPLATE_ID);
  let raw: unknown;
  try {
    raw = JSON.parse(process.env.NESTSMS_OTP_VARIABLES ?? '');
  } catch {
    throw new NestSmsError('OTP_TEMPLATE_CONFIGURATION');
  }
  const variables = z.record(z.string().min(1).max(160)).safeParse(raw);
  if (!id.success || !variables.success) throw new NestSmsError('OTP_TEMPLATE_CONFIGURATION');
  const entries = Object.entries(variables.data);
  if (
    !entries.length ||
    entries.length > 20 ||
    entries.some(
      ([name, value]) =>
        !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(name) || /[\u0000-\u001f]/.test(value),
    ) ||
    entries.filter(([, value]) => value === '$otp').length !== 1
  )
    throw new NestSmsError('OTP_TEMPLATE_CONFIGURATION');
  return { id: id.data, variables: variables.data };
}

@Injectable()
export class NestSmsService {
  assertOtpConfigured() {
    apiKey();
    otpTemplate();
  }

  async sendOtp(phone: string, otp: string): Promise<SmsReceipt> {
    this.assertOtpConfigured();
    if (!/^\d{6}$/.test(otp)) throw new NestSmsError('INVALID_OTP_FORMAT');
    const template = otpTemplate();
    return this.send({
      to: recipient(phone),
      template_id: template.id,
      variables: Object.fromEntries(
        Object.entries(template.variables).map(([name, value]) => [
          name,
          value === '$otp' ? otp : value,
        ]),
      ),
      message_type: 'otp',
    });
  }

  async sendTransactional(phone: string, message: string): Promise<SmsReceipt> {
    // GSM extended characters consume more segments; these are provider character limits.
    const unicode = /[^\x20-\x7E\r\n]/.test(message);
    if (
      !message.trim() ||
      [...message].length > (unicode ? 335 : 720) ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(message)
    )
      throw new NestSmsError('INVALID_MESSAGE');
    return this.send({
      to: recipient(phone),
      message,
      type: unicode ? 'unicode' : 'text',
      message_type: 'transactional',
    });
  }

  async balance(): Promise<SmsBalance> {
    const parsed = balanceSchema.safeParse(await this.request('/balance', 'GET'));
    if (!parsed.success) throw new NestSmsError('INVALID_RESPONSE');
    return parsed.data.data;
  }

  async status(id: string): Promise<SmsDeliveryStatus> {
    if (!uuid.safeParse(id).success) throw new NestSmsError('INVALID_STATUS_ID');
    const parsed = statusSchema.safeParse(
      await this.request(`/status/${encodeURIComponent(id)}`, 'GET'),
    );
    // Undocumented batch aggregate shapes deliberately remain unconfirmed.
    if (!parsed.success || parsed.data.data.message_id !== id)
      throw new NestSmsError('INVALID_STATUS_RESPONSE');
    const data = parsed.data.data;
    const date = (value?: string | null) => (typeof value === 'string' ? new Date(value) : value);
    return {
      messageId: data.message_id,
      status: data.status,
      sentAt: date(data.sent_at),
      deliveredAt: date(data.delivered_at),
      failedAt: date(data.failed_at),
      errorCode: data.error_code,
    };
  }

  private async send(body: Record<string, unknown>): Promise<SmsReceipt> {
    const sender = process.env.NESTSMS_SENDER_ID?.trim();
    if (sender && !/^[a-zA-Z0-9 _-]{1,32}$/.test(sender))
      throw new NestSmsError('SENDER_CONFIGURATION');
    const parsed = sendSchema.safeParse(
      await this.request('/send', 'POST', { ...body, ...(sender ? { sender_id: sender } : {}) }),
    );
    // A send might already be accepted when its response is malformed. Never retry it.
    if (!parsed.success) throw new NestSmsError('INVALID_SEND_RESPONSE', false, true);
    const data = parsed.data.data;
    if (!data.message_id && !data.batch_id && !data.job_id)
      throw new NestSmsError('INVALID_SEND_RESPONSE', false, true);
    return {
      messageId: data.message_id,
      batchId: data.batch_id,
      jobId: data.job_id,
      status: 'queued',
    };
  }

  private async request(
    path: string,
    method: 'GET' | 'POST',
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const key = apiKey();
    const tries = method === 'GET' ? 3 : 1;
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        const response = await fetch(`${BASE_URL}${path}`, {
          method,
          headers: { 'X-API-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: 'error',
        });
        let result: unknown;
        try {
          result = await response.json();
        } catch {
          throw new NestSmsError('INVALID_RESPONSE', method === 'GET', method === 'POST');
        }
        const rejected = errorSchema.safeParse(result);
        if (!response.ok || rejected.success) {
          const code =
            rejected.success && providerCodes.has(rejected.data.code)
              ? rejected.data.code
              : 'PROVIDER_UNAVAILABLE';
          const knownRejection = rejected.success && response.status < 500;
          const rateLimited =
            knownRejection && code === 'RATE_LIMIT_EXCEEDED' && response.status === 429;
          throw new NestSmsError(
            code,
            (method === 'GET' && response.status >= 500) || rateLimited,
            method === 'POST' && !knownRejection,
            rejected.success ? rejected.data.retry_after : undefined,
          );
        }
        return result;
      } catch (error) {
        const timeout =
          error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name);
        const safe =
          error instanceof NestSmsError
            ? error
            : new NestSmsError(
                timeout ? 'REQUEST_TIMEOUT' : 'REQUEST_FAILED',
                method === 'GET',
                method === 'POST',
              );
        // Only idempotent GETs get automatic network/outage retries. A 429 is deferred to the caller.
        if (attempt + 1 >= tries || !safe.retryable || safe.code === 'RATE_LIMIT_EXCEEDED')
          throw safe;
        await new Promise((resolve) =>
          setTimeout(resolve, 200 * 2 ** attempt + Math.floor(Math.random() * 100)),
        );
      }
    }
    throw new NestSmsError('REQUEST_FAILED');
  }
}
