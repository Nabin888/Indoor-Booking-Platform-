import React, { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { z } from 'zod';
import { Button, Card, Icon, Page, Text } from '../src/components/ui';
import { notifyCheckoutReturn } from '../src/lib/esewa-checkout';
export default function PaymentReturn() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const id = z.string().uuid().safeParse(bookingId);
  const [notified, setNotified] = useState(false);
  useEffect(() => {
    if (id.success) setNotified(notifyCheckoutReturn(id.data));
  }, [id.success, id.data]);
  return (
    <Page title="Return to your booking">
      <Card style={{ alignItems: 'center', gap: 16 }}>
        <Icon name="shield-checkmark-outline" size={40} />
        <Text weight="bold">
          {notified ? 'Return to your original booking window' : 'Check your booking status'}
        </Text>
        <Text style={{ textAlign: 'center' }}>
          Kheldim verifies payments on the server before confirming your court. This return link
          does not confirm a payment.
        </Text>
        <Button title="Go to My Bookings" onPress={() => router.replace('/bookings')} />
      </Card>
    </Page>
  );
}
