import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

export function sdkConfiguration() {
  const clientId = process.env.ESEWA_SDK_CLIENT_ID;
  const secretKey = process.env.ESEWA_SDK_SECRET;
  if (!clientId || !secretKey)
    throw new ServiceUnavailableException(
      'Native eSewa SDK credentials are not configured. No payment has been started.',
    );
  return { clientId, secretKey };
}

export const sdkVerificationReady = () =>
  !!(process.env.ESEWA_VERIFY_MERCHANT_ID && process.env.ESEWA_VERIFY_MERCHANT_SECRET);

const transaction = z.object({
  productId: z.string(),
  totalAmount: z.union([z.string(), z.number()]),
  code: z.string(),
  transactionDetails: z.object({ referenceId: z.string().min(1), status: z.string() }),
});

/** The SDK result is untrusted. Only eSewa's server response authorizes confirmation. */
export async function verifySdkTransaction(amount: number, productId: string, reference?: string) {
  if (!sdkVerificationReady())
    throw new ServiceUnavailableException(
      'eSewa server verification credentials are not configured. This test payment cannot confirm a booking yet. Check My Bookings after verification is configured.',
    );
  const merchantId = process.env.ESEWA_VERIFY_MERCHANT_ID!;
  const merchantSecret = process.env.ESEWA_VERIFY_MERCHANT_SECRET!;
  const endpoint =
    process.env.ESEWA_ENV === 'production'
      ? 'https://esewa.com.np/mobile/transaction'
      : 'https://rc.esewa.com.np/mobile/transaction';
  const query = reference
    ? new URLSearchParams({ txnRefId: reference })
    : new URLSearchParams({ productId, amount: (amount / 100).toFixed(2) });
  let payload: unknown;
  try {
    const response = await fetch(`${endpoint}?${query}`, {
      headers: { merchantId, merchantSecret, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Provider unavailable');
    payload = await response.json();
  } catch {
    throw new ServiceUnavailableException(
      'eSewa verification is unavailable. Check payment status before retrying payment.',
    );
  }
  const parsed = z.array(transaction).safeParse(payload);
  if (!parsed.success)
    throw new ServiceUnavailableException(
      'eSewa returned an unreadable verification response. Your booking is not confirmed.',
    );
  const matches = parsed.data.filter((row) => row.productId === productId);
  if (matches.length !== 1)
    throw new ConflictException('No unique eSewa transaction matches this booking.');
  const row = matches[0]!;
  const decimal = String(row.totalAmount).match(/^(\d+)(?:\.(\d{1,2}))?$/);
  const exact =
    decimal &&
    BigInt(decimal[1]!) * 100n + BigInt((decimal[2] ?? '').padEnd(2, '0')) === BigInt(amount);
  if (!exact || (reference && row.transactionDetails.referenceId !== reference))
    throw new ConflictException('eSewa payment details do not match this booking.');
  if (row.code !== '00' || row.transactionDetails.status !== 'COMPLETE')
    throw new ConflictException('Payment is not complete yet. Your booking is not confirmed.');
  return row.transactionDetails.referenceId;
}
