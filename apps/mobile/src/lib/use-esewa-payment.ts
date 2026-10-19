import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { gateway } from './gateway';
import { openEsewaCheckout } from './esewa-checkout';
import type { Booking } from '@kheldim/domain';
/** SDK callbacks and browser returns only trigger independent server verification. */
export function useEsewaPayment() {
  const client = useQueryClient();
  const active = useRef(false);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const finish = (booking: Booking) => {
    client.setQueryData(['booking', booking.id], booking);
    void client.invalidateQueries({ queryKey: ['bookings'] });
    if (['CONFIRMED', 'CHECKED_IN'].includes(booking.status)) {
      router.replace({ pathname: '/booking/[id]', params: { id: booking.id, confirmed: '1' } });
      return true;
    }
    return false;
  };
  const verify = async (id: string, reference?: string) => {
    try {
      const booking = await gateway.verifyNativePayment(id, reference);
      finish(booking);
      return booking;
    } catch (e) {
      // A callback may have won the race with this verification request.
      const booking = await gateway.booking(id);
      if (finish(booking)) return booking;
      throw e;
    }
  };
  const pay = async (id: string, simulation = false) => {
    if (active.current) return;
    active.current = true;
    setPaying(true);
    setError(null);
    try {
      if (simulation) finish(await gateway.simulatePayment(id));
      else {
        const result = await openEsewaCheckout(() => gateway.paymentIntent(id), id);
        if (result.cancelled) {
          const booking = await gateway.booking(id);
          if (!finish(booking))
            setError(
              new Error(
                'eSewa was closed. Your booking is not confirmed. Check payment status before retrying.',
              ),
            );
        } else await verify(id, result.reference);
      }
    } catch (e) {
      setError(e);
    } finally {
      active.current = false;
      setPaying(false);
    }
  };
  const check = async (id: string) => {
    if (active.current) return;
    active.current = true;
    setPaying(true);
    setError(null);
    try {
      await verify(id);
    } catch (e) {
      setError(e);
    } finally {
      active.current = false;
      setPaying(false);
    }
  };
  return { pay, check, paying, error };
}
