import React from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import BookingConfirmationScreen from '../src/screens/BookingConfirmationScreen';
import { confirmationPreview } from '../src/lib/booking-confirmation.preview';
import { DEMO } from '../src/lib/gateway';
export default function BookingConfirmationPreview() {
  const { scenario = 'multi', view } = useLocalSearchParams<{ scenario?: string; view?: string }>();
  if (!__DEV__ || !DEMO) return <BookingConfirmationScreen />;
  return (
    <BookingConfirmationScreen
      key={scenario}
      {...confirmationPreview(scenario)}
      demo
      celebrate={view !== 'pass'}
      detail={view === 'pass'}
      onViewBooking={() =>
        router.replace({ pathname: '/booking-preview', params: { scenario, view: 'pass' } })
      }
    />
  );
}
