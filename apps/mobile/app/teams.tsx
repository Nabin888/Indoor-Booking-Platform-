import React, { useState } from 'react';
import { View, Share } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Page,
  Card,
  Text,
  Button,
  Input,
  Row,
  Icon,
  State,
  ErrorText,
  s,
} from '../src/components/ui';
import { useApp } from '../src/lib/state';
import { gateway } from '../src/lib/gateway';
import { colors as c } from '@kheldim/design-tokens';
export default function Teams() {
  const user = useApp((s) => s.user);
  const client = useQueryClient();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sport, setSport] = useState('futsal');
  const teams = useQuery({
    queryKey: ['teams', user?.id],
    queryFn: () => gateway.teams(),
    enabled: !!user,
  });
  const sports = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const create = useMutation({
    mutationFn: () => gateway.createTeam(name.trim(), sport),
    onSuccess: () => {
      setName('');
      void client.invalidateQueries({ queryKey: ['teams'] });
    },
  });
  const join = useMutation({
    mutationFn: () => gateway.joinTeam(code.trim()),
    onSuccess: () => {
      setCode('');
      void client.invalidateQueries({ queryKey: ['teams'] });
    },
  });
  return (
    <Page title="My teams" back>
      <Text weight="bold" style={s.title}>
        Find your people.
      </Text>
      {!user ? (
        <Card>
          <Text>Sign in to build your squad.</Text>
          <Button title="Sign in" onPress={() => router.push('/login')} />
        </Card>
      ) : (
        <>
          {teams.isPending || teams.error ? (
            <State loading={teams.isPending} error={teams.error} />
          ) : (
            teams.data?.map((team) => (
              <Card key={team.id}>
                <Row>
                  <Icon name="shield-outline" size={34} color={c.green} />
                  <View style={{ flex: 1 }}>
                    <Text weight="bold" style={{ fontSize: 18 }}>
                      {team.name}
                    </Text>
                    <Text style={s.muted}>{team.members} team members</Text>
                  </View>
                </Row>
                <Button
                  title="Open team chat"
                  onPress={() =>
                    router.push({
                      pathname: '/chat/[id]',
                      params: { id: team.id, name: team.name },
                    })
                  }
                />
                <Button
                  title="Share invite code"
                  variant="outline"
                  onPress={() =>
                    void Share.share({
                      message: `Join ${team.name} on Kheldim. Invite code: ${team.inviteCode}`,
                    })
                  }
                />
              </Card>
            ))
          )}
          <Card>
            <Text weight="bold">Start a team</Text>
            <Input
              label="Team name"
              placeholder="Your squad’s name"
              value={name}
              onChangeText={setName}
              maxLength={60}
            />
            <Row style={{ flexWrap: 'wrap' }}>
              {sports.data?.map((item) => (
                <Button
                  key={item.id}
                  title={item.name}
                  variant={sport === item.id ? 'primary' : 'outline'}
                  onPress={() => setSport(item.id)}
                  style={{ minHeight: 44 }}
                />
              ))}
            </Row>
            <ErrorText error={create.error} />
            <Button
              title="Create team"
              variant="green"
              loading={create.isPending}
              disabled={name.trim().length < 3}
              onPress={() => create.mutate()}
            />
          </Card>
          <Card>
            <Text weight="bold">Have an invite?</Text>
            <Input
              label="Team invite code"
              value={code}
              onChangeText={setCode}
              autoCapitalize="none"
            />
            <ErrorText error={join.error} />
            <Button
              title="Join team"
              variant="outline"
              disabled={code.trim().length !== 32}
              loading={join.isPending}
              onPress={() => join.mutate()}
            />
          </Card>
        </>
      )}
    </Page>
  );
}
