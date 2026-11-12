import React from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { colors as c } from '@kheldim/design-tokens';
import { Page, Text, Card, Row, Button, Icon, s } from '../../src/components/ui';
import { useApp } from '../../src/lib/state';
import { gateway } from '../../src/lib/gateway';
export default function Profile() {
  const user = useApp((s) => s.user);
  const favorites = useApp((s) => s.favorites);
  const bookings = useQuery({
    queryKey: ['bookings', user?.id],
    queryFn: gateway.bookings,
    enabled: !!user,
  });
  const groups = [
    {
      title: 'YOUR GAME. YOUR WORLD.',
      rows: [
        ['ticket-outline', 'My bookings', 'Your courts and upcoming games', '/bookings'],
        ['people-outline', 'My teams', 'Your people on and off the court', '/teams'],
        [
          'heart-outline',
          'Saved arenas',
          'The courts you keep coming back to',
          '/account/favorites',
        ],
        ['bag-handle-outline', 'Sports store', 'Your matchday kit starts here', '/store'],
      ],
    },
    {
      title: 'ACCOUNT & PREFERENCES',
      rows: [
        ['person-outline', 'Edit profile', 'Make yourself at home', '/account/edit'],
        ['gift-outline', 'Rewards & points', 'Every game counts', '/account/rewards'],
        ['notifications-outline', 'Notifications', 'Stay in the game', '/account/notifications'],
        ['settings-outline', 'Settings', 'A few things your way', '/account/settings'],
      ],
    },
    {
      title: 'HERE TO HELP',
      rows: [
        ['help-buoy-outline', 'Help & support', 'Answers before the next game', '/account/support'],
        [
          'information-circle-outline',
          'About Kheldim',
          'Built for the love of the game',
          '/account/about',
        ],
      ],
    },
  ];
  return (
    <Page title="My profile">
      <Card style={{ alignItems: 'center', padding: 20, gap: 8, borderWidth: 0 }}>
        <View
          style={{
            width: 76,
            height: 76,
            borderRadius: 38,
            backgroundColor: c.lime,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text weight="bold" style={{ fontSize: 26, lineHeight: 34 }}>
            {user
              ? user.name
                  .split(' ')
                  .map((p) => p[0])
                  .slice(0, 2)
                  .join('')
              : 'K'}
          </Text>
        </View>
        <Text weight="bold" style={{ fontSize: 21, lineHeight: 28 }}>
          {user?.name ?? 'Make the game yours'}
        </Text>
        <Text style={s.muted}>{user?.phone ?? 'Sign in and make it yours.'}</Text>
        <Row style={{ width: '100%', justifyContent: 'space-around', paddingVertical: 12 }}>
          {[
            [bookings.data?.filter((b) => b.status === 'CONFIRMED').length ?? 0, 'Bookings'],
            [favorites.length, 'Saved'],
            [user?.points ?? 0, 'Points'],
          ].map(([value, label]) => (
            <View key={label} style={{ alignItems: 'center' }}>
              <Text weight="bold" style={{ fontSize: 22, lineHeight: 30 }}>
                {value}
              </Text>
              <Text style={s.muted}>{label}</Text>
            </View>
          ))}
        </Row>
        <Button
          title={user ? 'Edit profile' : 'Sign in / Create account'}
          variant="outline"
          onPress={() => router.push(user ? '/account/edit' : '/login')}
          style={{ alignSelf: 'stretch' }}
        />
      </Card>
      {(user?.role === 'VENUE_OWNER' || user?.workspace) && (
        <Button
          title="Open turf owner mode"
          variant="green"
          icon="storefront-outline"
          onPress={() => router.push('/owner')}
        />
      )}
      {groups.map((group) => (
        <View key={group.title} style={s.section}>
          <Text weight="medium" style={{ fontSize: 10, letterSpacing: 1, color: c.muted }}>
            {group.title}
          </Text>
          <Card style={{ gap: 0, paddingVertical: 0 }}>
            {group.rows.map(([icon, title, description, path], i) => (
              <Pressable
                key={title}
                accessibilityRole="button"
                accessibilityLabel={title}
                onPress={() => router.push(path! as '/')}
                style={{
                  paddingVertical: 13,
                  borderBottomWidth: i < group.rows.length - 1 ? 1 : 0,
                  borderBottomColor: c.border,
                }}
              >
                <Row>
                  <Icon name={icon!} color={c.muted} size={20} />
                  <View style={{ flex: 1 }}>
                    <Text weight="medium">{title}</Text>
                    <Text style={{ ...s.muted, fontSize: 10 }}>{description}</Text>
                  </View>
                  <Icon name="chevron-forward" color={c.muted} size={16} />
                </Row>
              </Pressable>
            ))}
          </Card>
        </View>
      ))}
      {user && (
        <Button title="Log out" variant="outline" onPress={() => router.push('/account/logout')} />
      )}
      <Text style={[s.muted, { textAlign: 'center', fontSize: 10 }]}>
        Kheldim Nepal · Book. Play. Belong. · v0.1.0
      </Text>
    </Page>
  );
}
