import React from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dateLabel, money, quote } from '@kheldim/domain';
import { bookingTimeSummary } from '../src/lib/booking-confirmation';
import { colors as c } from '@kheldim/design-tokens';
import {
  Page,
  Text,
  Row,
  Card,
  Badge,
  Button,
  Icon,
  ErrorText,
  State,
  s,
} from '../src/components/ui';
import { useApp } from '../src/lib/state';
import { gateway, ApiError } from '../src/lib/gateway';
import { venueSource } from '../src/lib/images';
export default function Review() {
  const draft = useApp((s) => s.draft);
  const user = useApp((s) => s.user);
  const client = useQueryClient();
  const config = useQuery({ queryKey: ['config'], queryFn: gateway.config });
  const advanceBps = config.data?.advanceBps ?? 800;
  const {
    data: venue,
    isPending,
    error,
  } = useQuery({
    queryKey: ['venue', draft?.venueId],
    queryFn: () => gateway.venue(draft!.venueId),
    enabled: !!draft,
  });
  const create = useMutation({
    mutationFn: () =>
      gateway.createBooking(
        {
          slotId: draft!.slot.id,
          slotIds: draft!.slots?.map((s) => s.id),
          equipment: draft!.equipment,
        },
        draft!.key,
      ),
    onSuccess: (booking) => {
      void client.invalidateQueries({ queryKey: ['bookings'] });
      void client.invalidateQueries({ queryKey: ['slots'] });
      router.push({ pathname: '/payment', params: { bookingId: booking.id } });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 401) router.push('/login');
    },
  });
  if (!draft)
    return (
      <Page title="Review booking" back>
        <State empty="Choose a court and time before reviewing your booking." />
        <Button title="Explore courts" onPress={() => router.replace('/explore')} />
      </Page>
    );
  const equipmentTotal = draft.equipment.reduce(
    (sum, e) =>
      sum + (venue?.equipment.find((i) => i.id === e.equipmentId)?.price ?? 0) * e.quantity,
    0,
  );
  const selectedSlots = draft.slots?.length ? draft.slots : [draft.slot];
  const courtTotal = selectedSlots.reduce((sum, slot) => sum + slot.price, 0);
  const minutes = selectedSlots.reduce(
    (sum, slot) => sum + (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / 60000,
    0,
  );
  const totals = quote(courtTotal, equipmentTotal, config.data?.commissionBps ?? 800, advanceBps);
  return (
    <Page
      title="Review booking"
      back
      right={<Badge>Step 2 of 3</Badge>}
      footer={
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <Text style={s.muted}>Advance payable now</Text>
              <Text weight="bold" style={{ fontSize: 24, lineHeight: 32 }}>
                {money(totals.advance)}
              </Text>
            </View>
            <Text style={s.muted}>Balance {money(totals.remaining)}</Text>
          </Row>
          <ErrorText error={create.error ?? config.error} />
          <Button
            title={user ? 'Reserve & continue to payment' : 'Sign in to book'}
            variant="green"
            loading={create.isPending}
            disabled={!venue || !config.data}
            onPress={() => (user ? create.mutate() : router.push('/login'))}
            icon="arrow-forward"
          />
        </>
      }
    >
      {isPending || error ? (
        <State loading={isPending} error={error} />
      ) : (
        venue && (
          <>
            <View style={{ borderRadius: 16, overflow: 'hidden' }}>
              <Image
                loading="eager"
                source={venueSource(venue.id, venue.image)}
                style={{ height: 190, width: '100%' }}
                contentFit="cover"
              />
            </View>
            <View style={{ gap: 5 }}>
              <Text weight="bold" style={{ fontSize: 23, lineHeight: 30 }}>
                {venue.name}
              </Text>
              <Text style={s.muted}>
                {venue.location}, {venue.city}
              </Text>
            </View>
            <Card>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text weight="bold">Your booking</Text>
                <Button
                  title="Edit"
                  variant="ghost"
                  onPress={() => router.back()}
                  style={{ minHeight: 44 }}
                />
              </Row>
              {[
                ['Court', venue.courts.find((c) => c.id === draft.slot.courtId)?.name ?? 'Court'],
                ['Date', dateLabel(draft.slot.startsAt)],
                [
                  'Time',
                  bookingTimeSummary({
                    startsAt: selectedSlots[0]!.startsAt,
                    endsAt: selectedSlots.at(-1)!.endsAt,
                    timeSlots: selectedSlots,
                  }),
                ],
                ['Duration', `${minutes / 60} ${minutes === 60 ? 'hour' : 'hours'}`],
              ].map(([label, value]) => (
                <Row key={label} style={{ justifyContent: 'space-between' }}>
                  <Text style={s.muted}>{label}</Text>
                  <Text weight="medium">{value}</Text>
                </Row>
              ))}
            </Card>
            {draft.equipment.length > 0 && (
              <Card>
                <Text weight="bold">Equipment rental</Text>
                {draft.equipment.map((e) => (
                  <Row key={e.equipmentId} style={{ justifyContent: 'space-between' }}>
                    <Text>
                      {venue.equipment.find((i) => i.id === e.equipmentId)?.name} × {e.quantity}
                      {e.size ? ` · ${e.size}` : ''}
                    </Text>
                    <Text weight="medium">
                      {money(
                        (venue.equipment.find((i) => i.id === e.equipmentId)?.price ?? 0) *
                          e.quantity,
                      )}
                    </Text>
                  </Row>
                ))}
              </Card>
            )}
            <Card>
              <Text weight="bold">Payment method</Text>
              <Row>
                <View style={{ backgroundColor: c.successPale, padding: 10, borderRadius: 12 }}>
                  <Icon name="wallet-outline" color={c.green} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text weight="bold">eSewa Wallet</Text>
                  <Text style={s.muted}>Secure payment · {advanceBps / 100}% advance</Text>
                </View>
                <Icon name="checkmark-circle" color={c.green} />
              </Row>
            </Card>
            <Card>
              <Text weight="bold">Payment summary</Text>
              {[
                ['Court rental', money(courtTotal)],
                ['Equipment', money(equipmentTotal)],
                ['Booking total', money(totals.total)],
              ].map(([label, value]) => (
                <Row key={label} style={{ justifyContent: 'space-between' }}>
                  <Text>{label}</Text>
                  <Text weight="medium">{value}</Text>
                </Row>
              ))}
              <View style={s.divider} />
              <Row style={{ justifyContent: 'space-between' }}>
                <Text weight="bold" style={{ color: c.green }}>
                  Pay now · {advanceBps / 100}% advance
                </Text>
                <Text weight="bold" style={{ color: c.green }}>
                  {money(totals.advance)}
                </Text>
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.muted}>Due at the venue</Text>
                <Text>{money(totals.remaining)}</Text>
              </Row>
            </Card>
            <Card style={{ backgroundColor: c.limePale }}>
              <Row>
                <Icon name="shield-checkmark-outline" color={c.green} />
                <Text weight="bold">Know before you book</Text>
              </Row>
              <Text style={s.muted}>
                Your slot is held for 10 minutes while you pay. Cancel at least{' '}
                {venue.cancellationHours} hours before play to request an advance refund. Later
                changes require contacting the venue.
              </Text>
              <Text style={s.muted}>
                Final availability and pricing are verified by the server before payment.
              </Text>
            </Card>
          </>
        )
      )}
    </Page>
  );
}
