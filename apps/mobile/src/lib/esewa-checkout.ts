import { gateway } from './gateway';
import { nativeEsewa, payWithNativeEsewa } from '../../modules/kheldim-esewa';
/** Native SDK results only trigger server verification; they never confirm a booking. */
export async function openEsewaCheckout(
  _start: () => Promise<{ checkoutUrl: string }>,
  bookingId: string,
): Promise<{ cancelled?: boolean; reference?: string }> {
  nativeEsewa();
  const result = await payWithNativeEsewa(await gateway.nativePaymentIntent(bookingId));
  return { cancelled: result.status === 'cancelled', reference: result.reference };
}
export function notifyCheckoutReturn(_bookingId: string) {
  return false;
}
