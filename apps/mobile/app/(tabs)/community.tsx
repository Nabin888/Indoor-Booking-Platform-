import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { dateLabel, timeLabel, money } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import {
  Page,
  Text,
  Row,
  Card,
  Button,
  Badge,
  Heading,
  Icon,
  ErrorText,
  State,
  s,
} from '../../src/components/ui';
import { gateway } from '../../src/lib/gateway';
import { useApp } from '../../src/lib/state';
export default function Community() {
  const user = useApp((s) => s.user);
  const [requested, setRequested] = useState<string[]>([]);
  const [sport, setSport] = useState('all');
  const matches = useQuery({ queryKey: ['matches'], queryFn: gateway.matches });
  const teams = useQuery({
    queryKey: ['teams', user?.id],
    queryFn: () => gateway.teams(),
    enabled: !!user,
  });
  const team = teams.data?.[0];
  const requests = useQuery({
    queryKey: ['match-requests', user?.id],
    queryFn: () => gateway.requestedMatches(),
    enabled: !!user,
  });
  const hasRequested = (id: string) =>
    requested.includes(id) || requests.data?.includes(id) || false;
  const join = useMutation({
    mutationFn: (id: string) => gateway.joinMatch(id),
    onSuccess: (_, id) => setRequested((prev) => [...prev, id]),
  });
  const rows = matches.data?.filter((m) => sport === 'all' || sport === m.sportId) ?? [];
  return (
    <Page right={<Badge tone="blue">◉ {user?.points ?? 0} pts</Badge>}>
      <Row>
        <Button
          title="Open matches"
          style={{ flex: 1, backgroundColor: c.navy }}
          variant="green"
          onPress={() => setSport('all')}
        />
        <Button
          title="My teams"
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => router.push('/teams')}
        />
      </Row>
      <Card style={{ gap: 12 }}>
        <Row>
          <View
            style={{
              backgroundColor: c.bluePale,
              width: 44,
              height: 44,
              borderRadius: 10,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="shield-outline" color={c.green} size={25} />
          </View>
          <View style={{ flex: 1 }}>
            <Text weight="bold" style={{ fontSize: 17 }}>
              {team?.name ?? 'Your next great team'}
            </Text>
            <Text style={{ fontSize: 11, color: c.muted }}>
              {team
                ? `${team.members} members · Team space`
                : 'Create your squad. Make every game count.'}
            </Text>
          </View>
          <Icon name="ellipsis-vertical" size={18} color={c.muted} />
        </Row>
        <Row style={{ gap: 8 }}>
          {[
            [team?.members ?? 0, 'Members'],
            [matches.data?.length ?? 0, 'Games nearby'],
            [user?.points ?? 0, 'Points'],
          ].map(([value, label]) => (
            <View
              key={label}
              style={{
                backgroundColor: '#F0F4FF',
                flex: 1,
                borderRadius: 8,
                alignItems: 'center',
                padding: 9,
              }}
            >
              <Text style={{ color: c.muted, fontSize: 10 }}>{label}</Text>
              <Text weight="bold" style={{ color: c.green, fontSize: 18 }}>
                {value}
              </Text>
            </View>
          ))}
        </Row>
        <Row style={{ gap: 8 }}>
          <Button
            title={team ? 'Team Chat' : 'Create Team'}
            icon="chatbubbles-outline"
            variant="outline"
            style={{ flex: 1, backgroundColor: '#E1EBFF', borderWidth: 0, minHeight: 44 }}
            onPress={() =>
              router.push(
                team
                  ? { pathname: '/chat/[id]', params: { id: team.id, name: team.name } }
                  : '/teams',
              )
            }
          />
          <Button
            title="Book Next Court"
            icon="calendar-outline"
            style={{ flex: 1, minHeight: 44, paddingHorizontal: 8 }}
            onPress={() => router.push('/explore')}
          />
        </Row>
      </Card>
      <Card style={{ backgroundColor: c.bluePale, borderColor: '#DBE6FA', padding: 16, gap: 9 }}>
        <Badge tone="green">NEED REINFORCEMENTS?</Badge>
        <Text weight="bold" style={{ fontSize: 18, lineHeight: 25 }}>
          Missing players for your next game?
        </Text>
        <Text style={{ color: c.muted }}>Post a match and let local players find you.</Text>
        <Button
          title="Post an open match"
          icon="add-circle-outline"
          onPress={() => router.push(user ? '/post-match' : '/login')}
        />
      </Card>
      <Heading title="Open matches" />
      <Row style={{ flexWrap: 'wrap', gap: 8 }}>
        {['all', 'futsal', 'cricket', 'badminton'].map((id) => (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: sport === id }}
            onPress={() => setSport(id)}
            style={[s.pill, { backgroundColor: sport === id ? c.navy : c.white }]}
          >
            <Text style={{ color: sport === id ? c.white : c.muted, fontSize: 12 }}>
              {id === 'all' ? 'All games' : id.charAt(0).toUpperCase() + id.slice(1)}
            </Text>
          </Pressable>
        ))}
      </Row>
      <ErrorText error={join.error} />
      {matches.isPending || matches.error ? (
        <State
          loading={matches.isPending}
          error={matches.error}
          onRetry={() => void matches.refetch()}
        />
      ) : !rows.length ? (
        <State empty="No open matches right now. Post one and start a game." />
      ) : (
        rows.map((m) => (
          <Card key={m.id} style={{ gap: 16 }}>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ backgroundColor: c.bluePale, padding: 10, borderRadius: 12 }}>
                <Icon
                  name={
                    m.sportId === 'cricket'
                      ? 'baseball-outline'
                      : m.sportId === 'badminton'
                        ? 'tennisball-outline'
                        : 'football-outline'
                  }
                  color={c.green}
                />
              </View>
              <View style={{ flex: 1, gap: 5 }}>
                <Text weight="bold" style={{ fontSize: 18 }}>
                  {m.title}
                </Text>
                <Badge tone={m.capacity - m.joined <= 2 ? 'red' : 'blue'}>
                  {m.capacity - m.joined} players needed
                </Badge>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text weight="bold" style={{ fontSize: 17 }}>
                  {money(m.fee)}
                </Text>
                <Text style={s.muted}>per person</Text>
              </View>
            </Row>
            <View style={{ backgroundColor: c.bluePale, padding: 12, borderRadius: 10, gap: 7 }}>
              <Row style={{ gap: 7 }}>
                <Icon name="location-outline" size={16} color={c.green} />
                <Text weight="medium" style={{ flex: 1, fontSize: 12 }}>
                  {m.venue}
                </Text>
              </Row>
              <Row style={{ gap: 7 }}>
                <Icon name="time-outline" size={16} color={c.muted} />
                <Text style={{ fontSize: 12, flex: 1 }}>
                  {dateLabel(m.startsAt)} · {timeLabel(m.startsAt)}
                </Text>
                <Badge tone="blue">{m.skill}</Badge>
              </Row>
            </View>
            <Text style={s.muted}>{m.description}</Text>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ gap: 8 }}>
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: c.limePale,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text weight="bold" style={{ color: c.green }}>
                    {m.host[0]}
                  </Text>
                </View>
                <View>
                  <Text weight="medium" style={{ fontSize: 12 }}>
                    {m.host}
                  </Text>
                  <Text style={{ fontSize: 10, color: c.muted }}>Match host</Text>
                </View>
              </Row>
              <Text weight="medium">
                {m.joined}/{m.capacity} players
              </Text>
            </Row>
            <Button
              title={hasRequested(m.id) ? 'Request sent · awaiting host' : 'Request to join'}
              disabled={hasRequested(m.id)}
              loading={join.isPending && join.variables === m.id}
              onPress={() => (user ? join.mutate(m.id) : router.push('/login'))}
            />
            <Text style={{ ...s.muted, fontSize: 10 }}>
              Host approval required. No payment is collected with this request.
            </Text>
          </Card>
        ))
      )}
    </Page>
  );
}
