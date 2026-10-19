import React, { useState } from 'react';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dateAfter } from '@kheldim/domain';
import { Page, Text, Card, Input, Button, Row, ErrorText, s } from '../src/components/ui';
import { gateway } from '../src/lib/gateway';
export default function PostMatch() {
  const [title, setTitle] = useState('');
  const [venue, setVenue] = useState('');
  const [sport, setSport] = useState('futsal');
  const [date, setDate] = useState(dateAfter(1));
  const [time, setTime] = useState('19:00');
  const [capacity, setCapacity] = useState('10');
  const [fee, setFee] = useState('250');
  const [description, setDescription] = useState('');
  const client = useQueryClient();
  const sports = useQuery({ queryKey: ['sports'], queryFn: gateway.sports });
  const valid =
    title.trim().length >= 4 &&
    venue.trim().length >= 4 &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(time) &&
    new Date(`${date}T${time}:00+05:45`) > new Date() &&
    Number(capacity) >= 2 &&
    Number(capacity) <= 50 &&
    Number.isInteger(Number(capacity)) &&
    /^\d{1,4}$/.test(fee);
  const post = useMutation({
    mutationFn: () =>
      gateway.postMatch({
        title: title.trim(),
        sportId: sport,
        venue: venue.trim(),
        startsAt: `${date}T${time}:00+05:45`,
        fee: Number(fee) * 100,
        capacity: Number(capacity),
        skill: 'All skill levels',
        description: description.trim(),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['matches'] });
      router.back();
    },
  });
  return (
    <Page title="Post an open match" back>
      <Text weight="bold" style={s.title}>
        A game worth joining.
      </Text>
      <Card>
        <Input
          label="Match title"
          placeholder="Friday futsal with the squad"
          value={title}
          onChangeText={setTitle}
          maxLength={80}
        />
        <Row style={{ flexWrap: 'wrap' }}>
          {sports.data?.map((item) => (
            <Button
              key={item.id}
              title={item.name}
              variant={sport === item.id ? 'primary' : 'outline'}
              onPress={() => setSport(item.id)}
            />
          ))}
        </Row>
        <Input
          label="Venue"
          placeholder="Venue name and neighborhood"
          value={venue}
          onChangeText={setVenue}
          maxLength={150}
        />
        <Input label="Date · YYYY-MM-DD" value={date} onChangeText={setDate} />
        <Input label="Nepal time · HH:MM (24-hour)" value={time} onChangeText={setTime} />
        <Input
          label="Total players, including you"
          value={capacity}
          onChangeText={setCapacity}
          keyboardType="number-pad"
        />
        <Input
          label="Fee per player · NPR"
          value={fee}
          onChangeText={setFee}
          keyboardType="number-pad"
        />
        <Input
          label="What should players know?"
          value={description}
          onChangeText={setDescription}
          multiline
          maxLength={500}
        />
        <ErrorText error={post.error} />
        <Button
          title="Publish match"
          variant="green"
          disabled={!valid}
          loading={post.isPending}
          onPress={() => post.mutate()}
        />
      </Card>
    </Page>
  );
}
