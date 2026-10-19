import React from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Page, Text, Card, Row, Icon, Button, State, s } from '../../src/components/ui';
import { useApp } from '../../src/lib/state';
import { gateway } from '../../src/lib/gateway';
import { playSpot as p } from '@kheldim/design-tokens';
export default function ChatInbox() {
  const user = useApp((s) => s.user);
  const teams = useQuery({
    queryKey: ['teams', user?.id],
    queryFn: gateway.teams,
    enabled: !!user,
  });
  return (
    <Page title="Chat" background={p.white}>
      <Text weight="bold" style={{ fontSize: 23 }}>
        Your team conversations
      </Text>
      {!user ? (
        <Card>
          <Text style={s.muted}>Sign in to chat with your team and plan your next game.</Text>
          <Button title="Sign in to chat" variant="green" onPress={() => router.push('/login')} />
        </Card>
      ) : teams.isPending || teams.error ? (
        <State loading={teams.isPending} error={teams.error} onRetry={() => void teams.refetch()} />
      ) : teams.data?.length ? (
        teams.data.map((team) => (
          <Pressable
            key={team.id}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${team.name}`}
            onPress={() =>
              router.push({ pathname: '/chat/[id]', params: { id: team.id, name: team.name } })
            }
          >
            <Card>
              <Row>
                <Icon name="chatbubbles-outline" color={p.ink} size={28} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold">{team.name}</Text>
                  <Text style={s.muted}>{team.members} members · Open team chat</Text>
                </View>
                <Icon name="chevron-forward" size={18} />
              </Row>
            </Card>
          </Pressable>
        ))
      ) : (
        <Card>
          <Icon name="chatbubbles-outline" size={35} />
          <Text weight="bold">Start with your squad</Text>
          <Text style={s.muted}>Create or join a team to start a conversation.</Text>
        </Card>
      )}
      <Button title="My teams" variant="outline" onPress={() => router.push('/teams')} />
      <Button title="Find players & matches" onPress={() => router.push('/community')} />
    </Page>
  );
}
