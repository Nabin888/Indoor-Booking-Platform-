/** Open synchronously in the tap handler so awaiting the server does not trigger popup blocking. */
export async function openEsewaCheckout(
  start: () => Promise<{ checkoutUrl: string }>,
  bookingId: string,
): Promise<{ cancelled?: boolean; reference?: string }> {
  const popup = window.open('about:blank', 'kheldim-esewa-checkout', 'popup,width=480,height=760');
  if (!popup) throw new Error('Allow the checkout window to open, then try again.');
  try {
    const intent = await start();
    popup.location.replace(intent.checkoutUrl);
    await new Promise<void>((resolve) => {
      const cleanup = () => {
        clearInterval(timer);
        window.removeEventListener('message', receive);
        resolve();
      };
      const receive = (event: MessageEvent) => {
        if (
          event.origin === window.location.origin &&
          event.source === popup &&
          event.data?.type === 'kheldim-payment-return' &&
          event.data.bookingId === bookingId
        ) {
          popup.close();
          cleanup();
        }
      };
      const timer = setInterval(() => {
        if (popup.closed) cleanup();
      }, 500);
      window.addEventListener('message', receive);
    });
    return {};
  } catch (error) {
    popup.close();
    throw error;
  }
}
export function notifyCheckoutReturn(bookingId: string) {
  if (!window.opener || window.opener.closed) return false;
  window.opener.postMessage({ type: 'kheldim-payment-return', bookingId }, window.location.origin);
  window.close();
  return true;
}
