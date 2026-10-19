import React, { useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { colors as c } from '@kheldim/design-tokens';
import { Page, Text, Row, Button, Input, State, ErrorText } from '../../src/components/ui';
import { useApp } from '../../src/lib/state';
import { gateway } from '../../src/lib/gateway';
export default function Chat() {
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const [text, setText] = useState('');
  const client = useQueryClient();
  const user = useApp((s) => s.user);
  const messages = useQuery({
    queryKey: ['messages', id],
    queryFn: () => gateway.messages(id),
    refetchInterval: 5000,
    enabled: !!user,
  });
  const send = useMutation({
    mutationFn: () => gateway.sendMessage(id, text.trim()),
    onSuccess: () => {
      setText('');
      void client.invalidateQueries({ queryKey: ['messages', id] });
    },
  });
  return (
    <Page
      title={name ?? 'Team conversation'}
      back
      footer={
        <>
          <ErrorText error={send.error} />
          <Row>
            <View style={{ flex: 1 }}>
              <Input
                placeholder="Message your team…"
                accessibilityLabel="Message"
                value={text}
                onChangeText={setText}
                maxLength={2000}
                multiline
              />
            </View>
            <Button
              title="Send"
              variant="green"
              loading={send.isPending}
              disabled={!text.trim() || !user}
              onPress={() => send.mutate()}
            />
          </Row>
        </>
      }
    >
      {messages.isPending || messages.error ? (
        <State loading={messages.isPending} error={messages.error} />
      ) : !messages.data?.length ? (
        <State empty="Your team's conversation starts here. Say hello." />
      ) : (
        messages.data.map((message) => (
          <View
            key={message.id}
            style={{
              alignSelf: message.userId === user?.id ? 'flex-end' : 'flex-start',
              maxWidth: '86%',
              padding: 14,
              borderRadius: 16,
              gap: 4,
              backgroundColor: message.userId === user?.id ? c.limePale : c.white,
            }}
          >
            <Text weight="bold" style={{ fontSize: 10, color: c.green }}>
              {message.sender}
            </Text>
            <Text>{message.text}</Text>
          </View>
        ))
      )}
    </Page>
  );
}
