import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import CourtBookingScreen from '../../src/screens/CourtBookingScreen';
export default function VenueDetails() {
  const { id, date, slotId, court, hours } = useLocalSearchParams<{
    id: string;
    date?: string;
    slotId?: string;
    /** Quick Book: the chosen court id. */
    court?: string;
    /** Quick Book: every chosen hour, comma-separated (e.g. "18,19,20"). */
    hours?: string;
  }>();
  const hour = slotId?.match(/-(\d{1,2})$/)?.[1];
  const chosen = hours
    ?.split(',')
    .map(Number)
    .filter((h) => Number.isInteger(h) && h >= 0 && h <= 23);
  return (
    <CourtBookingScreen
      key={id}
      venueId={id}
      initialDate={date}
      initialHour={hour ? Number(hour) : null}
      initialCourtId={court}
      initialHours={chosen?.length ? chosen : undefined}
    />
  );
}
