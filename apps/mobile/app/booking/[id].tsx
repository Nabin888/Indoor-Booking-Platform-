import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import BookingConfirmationScreen from '../../src/screens/BookingConfirmationScreen';
import { gateway, DEMO } from '../../src/lib/gateway';
export default function BookingDetails() {
  const { id, view, confirmed } = useLocalSearchParams<{
    id: string;
    view?: string;
    confirmed?: string;
  }>();
  const booking = useQuery({
    queryKey: ['booking', id],
    queryFn: () => gateway.booking(id),
    enabled: !!id,
  });
  const venue = useQuery({
    queryKey: ['venue', booking.data?.venueId],
    queryFn: () => gateway.venue(booking.data!.venueId),
    enabled: !!booking.data?.venueId,
  });
  const sports = useQuery({
    queryKey: ['sports'],
    queryFn: gateway.sports,
    enabled: !!booking.data,
  });
  return (
    <BookingConfirmationScreen
      key={id}
      booking={booking.data}
      venue={venue.data}
      sports={sports.data}
      loading={!!id && booking.isPending}
      error={booking.error}
      onRetry={() => void booking.refetch()}
      demo={DEMO}
      celebrate={confirmed === '1' && view !== 'pass'}
      detail={view === 'pass'}
    />
  );
}
