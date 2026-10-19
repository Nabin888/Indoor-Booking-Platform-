import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import CourtBookingScreen from '../../src/screens/CourtBookingScreen';
export default function VenueDetails() {
  const { id, date, slotId } = useLocalSearchParams<{
    id: string;
    date?: string;
    slotId?: string;
  }>();
  const hour = slotId?.match(/-(\d{1,2})$/)?.[1];
  return (
    <CourtBookingScreen
      key={id}
      venueId={id}
      initialDate={date}
      initialHour={hour ? Number(hour) : null}
    />
  );
}
