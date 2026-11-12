import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { colors as c } from '@kheldim/design-tokens';
import { dateLabel, timeLabel, money } from '@kheldim/domain';
import { Page, Card, Text, Button, Badge, Row, State, s } from '../../src/components/ui';
import { gateway } from '../../src/lib/gateway';
import { useApp } from '../../src/lib/state';
import { venueSource } from '../../src/lib/images';
export default function Bookings() {
  const user = useApp((s) => s.user);
  const [past, setPast] = useState(false);
  const query = useQuery({
    queryKey: ['bookings', user?.id],
    queryFn: gateway.bookings,
    enabled: !!user,
    refetchInterval: 30000,
  });
  const rows =
    query.data?.filter((b) =>
      past
        ? !['CONFIRMED', 'PAYMENT_PENDING', 'CHECKED_IN'].includes(b.status) ||
          new Date(b.endsAt) < new Date()
        : ['CONFIRMED', 'PAYMENT_PENDING', 'CHECKED_IN'].includes(b.status) &&
          new Date(b.endsAt) >= new Date(),
    ) ?? [];
  return (
    <Page title="My bookings">
      <View style={{ gap: 8 }}>
        <Text weight="bold" style={s.title}>
          Make room for play.
        </Text>
        <Text style={{ color: c.muted }}>Your courts, your squad, your next game.</Text>
      </View>
      <Row>
        {[false, true].map((p) => (
          <Pressable
            key={String(p)}
            accessibilityRole="button"
            accessibilityState={{ selected: past === p }}
            onPress={() => setPast(p)}
            style={[s.pill, { flex: 1, backgroundColor: past === p ? c.navy : c.white }]}
          >
            <Text weight="medium" style={{ color: past === p ? c.white : c.ink }}>
              {p ? 'Past & cancelled' : 'Upcoming'}
            </Text>
          </Pressable>
        ))}
      </Row>
      {!user ? (
        <Card>
          <Text weight="bold">Your games belong here.</Text>
          <Text style={s.muted}>Sign in to view and manage your court bookings.</Text>
          <Button title="Sign in" onPress={() => router.push('/login')} />
        </Card>
      ) : query.isPending || query.error ? (
        <State loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      ) : !rows.length ? (
        <>
          <State
            empty={
              past
                ? 'Your completed and cancelled bookings will appear here.'
                : 'No upcoming games. Your next great game starts with a court.'
            }
          />
          <Button title="Find a court" onPress={() => router.push('/explore')} />
        </>
      ) : (
        rows.map((b) => (
          <Card key={b.id}>
            <Row>
              <Image
                loading="eager"
                source={venueSource(b.venueId, b.venueImage)}
                style={{ width: 72, height: 72, borderRadius: 12 }}
              />
              <View style={{ flex: 1, gap: 5 }}>
                <Badge
                  tone={
                    b.status === 'CONFIRMED'
                      ? 'green'
                      : b.status === 'PAYMENT_PENDING'
                        ? 'blue'
                        : 'red'
                  }
                >
                  {b.status.replace(/_/g, ' ')}
                </Badge>
                <Text weight="bold">{b.venueName}</Text>
                <Text style={s.muted}>{b.courtName}</Text>
              </View>
            </Row>
            <View style={s.divider} />
            <Text weight="medium">
              {dateLabel(b.startsAt)} · {timeLabel(b.startsAt)}
            </Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text weight="bold">{money(b.total)}</Text>
              <Text style={s.muted}>{b.code}</Text>
            </Row>
            <Button
              title={b.status === 'PAYMENT_PENDING' ? 'Complete payment' : 'View booking & pass'}
              variant={b.status === 'CONFIRMED' ? 'green' : 'outline'}
              onPress={() =>
                b.status === 'PAYMENT_PENDING'
                  ? router.push({ pathname: '/payment', params: { bookingId: b.id } })
                  : router.push(`/booking/${b.id}`)
              }
            />
          </Card>
        ))
      )}
    </Page>
  );
}
