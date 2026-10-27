import React, { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors as c } from '@kheldim/design-tokens';
import {
  Page,
  Text,
  Card,
  Button,
  Input,
  State,
  ErrorText,
  Row,
  Icon,
  s,
} from '../../src/components/ui';
import { VenueCard } from '../../src/components/VenueCard';
import { useApp } from '../../src/lib/state';
import { DEMO, gateway } from '../../src/lib/gateway';
import { sessionStorage } from '../../src/lib/session';
import { PushControls } from '../../src/notifications/PushControls';
export default function Account() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const user = useApp((s) => s.user);
  const favorites = useApp((s) => s.favorites);
  const setSession = useApp((s) => s.setSession);
  const [name, setName] = useState(user?.name ?? '');
  const client = useQueryClient();
  const venues = useQuery({
    queryKey: ['venues'],
    queryFn: gateway.venues,
    enabled: section === 'favorites',
  });
  const notifications = useQuery({
    queryKey: ['notifications', user?.id],
    queryFn: gateway.notifications,
    enabled: section === 'notifications' && !!user,
  });
  const rewards = useQuery({
    queryKey: ['rewards', user?.id],
    queryFn: gateway.rewards,
    enabled: section === 'rewards' && !!user,
  });
  const update = useMutation({
    mutationFn: () => gateway.updateProfile(name.trim()),
    onSuccess: async (updated) => {
      const current = sessionStorage.get();
      if (current) await setSession({ ...current, user: updated });
      router.back();
    },
  });
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await gateway.logout();
      } finally {
        await setSession(null);
        client.clear();
        router.replace('/');
      }
    },
  });
  const title =
    (
      {
        edit: 'Edit profile',
        rewards: 'Rewards & points',
        favorites: 'Saved arenas',
        notifications: 'Notifications',
        settings: 'Settings',
        support: 'Help & support',
        about: 'About Kheldim',
        logout: 'Log out',
      } as Record<string, string>
    )[section] ?? 'Kheldim';
  return (
    <Page title={title} back>
      {section === 'favorites' ? (
        venues.isPending || venues.error ? (
          <State loading={venues.isPending} error={venues.error} />
        ) : !favorites.length ? (
          <State empty="Tap a heart on any venue to save it here." />
        ) : (
          venues.data
            ?.filter((v) => favorites.includes(v.id))
            .map((v) => <VenueCard key={v.id} venue={v} />)
        )
      ) : ['edit', 'rewards', 'notifications', 'logout'].includes(section) && !user ? (
        <>
          <State empty="Sign in to access your account." />
          <Button title="Sign in" onPress={() => router.push('/login')} />
        </>
      ) : section === 'edit' ? (
        <Card>
          <Input label="Full name" value={name} onChangeText={setName} maxLength={80} />
          <Input label="Mobile number" value={user?.phone} editable={false} />
          <Text style={s.muted}>Your verified mobile number is managed through support.</Text>
          <ErrorText error={update.error} />
          <Button
            title="Save profile"
            variant="green"
            loading={update.isPending}
            disabled={name.trim().length < 2}
            onPress={() => update.mutate()}
          />
        </Card>
      ) : section === 'logout' ? (
        <Card>
          <Text weight="bold">See you next game?</Text>
          <Text style={s.muted}>
            Your bookings remain in your account. Sign in again to access them.
          </Text>
          <Button
            title="Log out"
            variant="danger"
            loading={logout.isPending}
            onPress={() => logout.mutate()}
          />
          <Button title="Stay signed in" variant="outline" onPress={() => router.back()} />
        </Card>
      ) : section === 'rewards' ? (
        <>
          <Card style={{ backgroundColor: c.limePale }}>
            <Icon name="gift-outline" color={c.green} size={40} />
            <Text weight="bold" style={s.title}>
              {user?.points ?? 0} points
            </Text>
            <Text style={s.muted}>
              Your reward history is a ledger of earned and redeemed points.
            </Text>
          </Card>
          {rewards.isPending || rewards.error ? (
            <State loading={rewards.isPending} error={rewards.error} />
          ) : rewards.data?.length ? (
            rewards.data.map((r) => (
              <Card key={r.id}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text>{r.reason}</Text>
                  <Text weight="bold">
                    {r.points > 0 ? '+' : ''}
                    {r.points}
                  </Text>
                </Row>
              </Card>
            ))
          ) : (
            <State empty="Your earned rewards will appear here." />
          )}
        </>
      ) : section === 'notifications' ? (
        <>
          <PushControls />
          {notifications.isPending || notifications.error ? (
            <State loading={notifications.isPending} error={notifications.error} />
          ) : notifications.data?.length ? (
            notifications.data.map((n) => (
              <Card key={n.id}>
                <Text weight="bold">{n.title}</Text>
                <Text style={s.muted}>{n.body}</Text>
              </Card>
            ))
          ) : (
            <State empty="You're all caught up. Booking updates will appear here." />
          )}
        </>
      ) : section === 'support' ? (
        <>
          <Text weight="bold" style={s.title}>
            A little help.{'\n'}Back to the game.
          </Text>
          {[
            [
              'How does the advance work?',
              'Pay 10% to reserve your court. The balance is due at the venue.',
            ],
            [
              'Can I cancel a booking?',
              'Open My bookings, select your booking, then Cancel. Your venue’s notice period applies. Paid advances enter refund review.',
            ],
            [
              'My payment went through but I have no pass.',
              'Open the payment screen and tap verify. Do not pay again while verification is pending.',
            ],
            [
              'How do I check in?',
              'Show the QR or the human-readable code on your booking pass to staff.',
            ],
            [
              'Is this a real booking?',
              DEMO
                ? 'This app is in demo mode. No real court is reserved and no payment is collected.'
                : 'A booking is valid only after provider verification and a confirmed status.',
            ],
          ].map(([q, a]) => (
            <Card key={q}>
              <Text weight="bold">{q}</Text>
              <Text style={s.muted}>{a}</Text>
            </Card>
          ))}
        </>
      ) : section === 'settings' ? (
        <Card>
          <Text weight="bold">Your preferences</Text>
          <Text>Language: English</Text>
          <Text>Time zone: Asia/Kathmandu</Text>
          <Text>Currency: Nepalese rupees (NPR)</Text>
          <Text style={s.muted}>
            Manage device notifications from your notification inbox. In-app history remains
            available.
          </Text>
          <Button
            title="Notification settings"
            variant="outline"
            onPress={() => router.push('/account/notifications')}
          />
        </Card>
      ) : (
        <Card>
          <Text weight="bold" style={s.title}>
            Book. Play. Belong.
          </Text>
          <Text>Kheldim connects Nepal's players with places to play.</Text>
          <Text style={s.muted}>Version 0.1.0 · React Native for iOS & Android</Text>
          <Text style={s.muted}>Start in Kathmandu. Build a sporting community that lasts.</Text>
        </Card>
      )}
      <View style={{ height: 8 }} />
    </Page>
  );
}
