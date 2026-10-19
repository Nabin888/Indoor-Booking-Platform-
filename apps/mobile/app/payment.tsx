import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { money } from '@kheldim/domain';
import { colors as c, playSpot as p } from '@kheldim/design-tokens';
import { Page, Card, Text, Button, Icon, ErrorText, State, Badge } from '../src/components/ui';
import { DEMO, gateway } from '../src/lib/gateway';
import { useEsewaPayment } from '../src/lib/use-esewa-payment';
export default function Payment() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const [now, setNow] = useState(Date.now());
  const booking = useQuery({
    queryKey: ['booking', bookingId],
    queryFn: () => gateway.booking(bookingId!),
    enabled: !!bookingId,
    refetchInterval: DEMO ? false : 5000,
  });
  const config = useQuery({ queryKey: ['config'], queryFn: gateway.config });
  const payment = useEsewaPayment();
  const simulated = DEMO || config.data?.developmentPayments === true;
  const sandbox = config.data?.paymentEnvironment === 'uat';
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (booking.data && ['CONFIRMED', 'CHECKED_IN'].includes(booking.data.status))
      router.replace({
        pathname: '/booking/[id]',
        params: { id: booking.data.id, confirmed: '1' },
      });
  }, [booking.data]);
  const b = booking.data;
  const seconds = b ? Math.max(0, Math.floor((Date.parse(b.expiresAt) - now) / 1000)) : 0;
  return (
    <Page title="Secure payment" back>
      <Card style={{ alignItems: 'center', padding: 22, gap: 16 }}>
        <Icon name="shield-checkmark-outline" size={46} color={c.greenDark} />
        <Text weight="bold" style={{ fontSize: 23, lineHeight: 30 }}>
          One step to game time.
        </Text>
        {!bookingId ? (
          <>
            <Text>Choose a booking before opening payment.</Text>
            <Button title="My Bookings" onPress={() => router.replace('/bookings')} />
          </>
        ) : booking.isPending || booking.error || !b ? (
          <State
            loading={booking.isPending}
            error={booking.error}
            onRetry={() => void booking.refetch()}
          />
        ) : (
          <>
            <Text style={{ color: c.muted, textAlign: 'center' }}>
              {b.venueName} · {b.courtName}
            </Text>
            <Text testID="payment-advance" weight="bold" style={{ fontSize: 32, lineHeight: 42 }}>
              {money(b.advance)}
            </Text>
            <Text>
              Booking total {money(b.total)} · At venue {money(b.remaining)}
            </Text>
            {b.status === 'PAYMENT_PENDING' && seconds > 0 ? (
              <>
                <Badge>
                  {simulated
                    ? 'Simulation · No eSewa payment'
                    : sandbox
                      ? 'eSewa sandbox · Test funds only'
                      : 'eSewa checkout'}
                </Badge>
                <Text style={{ color: c.muted }}>
                  Court held for {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </Text>
                <Text style={{ color: c.muted, textAlign: 'center', fontSize: 12 }}>
                  {simulated
                    ? 'This is a labelled test action. No eSewa account is charged.'
                    : sandbox && config.data?.nativeVerificationReady === false
                      ? 'Sandbox testing only. Native SDK test payments cannot confirm bookings until server verification credentials are configured.'
                      : 'Continue to eSewa to pay your advance. Your court is confirmed only after server verification.'}
                </Text>
                <Button
                  title={
                    simulated
                      ? 'Simulate successful payment'
                      : payment.paying
                        ? 'Waiting for eSewa…'
                        : `Pay with eSewa · ${money(b.advance)}`
                  }
                  loading={payment.paying}
                  disabled={!config.data || !!config.error}
                  onPress={() => void payment.pay(b.id, simulated)}
                  icon="arrow-forward"
                  style={{ alignSelf: 'stretch', backgroundColor: p.lime }}
                />
                {!simulated && (
                  <Button
                    title="Check payment status"
                    variant="outline"
                    loading={payment.paying}
                    onPress={() => void payment.check(b.id)}
                    style={{ alignSelf: 'stretch' }}
                  />
                )}
              </>
            ) : (
              <>
                <Text accessibilityRole="alert" style={{ textAlign: 'center', color: c.muted }}>
                  {b.status === 'REFUND_PENDING'
                    ? 'Payment was received after the hold ended. Your booking is not confirmed; the payment needs refund review.'
                    : ['CONFIRMED', 'CHECKED_IN'].includes(b.status)
                      ? 'Opening your verified booking…'
                      : 'This reservation is no longer payable. Check My Bookings before choosing another time.'}
                </Text>
                <Button title="My Bookings" onPress={() => router.replace('/bookings')} />
              </>
            )}
          </>
        )}
        <ErrorText error={payment.error ?? config.error} />
      </Card>
    </Page>
  );
}
