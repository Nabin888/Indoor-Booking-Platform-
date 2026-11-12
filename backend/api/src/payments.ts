import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Response } from 'express';
import { paymentOutcome } from '@kheldim/domain';
import { Database, ok, production } from './core';
import { type AuthRequest, Public } from './auth';
import { BookingService, bookingDto, bookingInclude, fingerprint, qrToken } from './bookings';
import { sdkConfiguration, sdkVerificationReady, verifySdkTransaction } from './esewa-sdk';
import { enqueuePush } from './push-events';
import { AvailabilityFeed } from './realtime';
const rupees = (paisa: number) =>
  `${Math.floor(paisa / 100)}.${String(paisa % 100).padStart(2, '0')}`;
function matchesAmount(value: string | number, expectedPaisa: number) {
  const parts = String(value).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  return (
    !!parts &&
    BigInt(parts[1]!) * 100n + BigInt((parts[2] ?? '').padEnd(2, '0')) === BigInt(expectedPaisa)
  );
}
export function signEsewa(total: string, uuid: string, product: string, key: string) {
  return createHmac('sha256', key)
    .update(`total_amount=${total},transaction_uuid=${uuid},product_code=${product}`)
    .digest('base64');
}
const constantEqual = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export function paymentReturnPage(id: string | undefined, confirmed: boolean, review = false) {
  const native = new URL(process.env.APP_RETURN_URL ?? 'kheldim://payment');
  const web = new URL('/payment-return', process.env.PUBLIC_APP_URL ?? 'http://localhost:8081');
  if (id) {
    native.searchParams.set('bookingId', id);
    web.searchParams.set('bookingId', id);
  }
  const title = review
    ? 'Payment received · review needed'
    : confirmed
      ? 'Payment verified'
      : 'Payment was not completed';
  const message = review
    ? 'Your payment was received after the reservation ended. Your booking is not confirmed. Return to Kheldim to review its status.'
    : confirmed
      ? 'Your advance has been verified. Return to Kheldim to view your booking pass.'
      : 'Your booking is not confirmed. Return to Kheldim to check its status before trying again.';
  const attr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kheldim · ${title}</title><body style="font:16px system-ui;color:#0f172a;max-width:440px;margin:48px auto;padding:24px"><h1>${title}</h1><p>${message}</p><p><a style="display:block;padding:16px;background:#C0F01E;border-radius:12px;color:#0f172a;text-align:center;text-decoration:none" href="${attr(native.toString())}">Return to Kheldim app</a></p><p><a href="${attr(web.toString())}">Return to web booking</a></p></body></html>`;
}
@Injectable()
export class EsewaProvider {
  host() {
    return process.env.ESEWA_ENV === 'production'
      ? 'https://epay.esewa.com.np'
      : 'https://rc-epay.esewa.com.np';
  }
  fields(amount: number, uuid: string, bookingId?: string) {
    if (!process.env.ESEWA_SECRET || !process.env.ESEWA_PRODUCT_CODE || !process.env.PUBLIC_API_URL)
      throw new ServiceUnavailableException('eSewa merchant configuration is required');
    const total = rupees(amount);
    const product = process.env.ESEWA_PRODUCT_CODE!;
    return {
      amount: total,
      tax_amount: '0',
      total_amount: total,
      transaction_uuid: uuid,
      product_code: product,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: `${process.env.PUBLIC_API_URL}/api/v1/payments/esewa/success`,
      failure_url: `${process.env.PUBLIC_API_URL}/api/v1/payments/esewa/failure${bookingId ? `?bookingId=${encodeURIComponent(bookingId)}` : ''}`,
      signed_field_names: 'total_amount,transaction_uuid,product_code',
      signature: signEsewa(total, uuid, product, process.env.ESEWA_SECRET),
    };
  }
  async verify(amount: number, uuid: string) {
    const query = new URLSearchParams({
      product_code: process.env.ESEWA_PRODUCT_CODE!,
      total_amount: rupees(amount),
      transaction_uuid: uuid,
    });
    // Form and status APIs use different hosts in eSewa's ePay documentation.
    const statusUrl =
      process.env.ESEWA_STATUS_URL ||
      (process.env.ESEWA_ENV === 'production'
        ? 'https://esewa.com.np/api/epay/transaction/status/'
        : 'https://rc.esewa.com.np/api/epay/transaction/status/');
    const response = await fetch(`${statusUrl}?${query}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok)
      throw new ServiceUnavailableException('Could not verify payment. Please try again.');
    const raw = z
      .union([
        z.object({
          status: z.string(),
          transaction_uuid: z.string(),
          total_amount: z.union([z.string(), z.number()]),
          product_code: z.string(),
          ref_id: z.string().nullish(),
        }),
        z.object({
          status: z.string(),
          pid: z.string(),
          totalAmount: z.union([z.string(), z.number()]),
          scd: z.string(),
          refId: z.string().nullish(),
        }),
      ])
      .parse(await response.json());
    const data =
      'transaction_uuid' in raw
        ? raw
        : {
            status: raw.status,
            transaction_uuid: raw.pid,
            total_amount: raw.totalAmount,
            product_code: raw.scd,
            ref_id: raw.refId,
          };
    if (
      data.transaction_uuid !== uuid ||
      data.product_code !== process.env.ESEWA_PRODUCT_CODE ||
      !matchesAmount(data.total_amount, amount)
    )
      throw new ConflictException('Payment details do not match this booking');
    if (data.status !== 'COMPLETE' || !data.ref_id)
      throw new ConflictException('Payment is not complete yet. Your booking is not confirmed.');
    return data.ref_id;
  }
  callback(encoded: string) {
    let parsed: unknown;
    try {
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error();
      parsed = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid eSewa response');
    }
    const data = z.record(z.union([z.string(), z.number()])).parse(parsed);
    const fields = String(data.signed_field_names).split(',');
    if (
      !fields.includes('transaction_uuid') ||
      !fields.includes('total_amount') ||
      !fields.includes('product_code') ||
      !fields.includes('status') ||
      new Set(fields).size !== fields.length ||
      fields.some((f) => !/^[a-z_]+$/.test(f) || data[f] === undefined)
    )
      throw new ConflictException('Invalid payment signature fields');
    const message = fields.map((f) => `${f}=${data[f]}`).join(',');
    const expected = createHmac('sha256', process.env.ESEWA_SECRET ?? '')
      .update(message)
      .digest('base64');
    if (!process.env.ESEWA_SECRET || !constantEqual(expected, String(data.signature)))
      throw new ConflictException('Invalid payment signature');
    if (data.status !== 'COMPLETE') throw new ConflictException('Payment is not complete yet.');
    return {
      uuid: z.string().uuid().parse(data.transaction_uuid),
      amount: String(data.total_amount),
      product: String(data.product_code),
    };
  }
}
@Injectable()
export class PaymentService {
  constructor(
    @Inject(Database) private db: Database,
    @Inject(BookingService) private bookings: BookingService,
    @Inject(EsewaProvider) private provider: EsewaProvider,
    @Optional() @Inject(AvailabilityFeed) private feed?: AvailabilityFeed,
  ) {}
  async intent(id: string, userId: string) {
    const booking = await this.bookings.get(id, userId);
    if (booking.status !== 'PAYMENT_PENDING')
      throw new ConflictException('Booking is not awaiting payment');
    if (booking.expiresAt <= new Date()) throw new ConflictException('Payment session expired');
    if (process.env.PAYMENT_MODE !== 'development') this.provider.fields(booking.advance, id, id);
    const payment = await this.db.payment.upsert({
      where: { bookingId: id },
      update: {},
      create: { bookingId: id, amount: booking.advance },
    });
    if (payment.provider !== 'esewa')
      throw new ConflictException(
        'This reservation already uses native eSewa. Check its payment status in the app.',
      );
    const capability = createHmac('sha256', process.env.QR_SECRET!)
      .update(`checkout:${payment.transactionUuid}`)
      .digest('base64url');
    return {
      bookingId: id,
      checkoutUrl: `${process.env.PUBLIC_API_URL}/api/v1/payments/${id}/checkout?token=${capability}`,
    };
  }
  async nativeIntent(id: string, userId: string) {
    const booking = await this.bookings.get(id, userId);
    if (process.env.PAYMENT_MODE !== 'esewa')
      throw new ConflictException('Enable eSewa mode for native checkout.');
    if (booking.status !== 'PAYMENT_PENDING' || booking.expiresAt <= new Date())
      throw new ConflictException('This booking is not awaiting payment or its hold has expired.');
    const { clientId, secretKey } = sdkConfiguration();
    if (process.env.ESEWA_ENV === 'production' && !sdkVerificationReady())
      throw new ServiceUnavailableException(
        'Server verification must be configured before accepting live payments.',
      );
    const payment = await this.db.payment.upsert({
      where: { bookingId: id },
      update: {},
      create: { bookingId: id, amount: booking.advance, provider: 'esewa-sdk' },
    });
    if (payment.provider !== 'esewa-sdk')
      throw new ConflictException(
        'This reservation already uses web checkout. Check payment status before creating another reservation.',
      );
    return {
      bookingId: id,
      clientId,
      secretKey,
      environment: process.env.ESEWA_ENV === 'production' ? 'production' : 'test',
      productId: payment.transactionUuid,
      productName: `${booking.venue.name} booking advance`,
      amount: rupees(payment.amount),
      callbackUrl: '',
      expiresAt: booking.expiresAt.toISOString(),
    };
  }
  async checkout(id: string, token: string) {
    const payment = await this.db.payment.findUnique({
      where: { bookingId: id },
      include: { booking: true },
    });
    if (
      !payment ||
      payment.provider !== 'esewa' ||
      payment.booking.status !== 'PAYMENT_PENDING' ||
      payment.booking.expiresAt <= new Date()
    )
      throw new ConflictException('Payment session expired');
    const expected = createHmac('sha256', process.env.QR_SECRET!)
      .update(`checkout:${payment.transactionUuid}`)
      .digest('base64url');
    if (!constantEqual(token, expected)) throw new NotFoundException();
    if (process.env.PAYMENT_MODE === 'development')
      return '<h1>Development payment mode</h1><p>Use the labeled test payment action in the Kheldim app. No money will be charged.</p>';
    const escape = (s: string) =>
      s.replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
      );
    const fields = this.provider.fields(payment.amount, payment.transactionUuid, id);
    return `<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Continue to eSewa</title><body style="font:16px system-ui;padding:32px"><h1>Pay securely with eSewa</h1><p>Advance: NPR ${rupees(payment.amount)}. Remaining balance is paid at the venue.</p><form method="POST" action="${this.provider.host()}/api/epay/main/v2/form">${Object.entries(
      fields,
    )
      .map(([name, value]) => `<input type="hidden" name="${name}" value="${escape(value)}">`)
      .join(
        '',
      )}<p>${process.env.ESEWA_ENV === 'production' ? 'Live payment' : 'eSewa sandbox · Test funds only'}</p><button style="padding:16px 24px;background:#C0F01E;color:#0F172A;border:0;border-radius:8px" type="submit">Continue to eSewa</button></form></body></html>`;
  }
  async confirm(id: string, reference: string) {
    const result = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${id}::uuid FOR UPDATE`;
      const booking = await tx.booking.findUniqueOrThrow({
        where: { id },
        include: { ...bookingInclude, payment: true },
      });
      if (booking.payment?.status === 'VERIFIED') return booking;
      if (!booking.payment) throw new ConflictException('Payment has not been initiated');
      await tx.payment.update({
        where: { bookingId: id },
        data: { status: 'VERIFIED', providerReference: reference, verifiedAt: new Date() },
      });
      if (
        paymentOutcome(booking.status, booking.expiresAt, !!booking.slotId, new Date()) ===
        'REFUND_PENDING'
      ) {
        await tx.bookingHour.updateMany({ where: { bookingId: id }, data: { slotId: null } });
        const pending = await tx.booking.update({
          where: { id },
          data: { status: 'REFUND_PENDING', slotId: null },
          include: bookingInclude,
        });
        if (process.env.PAYMENT_MODE !== 'development')
          await enqueuePush(tx, {
            userId: booking.userId,
            reference: `payment-verified:${id}`,
            type: 'payment_verified',
            targetId: id,
            title: 'Payment received · review needed',
            body: 'The payment was verified, but the booking needs review. Open Keldim for its status.',
          });
        return pending;
      }
      const row = await tx.booking.update({
        where: { id },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), qrHash: fingerprint(qrToken(id)) },
        include: bookingInclude,
      });
      await tx.commissionEntry.create({
        data: {
          bookingId: id,
          amount: row.commission,
          venueSettlement: row.total - row.commission,
        },
      });
      // Preserve the simulator's in-app history, without sending a real-payment push.
      // Actual provider-verified bookings use one durable event for advance + booking.
      if (process.env.PAYMENT_MODE === 'development')
        await tx.notification.create({
          data: {
            userId: row.userId,
            reference: `confirmed:${id}`,
            type: 'booking_confirmed',
            targetId: id,
            title: 'Demo booking confirmed',
            body: 'This is a development booking simulation. No real payment was made.',
          },
        });
      else
        await enqueuePush(tx, {
          userId: row.userId,
          title: 'Your court is booked!',
          body: 'Your advance was verified and your booking is confirmed. Open Keldim for your pass.',
          reference: `confirmed:${id}`,
          type: 'booking_confirmed',
          targetId: id,
        });
      await tx.auditEvent.create({
        data: { actorId: 'payment-provider', action: 'booking.confirmed', entityId: id },
      });
      return row;
    });
    this.feed?.announce(result.venueId);
    return bookingDto(result);
  }
  async verify(id: string, userId: string, reference?: string) {
    await this.bookings.get(id, userId);
    const payment = await this.db.payment.findUnique({ where: { bookingId: id } });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status === 'VERIFIED') return bookingDto(await this.bookings.get(id, userId));
    if (process.env.PAYMENT_MODE === 'development')
      throw new ConflictException('Use the test payment action in development mode');
    const verified =
      payment.provider === 'esewa-sdk'
        ? await verifySdkTransaction(payment.amount, payment.transactionUuid, reference)
        : await this.provider.verify(payment.amount, payment.transactionUuid);
    return this.confirm(id, verified);
  }
  async callback(encoded: string) {
    const { uuid, amount, product } = this.provider.callback(encoded);
    const p = await this.db.payment.findUniqueOrThrow({ where: { transactionUuid: uuid } });
    if (p.provider !== 'esewa')
      throw new ConflictException('This payment uses a different eSewa checkout method.');
    if (product !== process.env.ESEWA_PRODUCT_CODE || !matchesAmount(amount, p.amount))
      throw new ConflictException('Payment details do not match this booking');
    return this.confirm(p.bookingId, await this.provider.verify(p.amount, uuid));
  }
}
@ApiTags('Payments')
@ApiBearerAuth()
@Controller('payments')
export class PaymentController {
  constructor(
    @Inject(PaymentService) private payments: PaymentService,
    @Inject(BookingService) private bookings: BookingService,
  ) {}
  @Post(':id/intent') intent(@Param('id') id: string, @Req() req: AuthRequest) {
    return this.payments.intent(z.string().uuid().parse(id), req.user.id).then(ok);
  }
  @Post(':id/native-intent') nativeIntent(
    @Param('id') id: string,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.payments.nativeIntent(z.string().uuid().parse(id), req.user.id).then(ok);
  }
  @Post(':id/verify') verify(
    @Param('id') id: string,
    @Req() req: AuthRequest,
    @Body() body: unknown,
  ) {
    const { reference } = z
      .object({
        reference: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,100}$/)
          .optional(),
      })
      .parse(body ?? {});
    return this.payments.verify(z.string().uuid().parse(id), req.user.id, reference).then(ok);
  }
  @Post(':id/simulate') async simulate(@Param('id') id: string, @Req() req: AuthRequest) {
    if (production() || process.env.PAYMENT_MODE !== 'development') throw new NotFoundException();
    await this.bookings.get(z.string().uuid().parse(id), req.user.id);
    await this.payments.intent(id, req.user.id);
    return ok(await this.payments.confirm(id, `DEV-${id}`));
  }
  @Public() @Get(':id/checkout') async checkout(
    @Param('id') id: string,
    @Query('token') token: string,
    @Res() res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res
      .type('html')
      .send(
        await this.payments.checkout(z.string().uuid().parse(id), z.string().max(200).parse(token)),
      );
  }
  @Public() @Get('esewa/success') async callback(
    @Query('data') data: string,
    @Res() res: Response,
  ) {
    const booking = await this.payments.callback(z.string().max(8000).parse(data));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res
      .type('html')
      .send(
        paymentReturnPage(
          booking.id,
          booking.status === 'CONFIRMED' || booking.status === 'CHECKED_IN',
          booking.status === 'REFUND_PENDING',
        ),
      );
  }
  @Public() @Get('esewa/failure') failure(
    @Query('bookingId') id: string | undefined,
    @Res() res: Response,
  ) {
    const bookingId = id ? z.string().uuid().parse(id) : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
    res.type('html').send(paymentReturnPage(bookingId, false));
  }
}
