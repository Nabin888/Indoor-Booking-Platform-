import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ruleDays, WEEKDAYS } from '@kheldim/domain';
import { Text } from '../components/ui';
import { dayShort, money, ownerApi, spanLabel, today, type Court } from './api';
import {
  Action,
  Box,
  Chips,
  DateStep,
  Empty,
  Field,
  Segment,
  Sheet,
  k,
  type OwnerCtx,
} from './kit';

type When = 'WEEKDAYS' | 'WEEKEND' | 'EVERY' | 'PICK' | 'DATE';
const DAYS_FOR: Record<'WEEKDAYS' | 'WEEKEND' | 'EVERY', number[]> = {
  WEEKDAYS: [1, 2, 3, 4, 5],
  WEEKEND: [0, 6],
  EVERY: [0, 1, 2, 3, 4, 5, 6],
};
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** Dynamic pricing on the phone: the same rules as the web POS (weekdays, weekends, holidays, hours). */
export function PricingBox({
  ctx,
  courts,
  open,
  close,
}: {
  ctx: OwnerCtx;
  courts: Court[];
  open: number;
  close: number;
}) {
  const client = useQueryClient();
  const rules = useQuery({
    queryKey: ['owner', 'price-rules', ctx.venue.id],
    queryFn: () => ownerApi.priceRules(ctx.venue.id),
  });
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState('');
  const manage = ctx.can('MANAGER');
  const courtName = (id: string | null) =>
    id ? (courts.find((c) => c.id === id)?.name ?? 'One court') : 'All courts';
  return (
    <Box title="Dynamic pricing" style={{ borderTopWidth: 4, borderTopColor: k.lime }}>
      <Text style={{ fontSize: 13, color: k.muted, marginBottom: 10 }}>
        Charge more when demand is high (weekends, festivals, evenings) and less in quiet hours.
        Booked hours keep their price.
      </Text>
      {!rules.data ? (
        <ActivityIndicator color={k.green} />
      ) : !rules.data.length ? (
        <Empty title="No price rules yet" body="Every hour uses the court's base price." />
      ) : (
        <View style={{ gap: 8 }}>
          {rules.data.map((r) => (
            <View
              key={r.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                padding: 10,
                borderRadius: 12,
                backgroundColor: k.surface2,
                borderWidth: 1,
                borderColor: k.border,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text weight="bold">{r.label}</Text>
                <Text style={{ fontSize: 12, color: k.muted }}>
                  {r.date ? dayShort(r.date) : ruleDays(r)} · {spanLabel(r.fromHour, r.toHour)} ·{' '}
                  {courtName(r.courtId)}
                </Text>
              </View>
              <Text weight="bold" style={{ fontSize: 16 }}>
                {money(r.price)}
              </Text>
              {manage && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${r.label}`}
                  hitSlop={8}
                  disabled={removing === r.id}
                  onPress={async () => {
                    setRemoving(r.id);
                    try {
                      const x = await ownerApi.deletePriceRule(ctx.venue.id, r.id);
                      ctx.toast(`Rule removed · ${x.repriced} hours repriced`);
                      await client.invalidateQueries({ queryKey: ['owner'] });
                    } catch (e) {
                      ctx.toast(message(e));
                    }
                    setRemoving('');
                  }}
                >
                  <Text weight="bold" style={{ color: k.danger }}>
                    {removing === r.id ? '…' : 'Remove'}
                  </Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}
      {manage && (
        <Action
          title="Add price rule"
          icon="add"
          onPress={() => setAdding(true)}
          style={{ marginTop: 12 }}
        />
      )}
      {adding && (
        <AddRule
          ctx={ctx}
          courts={courts}
          open={open}
          close={close}
          onClose={() => setAdding(false)}
        />
      )}
    </Box>
  );
}

function AddRule({
  ctx,
  courts,
  open,
  close,
  onClose,
}: {
  ctx: OwnerCtx;
  courts: Court[];
  open: number;
  close: number;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [label, setLabel] = useState('');
  const [courtId, setCourtId] = useState('');
  const [when, setWhen] = useState<When>('WEEKEND');
  const [picked, setPicked] = useState<number[]>([1, 2, 3, 4, 5]);
  const [date, setDate] = useState(today());
  const [hours, setHours] = useState(`${open}-${close}`);
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [from, to] = hours.split('-').map(Number) as [number, number];
  const days = when === 'DATE' ? [] : when === 'PICK' ? picked : DAYS_FOR[when];
  const valid =
    label.trim().length >= 2 &&
    Number(price) >= 100 &&
    to > from &&
    (when === 'DATE' || days.length > 0);
  const presets: [string, number, number][] = [
    ['All day', open, close],
    ['Morning', open, Math.min(close, 10)],
    ['Midday', 11, 15],
    ['Evening', 17, close],
  ];
  return (
    <Sheet visible title="Add a price rule" onClose={onClose}>
      <Field
        label="Name"
        placeholder="Weekend peak, Dashain, Afternoon saver…"
        maxLength={40}
        value={label}
        onChangeText={setLabel}
      />
      <Text weight="bold" style={{ fontSize: 13 }}>
        Courts
      </Text>
      <Chips
        value={courtId}
        onChange={setCourtId}
        items={[
          { value: '', label: 'All courts' },
          ...courts.map((c) => ({ value: c.id, label: c.name })),
        ]}
      />
      <Text weight="bold" style={{ fontSize: 13 }}>
        When
      </Text>
      <Chips
        value={when}
        onChange={setWhen}
        items={[
          { value: 'WEEKDAYS', label: 'Mon–Fri' },
          { value: 'WEEKEND', label: 'Sat & Sun' },
          { value: 'EVERY', label: 'Every day' },
          { value: 'PICK', label: 'Pick days' },
          { value: 'DATE', label: 'Holiday date' },
        ]}
      />
      {when === 'PICK' && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {WEEKDAYS.map((d, i) => {
            const on = picked.includes(i);
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() =>
                  setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))
                }
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: on ? k.green : k.border,
                  backgroundColor: on ? k.green : k.surface,
                }}
              >
                <Text weight="bold" style={{ color: on ? '#fff' : k.ink, fontSize: 13 }}>
                  {d}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {when === 'DATE' && <DateStep date={date} min={today()} onChange={setDate} />}
      <Text weight="bold" style={{ fontSize: 13 }}>
        Hours
      </Text>
      <Segment
        value={presets.some(([, a, b]) => `${a}-${b}` === hours) ? hours : ''}
        onChange={setHours}
        items={presets.map(([name, a, b]) => ({ value: `${a}-${b}`, label: name }))}
      />
      <Text style={{ fontSize: 13, color: k.ink2 }}>{spanLabel(from, to)}</Text>
      <Field
        label="Price per hour (NPR)"
        keyboardType="number-pad"
        placeholder="2200"
        value={price}
        onChangeText={setPrice}
      />
      {valid && (
        <Text style={{ color: k.ok }}>
          {when === 'DATE' ? dayShort(date) : ruleDays({ days, date: null })} ·{' '}
          {spanLabel(from, to)} → NPR {Number(price).toLocaleString('en-IN')}/hour
        </Text>
      )}
      {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
      <Action
        title="Save rule"
        busy={busy}
        disabled={!valid}
        onPress={async () => {
          setBusy(true);
          setError('');
          try {
            const r = await ownerApi.createPriceRule(ctx.venue.id, {
              label: label.trim(),
              courtId: courtId || null,
              days,
              date: when === 'DATE' ? date : null,
              fromHour: from,
              toHour: to,
              price: Math.round(Number(price) * 100),
            });
            ctx.toast(`${label.trim()} saved · ${r.repriced} hours repriced`);
            await client.invalidateQueries({ queryKey: ['owner'] });
            onClose();
          } catch (e) {
            setError(message(e));
          }
          setBusy(false);
        }}
      />
    </Sheet>
  );
}
