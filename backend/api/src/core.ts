import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { ZodError } from 'zod';
import Redis from 'ioredis';
export const REDIS = Symbol('REDIS');
export const production = () => process.env.NODE_ENV === 'production';
export function secret(key: string) {
  const value = process.env[key];
  if (!value || value.length < 32 || value.startsWith('replace-'))
    throw new Error(`${key} requires a unique secret of at least 32 characters`);
  return value;
}
export function settings() {
  for (const key of ['JWT_SECRET', 'OTP_SECRET', 'QR_SECRET']) secret(key);
  if (new Set(['JWT_SECRET', 'OTP_SECRET', 'QR_SECRET'].map(secret)).size !== 3)
    throw new Error('Use separate secrets for sessions, OTPs, and booking passes');
  if (process.env.ESEWA_STATUS_URL) {
    const url = new URL(process.env.ESEWA_STATUS_URL);
    if (
      url.protocol !== 'https:' ||
      !/(^|\.)esewa\.com\.np$/.test(url.hostname) ||
      url.username ||
      url.password
    )
      throw new Error('ESEWA_STATUS_URL must be an HTTPS eSewa endpoint');
  }
  if (!process.env.DATABASE_URL || !process.env.REDIS_URL)
    throw new Error('DATABASE_URL and REDIS_URL are required');
  if (!['development', 'esewa'].includes(process.env.PAYMENT_MODE ?? ''))
    throw new Error('PAYMENT_MODE must be development or esewa');
  if (!['development', 'nestsms'].includes(process.env.SMS_MODE ?? 'development'))
    throw new Error('SMS_MODE must be development or nestsms');
  if (process.env.PAYMENT_MODE === 'esewa') {
    if (process.env.ESEWA_ENV === 'production' && process.env.ESEWA_SDK_CLIENT_ID) {
      if (
        !process.env.ESEWA_SDK_SECRET ||
        !process.env.ESEWA_VERIFY_MERCHANT_ID ||
        !process.env.ESEWA_VERIFY_MERCHANT_SECRET
      )
        throw new Error('Live native eSewa requires server transaction-verification credentials.');
      if (
        process.env.ESEWA_SDK_CLIENT_ID ===
          'JB0BBQ4aD0UqIThFJwAKBgAXEUkEGQUBBAwdOgABHD4DChwUAB0R' ||
        process.env.ESEWA_SDK_SECRET === 'BhwIWQQADhIYSxILExMcAgFXFhcOBwAKBgAXEQ=='
      )
        throw new Error('Public SDK test credentials cannot be used for live payments.');
    }
    if (
      !['uat', 'production'].includes(process.env.ESEWA_ENV ?? '') ||
      !process.env.ESEWA_PRODUCT_CODE ||
      !process.env.ESEWA_SECRET
    )
      throw new Error('eSewa environment, product code and ePay signing secret are required');
    if (!process.env.PUBLIC_API_URL || !process.env.PUBLIC_APP_URL)
      throw new Error('PUBLIC_API_URL and PUBLIC_APP_URL are required for payment returns');
    for (const key of ['PUBLIC_API_URL', 'PUBLIC_APP_URL']) {
      const url = new URL(process.env[key]!);
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new Error(`${key} must be a valid HTTP(S) base URL`);
      if (production() && url.protocol !== 'https:')
        throw new Error(`${key} must use HTTPS in production`);
    }
    const appReturn = new URL(process.env.APP_RETURN_URL ?? 'kheldim://payment');
    if (!['kheldim:', ...(production() ? [] : ['exp:', 'exps:'])].includes(appReturn.protocol))
      throw new Error('APP_RETURN_URL must use the app scheme');
    if (
      process.env.ESEWA_ENV === 'production' &&
      (!production() ||
        process.env.ESEWA_PRODUCT_CODE === 'EPAYTEST' ||
        process.env.ESEWA_SECRET === '8gBm/:&EnhH.1/q')
    )
      throw new Error('Live eSewa requires production mode and live merchant credentials');
  }
  if (
    production() &&
    (process.env.PAYMENT_MODE === 'development' || process.env.SMS_MODE === 'development')
  )
    throw new Error('Development payment/SMS modes are forbidden in production');
  if (production() && process.env.OTP_DEV_CODE)
    throw new Error('OTP_DEV_CODE is for local development only; remove it in production');
  if (
    production() &&
    (!process.env.ESEWA_SECRET ||
      process.env.SMS_MODE !== 'nestsms' ||
      !process.env.NESTSMS_API_KEY ||
      process.env.ESEWA_ENV !== 'production' ||
      !process.env.PUBLIC_API_URL?.startsWith('https://'))
  )
    throw new Error('Production payment, SMS and HTTPS configuration is incomplete');
  for (const key of ['COMMISSION_BPS', 'ADVANCE_BPS']) {
    const n = Number(process.env[key]);
    if (!Number.isInteger(n) || n < 0 || n > 10000) throw new Error(`${key} must be 0..10000`);
  }
  if (Number(process.env.ADVANCE_BPS) === 0)
    throw new Error('An advance is required for online booking');
}
@Injectable()
export class Database extends PrismaClient implements OnModuleDestroy {
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
@Injectable()
class RedisConnection extends Redis implements OnModuleDestroy {
  constructor() {
    super(process.env.REDIS_URL!, { maxRetriesPerRequest: 2, lazyConnect: true });
  }
  onModuleDestroy() {
    this.disconnect();
  }
}
export const redisProvider = { provide: REDIS, useClass: RedisConnection };
@Catch()
export class ApiErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status =
      error instanceof ZodError ? 400 : error instanceof HttpException ? error.getStatus() : 500;
    const message =
      error instanceof ZodError
        ? error.issues
            .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
            .join('; ')
        : error instanceof HttpException
          ? error.message
          : 'Something went wrong. Please try again.';
    if (status >= 500)
      console.error('API operation failed', error instanceof Error ? error.name : 'Unknown error');
    const details = error instanceof HttpException ? error.getResponse() : null;
    const retry =
      details && typeof details === 'object' && 'retryAfterSeconds' in details
        ? details.retryAfterSeconds
        : undefined;
    const retryAfterSeconds =
      status === 429 &&
      typeof retry === 'number' &&
      Number.isInteger(retry) &&
      retry > 0 &&
      retry <= 86400
        ? retry
        : undefined;
    if (retryAfterSeconds) res.setHeader('Retry-After', String(retryAfterSeconds));
    // Machine-readable reasons (e.g. STEP_UP_REQUIRED) let clients react without parsing text.
    const reason =
      details && typeof details === 'object' && 'reason' in details ? details.reason : undefined;
    res.status(status).json({
      success: false,
      error: {
        code:
          typeof reason === 'string' && /^[A-Z][A-Z_]{2,40}$/.test(reason)
            ? reason
            : status === 409
              ? 'CONFLICT'
              : status === 400
                ? 'VALIDATION'
                : String(status),
        message,
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      },
    });
  }
}
export const ok = <T>(data: T) => ({ success: true as const, data });
