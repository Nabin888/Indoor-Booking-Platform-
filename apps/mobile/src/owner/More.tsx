import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Icon, Text } from '../components/ui';
import { useApp } from '../lib/state';
import {
  CHANNEL,
  METHOD,
  hourLabel,
  money,
  ownerApi,
  periodsLabel,
  shiftDay,
  slotLabel,
  today,
  when,
  type Court,
  type Role,
} from './api';
import { WeekChart } from './charts';
import { PricingBox } from './Pricing';
import {
  Action,
  BookingItem,
  Box,
  Chips,
  DateStep,
  Empty,
  Field,
  Pill,
  Segment,
  Sheet,
  Tile,
  k,
  type OwnerCtx,
} from './kit';

type Section = 'payments' | 'courts' | 'offers' | 'customers' | 'staff' | 'reports' | 'settings';
const SECTIONS: { key: Section; label: string; detail: string; icon: string; min: Role }[] = [
  {
    key: 'payments',
    label: 'Billing & Payments',
    detail: 'Money received and balances to collect',
    icon: 'card-outline',
    min: 'CASHIER',
  },
  {
    key: 'courts',
    label: 'Courts & Pricing',
    detail: 'Hourly prices and maintenance time',
    icon: 'easel-outline',
    min: 'CASHIER',
  },
  {
    key: 'offers',
    label: 'Offers',
    detail: 'Coupon codes for this venue',
    icon: 'pricetag-outline',
    min: 'CASHIER',
  },
  {
    key: 'customers',
    label: 'Customers',
    detail: 'Who plays here and how often',
    icon: 'people-outline',
    min: 'CASHIER',
  },
  {
    key: 'staff',
    label: 'Staff',
    detail: 'Managers and cashiers',
    icon: 'person-add-outline',
    min: 'OWNER',
  },
  {
    key: 'reports',
    label: 'Reports',
    detail: 'Bookings and revenue over time',
    icon: 'bar-chart-outline',
    min: 'MANAGER',
  },
  {
    key: 'settings',
    label: 'Settings',
    detail: 'Venue hours, policy and your account',
    icon: 'settings-outline',
    min: 'CASHIER',
  },
];
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const ROLE: Record<Role, string> = { OWNER: 'Owner', MANAGER: 'Manager', CASHIER: 'Cashier' };

function useRun(ctx: OwnerCtx) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run<T>(work: () => Promise<T>, done: string | ((r: T) => string)) {
    setBusy(true);
    setError('');
    try {
      const r = await work();
      ctx.toast(typeof done === 'string' ? done : done(r));
      await client.invalidateQueries({ queryKey: ['owner'] });
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, error };
}

export function MoreScreen({ ctx }: { ctx: OwnerCtx }) {
  const [section, setSection] = useState<Section | null>(null);
  useEffect(() => setSection(null), [ctx.venue.id]);
  const current = SECTIONS.find((x) => x.key === section);
  if (current)
    return (
      <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to More"
          onPress={() => setSection(null)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6 }}
        >
          <Icon name="chevron-back" size={18} color={k.ok} />
          <Text weight="bold" style={{ color: k.ok }}>
            More
          </Text>
        </Pressable>
        <Text weight="bold" style={s.h1}>
          {current.label}
        </Text>
        <Text style={{ color: k.ink2, marginBottom: 12 }}>{current.detail}</Text>
        {section === 'payments' && <Payments ctx={ctx} />}
        {section === 'courts' && <Courts ctx={ctx} />}
        {section === 'offers' && <Offers ctx={ctx} />}
        {section === 'customers' && <Customers ctx={ctx} />}
        {section === 'staff' && <StaffList ctx={ctx} />}
        {section === 'reports' && <Reports ctx={ctx} />}
        {section === 'settings' && <Settings ctx={ctx} />}
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text weight="bold" style={s.h1}>
        More
      </Text>
      <Text style={{ color: k.ink2, marginBottom: 12 }}>
        {ctx.venue.name} · {ROLE[ctx.venue.role]}
      </Text>
      <View style={{ gap: 8 }}>
        {SECTIONS.filter((x) => ctx.can(x.min)).map((x) => (
          <Pressable
            key={x.key}
            accessibilityRole="button"
            onPress={() => setSection(x.key)}
            style={s.row}
          >
            <Tile icon={x.icon} bg={k.tileGreen} color={k.ok} size={40} />
            <View style={{ flex: 1 }}>
              <Text weight="bold">{x.label}</Text>
              <Text style={{ fontSize: 12, color: k.muted }}>{x.detail}</Text>
            </View>
            <Icon name="chevron-forward" size={18} color={k.muted} />
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.replace('/')}
          style={[s.row, { marginTop: 10 }]}
        >
          <Tile icon="swap-horizontal-outline" bg={k.tileBlue} color="#3B82F6" size={40} />
          <View style={{ flex: 1 }}>
            <Text weight="bold">Switch to player app</Text>
            <Text style={{ fontSize: 12, color: k.muted }}>Book and play like a customer</Text>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/account/logout')}
          style={s.row}
        >
          <Tile icon="log-out-outline" bg={k.tileRed} color="#EF4444" size={40} />
          <Text weight="bold" style={{ flex: 1 }}>
            Sign out
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <Empty title="No data in this period" />;
  return (
    <View style={{ gap: 12 }}>
      {rows.map((r) => (
        <View key={r.label} style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 13, flexShrink: 1 }}>{r.label}</Text>
            <Text weight="medium" style={{ fontSize: 13 }}>
              {r.text}
            </Text>
          </View>
          <View style={{ height: 10, backgroundColor: k.surface2, borderRadius: 4 }}>
            <View
              style={{
                height: 10,
                width: `${(r.value / max) * 100}%`,
                backgroundColor: k.line,
                borderRadius: 4,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.stat}>
      <Text numberOfLines={1} style={{ fontSize: 12, color: k.ink2 }}>
        {label}
      </Text>
      <Text
        weight="bold"
        numberOfLines={1}
        adjustsFontSizeToFit
        style={{ fontSize: 18, lineHeight: 24 }}
      >
        {value}
      </Text>
    </View>
  );
}
function Loader({ error }: { error: unknown }) {
  return error ? (
    <Box>
      <Empty title="Could not load this" body={message(error)} />
    </Box>
  ) : (
    <ActivityIndicator color={k.green} style={{ margin: 30 }} />
  );
}

function Payments({ ctx }: { ctx: OwnerCtx }) {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const to = today();
  const from = shiftDay(to, -(Number(days) - 1));
  const ledger = useQuery({
    queryKey: ['owner', 'payments', ctx.venue.id, from, to],
    queryFn: () => ownerApi.payments(ctx.venue.id, from, to),
  });
  const due = useQuery({
    queryKey: ['owner', 'due', ctx.venue.id],
    queryFn: () =>
      ownerApi.bookings(ctx.venue.id, { from: shiftDay(to, -7), to: shiftDay(to, 14) }),
  });
  const balances = (due.data?.rows ?? []).filter(
    (b) => b.outstanding > 0 && b.state !== 'CANCELLED' && b.state !== 'AWAITING_PAYMENT',
  );
  return (
    <View style={{ gap: 14 }}>
      <Segment
        value={days}
        onChange={setDays}
        items={[
          { value: '1', label: 'Today' },
          { value: '7', label: '7 days' },
          { value: '30', label: '30 days' },
        ]}
      />
      {!ledger.data ? (
        <Loader error={ledger.error} />
      ) : (
        <>
          <View style={s.stats}>
            <Stat label="Total received" value={money(ledger.data.total)} />
            {Object.entries(ledger.data.byMethod).map(([m, v]) => (
              <Stat key={m} label={METHOD[m] ?? m} value={money(v)} />
            ))}
          </View>
          <Box title={`Balances to collect${balances.length ? ` · ${balances.length}` : ''}`}>
            {balances.length ? (
              balances.map((b) => (
                <BookingItem key={b.id} b={b} showDate onPress={() => ctx.openBooking(b.id)} />
              ))
            ) : (
              <Empty title="Nothing to collect" body="Every booking around today is fully paid." />
            )}
          </Box>
          <Box title="Payments received">
            {ledger.data.rows.length ? (
              ledger.data.rows.map((r) => (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  onPress={() => ctx.openBooking(r.bookingId)}
                  style={s.line}
                >
                  <View style={{ flex: 1 }}>
                    <Text weight="medium">{r.customerName}</Text>
                    <Text style={{ fontSize: 12, color: k.muted }}>
                      {when(r.at)} · {r.courtName} · {METHOD[r.method] ?? r.method}
                    </Text>
                  </View>
                  <Text weight="bold">{money(r.amount)}</Text>
                </Pressable>
              ))
            ) : (
              <Empty title="No payments in this period" />
            )}
          </Box>
        </>
      )}
    </View>
  );
}

function Courts({ ctx }: { ctx: OwnerCtx }) {
  const data = useQuery({
    queryKey: ['owner', 'courts', ctx.venue.id],
    queryFn: () => ownerApi.courts(ctx.venue.id),
  });
  const [editing, setEditing] = useState<Court | null>(null);
  const [blocking, setBlocking] = useState<Court | null>(null);
  const [adding, setAdding] = useState(false);
  const manage = ctx.can('MANAGER');
  if (!data.data) return <Loader error={data.error} />;
  const groups = Object.entries(
    data.data.courts.reduce<Record<string, Court[]>>((all, c) => {
      (all[c.sport.name] ??= []).push(c);
      return all;
    }, {}),
  ).sort(([a], [b]) => a.localeCompare(b));
  return (
    <View style={{ gap: 12 }}>
      {manage && <Action title="Add court" icon="add" onPress={() => setAdding(true)} />}
      {data.data.courts.length > 0 && (
        <PricingBox
          ctx={ctx}
          courts={data.data.courts}
          open={data.data.venue.openingHour ?? 6}
          close={data.data.venue.closingHour ?? 21}
        />
      )}
      {!data.data.courts.length && (
        <Box>
          <Empty
            title="No courts yet"
            body={manage ? 'Add your first court above.' : 'Ask the owner to add courts.'}
          />
        </Box>
      )}
      {groups.map(([sport, courts]) => (
        <View key={sport} style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <Text weight="bold" style={{ fontSize: 18, lineHeight: 24 }}>
              {sport}
            </Text>
            <Pill value="" label={`${courts.length} court${courts.length === 1 ? '' : 's'}`} />
          </View>
          {courts.map((c) => (
            <Box key={c.id} style={{ opacity: c.active ? 1 : 0.7 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text weight="bold" style={{ fontSize: 17 }}>
                    {c.name}
                  </Text>
                  <Text style={{ color: k.muted }}>{c.format}</Text>
                </View>
                <Pill
                  value={c.active ? 'AVAILABLE' : 'COMPLETED'}
                  label={c.active ? 'Active' : 'Inactive'}
                />
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  marginVertical: 10,
                }}
              >
                <Text style={{ color: k.muted }}>Base price</Text>
                <Text weight="bold" style={{ fontSize: 18 }}>
                  {money(c.basePrice)}
                  <Text style={{ fontSize: 12, color: k.muted }}> /hour</Text>
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: k.muted }}>Upcoming blocked hours</Text>
              {c.blocks.length ? (
                <>
                  {c.blocks.slice(0, 4).map((b) => (
                    <Text key={b.startsAt} style={{ fontSize: 13 }}>
                      • {when(b.startsAt)} · {b.reason ?? 'Blocked'}
                    </Text>
                  ))}
                  {c.blocks.length > 4 && (
                    <Text style={{ fontSize: 13 }}>• and {c.blocks.length - 4} more hours</Text>
                  )}
                </>
              ) : (
                <Text style={{ fontSize: 13 }}>None</Text>
              )}
              {manage && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  <Action
                    title="Edit price"
                    variant="outline"
                    onPress={() => setEditing(c)}
                    style={s.small}
                  />
                  <Action
                    title="Block or reopen time"
                    icon="construct-outline"
                    variant="outline"
                    onPress={() => setBlocking(c)}
                    style={s.small}
                  />
                </View>
              )}
            </Box>
          ))}
        </View>
      ))}
      {adding && <AddCourt ctx={ctx} onClose={() => setAdding(false)} />}
      {editing && <EditCourt ctx={ctx} court={editing} onClose={() => setEditing(null)} />}
      {blocking && <TimeBlocks ctx={ctx} court={blocking} onClose={() => setBlocking(null)} />}
    </View>
  );
}
const NEW_SPORT = '__new__';
function AddCourt({ ctx, onClose }: { ctx: OwnerCtx; onClose: () => void }) {
  const { run, busy, error } = useRun(ctx);
  const sports = useQuery({ queryKey: ['owner', 'sports'], queryFn: ownerApi.sports });
  const [sportId, setSportId] = useState('');
  const [sportName, setSportName] = useState('');
  const [name, setName] = useState('');
  const [format, setFormat] = useState('');
  const [price, setPrice] = useState('');
  const chosen = sportId || sports.data?.[0]?.id || NEW_SPORT;
  const creating = chosen === NEW_SPORT;
  const ready =
    name.trim().length >= 1 &&
    format.trim().length >= 1 &&
    Number(price) >= 100 &&
    (!creating || sportName.trim().length >= 2);
  return (
    <Sheet visible title="Add a court" onClose={onClose}>
      <Text style={{ color: k.muted }}>
        File it under a sport so players and staff can find it. Bookable hours open right away,
        following your venue hours.
      </Text>
      <Text weight="bold" style={{ fontSize: 13 }}>
        Sport category
      </Text>
      {!sports.data ? (
        <ActivityIndicator color={k.green} />
      ) : (
        <Chips
          value={chosen}
          onChange={setSportId}
          items={[
            ...sports.data.map((x) => ({ value: x.id, label: x.name })),
            { value: NEW_SPORT, label: '+ New category' },
          ]}
        />
      )}
      {creating && (
        <Field
          label="New category name"
          value={sportName}
          maxLength={30}
          onChangeText={setSportName}
          hint="For example Swimming, Cricsal or Pickleball. It joins Kheldim's sports list."
        />
      )}
      <Field
        label="Court name"
        placeholder="Court 2"
        maxLength={40}
        value={name}
        onChangeText={setName}
      />
      <Field
        label="Format"
        placeholder="5-a-side, full court, 25 m pool"
        maxLength={60}
        value={format}
        onChangeText={setFormat}
      />
      <Field
        label="Price per hour (NPR)"
        keyboardType="number-pad"
        value={price}
        onChangeText={setPrice}
      />
      {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
      <Action
        title="Add court"
        icon="add"
        busy={busy}
        disabled={!ready}
        onPress={async () => {
          const body = {
            name: name.trim(),
            format: format.trim(),
            basePrice: Math.round(Number(price) * 100),
            ...(creating ? { sportName: sportName.trim() } : { sportId: chosen }),
          };
          const ok = await run(
            () => ownerApi.createCourt(ctx.venue.id, body),
            (r) =>
              `${body.name} added under ${r.sport.name}${r.hours ? ` · ${r.hours} bookable hours opened` : ''}`,
          );
          if (ok) onClose();
        }}
      />
    </Sheet>
  );
}
function EditCourt({ ctx, court, onClose }: { ctx: OwnerCtx; court: Court; onClose: () => void }) {
  const { run, busy, error } = useRun(ctx);
  const [name, setName] = useState(court.name);
  const [format, setFormat] = useState(court.format);
  const [price, setPrice] = useState(String(court.basePrice / 100));
  const [active, setActive] = useState<'yes' | 'no'>(court.active ? 'yes' : 'no');
  const [apply, setApply] = useState<'yes' | 'no'>('yes');
  return (
    <Sheet visible title={`Edit ${court.name}`} onClose={onClose}>
      <Field label="Court name" value={name} onChangeText={setName} />
      <Field label="Format" value={format} onChangeText={setFormat} placeholder="5-a-side" />
      <Field
        label="Base price per hour (NPR)"
        keyboardType="number-pad"
        value={price}
        onChangeText={setPrice}
      />
      <Text weight="bold" style={{ fontSize: 13 }}>
        Court is
      </Text>
      <Segment
        value={active}
        onChange={setActive}
        items={[
          { value: 'yes', label: 'Active' },
          { value: 'no', label: 'Inactive' },
        ]}
      />
      <Text weight="bold" style={{ fontSize: 13 }}>
        Apply the new price to hours already open for booking?
      </Text>
      <Segment
        value={apply}
        onChange={setApply}
        items={[
          { value: 'yes', label: 'Yes, reprice' },
          { value: 'no', label: 'New hours only' },
        ]}
      />
      {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
      <Action
        title="Save"
        busy={busy}
        disabled={name.trim().length < 2 || !(Number(price) > 0)}
        onPress={async () => {
          const body = {
            name: name.trim(),
            format: format.trim(),
            basePrice: Math.round(Number(price) * 100),
            active: active === 'yes',
            applyToFutureSlots: apply === 'yes',
          };
          if (
            await run(
              () => ownerApi.updateCourt(court.id, body),
              (r) => (r.repriced ? `Saved · ${r.repriced} future hours repriced` : 'Saved'),
            )
          )
            onClose();
        }}
      />
    </Sheet>
  );
}
/**
 * Tap any hours of a day to pick them: free hours can be blocked, blocked hours reopened,
 * optionally for the next days too. Booked hours can't be picked.
 */
function TimeBlocks({ ctx, court, onClose }: { ctx: OwnerCtx; court: Court; onClose: () => void }) {
  const { run, busy, error } = useRun(ctx);
  const [date, setDate] = useState(today());
  const [days, setDays] = useState<'1' | '7' | '30'>('1');
  const [reason, setReason] = useState('Maintenance');
  const [picked, setPicked] = useState<number[]>([]);
  const cal = useQuery({
    queryKey: ['owner', 'calendar', ctx.venue.id, date],
    queryFn: () => ownerApi.calendar(ctx.venue.id, date),
  });
  const slots = cal.data?.find((c) => c.id === court.id)?.slots ?? [];
  const toBlock = slots.filter((x) => picked.includes(x.hour) && x.state === 'AVAILABLE');
  const toOpen = slots.filter((x) => picked.includes(x.hour) && x.state === 'BLOCKED');
  const toggle = (h: number) =>
    setPicked((l) => (l.includes(h) ? l.filter((x) => x !== h) : [...l, h]));
  const preset = (from: number, to: number) =>
    setPicked(
      slots
        .filter((x) => x.hour >= from && x.hour < to && x.state === 'AVAILABLE')
        .map((x) => x.hour),
    );
  async function submit(unblock: boolean) {
    const hours = (unblock ? toOpen : toBlock).map((x) => x.hour);
    const n = Number(days);
    const ok = await run(
      () =>
        ownerApi.block(
          court.id,
          { date, hours, days: n, ...(unblock ? {} : { reason: reason.trim() }) },
          unblock,
        ),
      (r) =>
        `${r.changed} hour${r.changed === 1 ? '' : 's'} ${unblock ? 'reopened' : 'blocked'} · ${periodsLabel(hours)}${n > 1 ? ` for ${n} days` : ''}${r.skippedBooked ? ` · ${r.skippedBooked} already booked, left as is` : ''}`,
    );
    if (ok) setPicked([]);
  }
  return (
    <Sheet visible title={`Block or reopen · ${court.name}`} onClose={onClose}>
      <Text style={{ color: k.muted }}>
        Tap hours to pick them. Free hours you pick can be blocked; blocked hours can be reopened.
        Booked hours stay booked.
      </Text>
      <DateStep
        date={date}
        min={today()}
        onChange={(d) => {
          setDate(d);
          setPicked([]);
        }}
      />
      <Chips
        value=""
        onChange={(v) => {
          if (v === 'clear') return setPicked([]);
          const [from, to] = v.split('-').map(Number);
          preset(from!, to!);
        }}
        items={[
          { value: '6-9', label: 'Morning 6–9 AM' },
          { value: '13-15', label: 'Afternoon 1–3 PM' },
          { value: '17-21', label: 'Evening 5–9 PM' },
          { value: 'clear', label: 'Clear' },
        ]}
      />
      {!cal.data ? (
        <ActivityIndicator color={k.green} />
      ) : !slots.length ? (
        <Empty title="No bookable hours on this day" body="Set opening hours under Settings." />
      ) : (
        <View style={s.hourGrid}>
          {slots.map((x) => {
            const can = x.state === 'AVAILABLE' || x.state === 'BLOCKED';
            const on = picked.includes(x.hour);
            return (
              <Pressable
                key={x.id}
                accessibilityRole="button"
                accessibilityLabel={`${slotLabel(x.hour)}, ${x.state.toLowerCase()}`}
                accessibilityState={{ selected: on, disabled: !can }}
                disabled={!can}
                onPress={() => toggle(x.hour)}
                style={[
                  s.hour,
                  x.state === 'BLOCKED' && { backgroundColor: '#EEF1F0', borderStyle: 'solid' },
                  !can && { opacity: 0.45, borderStyle: 'solid' },
                  on && {
                    borderWidth: 2,
                    borderStyle: 'solid',
                    borderColor: x.state === 'BLOCKED' ? k.info : k.green,
                    backgroundColor: x.state === 'BLOCKED' ? k.infoBg : k.tileGreen,
                  },
                ]}
              >
                <Text weight="bold" numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 13 }}>
                  {slotLabel(x.hour)}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 15, color: k.muted }}>
                  {x.state === 'BOOKED'
                    ? 'Booked'
                    : x.state === 'PAST'
                      ? 'Past'
                      : x.state === 'BLOCKED'
                        ? (x.blockReason ?? 'Blocked')
                        : 'Open'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <Text weight="bold" style={{ fontSize: 13 }}>
        Repeat
      </Text>
      <Segment
        value={days}
        onChange={setDays}
        items={[
          { value: '1', label: 'Only this day' },
          { value: '7', label: '7 days' },
          { value: '30', label: '30 days' },
        ]}
      />
      <Field
        label="Reason"
        value={reason}
        onChangeText={setReason}
        hint="Shown on your calendar and dashboard when you block."
      />
      <Text style={{ fontSize: 13, color: k.ink2 }} accessibilityLiveRegion="polite">
        {picked.length
          ? `Picked ${periodsLabel(picked)}${days !== '1' ? `, repeated for ${days} days` : ''}.`
          : 'Nothing picked yet.'}
      </Text>
      {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Action
          title={`Reopen ${toOpen.length || ''}`.trim()}
          variant="outline"
          busy={busy}
          disabled={!toOpen.length}
          onPress={() => submit(true)}
          style={{ flex: 1 }}
        />
        <Action
          title={`Block ${toBlock.length || ''}`.trim()}
          variant="danger"
          busy={busy}
          disabled={!toBlock.length || reason.trim().length < 2}
          onPress={() => submit(false)}
          style={{ flex: 1 }}
        />
      </View>
    </Sheet>
  );
}

function Offers({ ctx }: { ctx: OwnerCtx }) {
  const { run, busy } = useRun(ctx);
  const offers = useQuery({
    queryKey: ['owner', 'offers', ctx.venue.id],
    queryFn: () => ownerApi.offers(ctx.venue.id),
  });
  const [creating, setCreating] = useState(false);
  const manage = ctx.can('MANAGER');
  return (
    <View style={{ gap: 12 }}>
      {manage && <Action title="New offer" icon="add" onPress={() => setCreating(true)} />}
      {!offers.data ? (
        <Loader error={offers.error} />
      ) : !offers.data.length ? (
        <Box>
          <Empty
            title="No offers yet"
            body="Create a coupon code players can use when booking this venue."
          />
        </Box>
      ) : (
        offers.data.map((o) => (
          <Box key={o.id}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text weight="bold" style={{ fontSize: 17, letterSpacing: 0.5 }}>
                  {o.code}
                </Text>
                <Text style={{ color: k.muted }}>{o.name}</Text>
              </View>
              <Pill
                value={o.state === 'ACTIVE' ? 'AVAILABLE' : 'COMPLETED'}
                label={
                  o.state === 'ACTIVE'
                    ? 'Active'
                    : o.state.charAt(0) + o.state.slice(1).toLowerCase()
                }
              />
            </View>
            <Text weight="medium" style={{ marginTop: 8 }}>
              {o.type === 'PERCENTAGE'
                ? `${o.value / 100}% off${o.maxDiscount ? ` (up to ${money(o.maxDiscount)})` : ''}`
                : `${money(o.value)} off`}
            </Text>
            <Text style={{ fontSize: 12, color: k.muted }}>
              {when(o.startsAt)} – {when(o.endsAt)}
            </Text>
            <Text style={{ fontSize: 13, marginTop: 4 }}>
              Used {o.redemptions}
              {o.totalLimit ? ` / ${o.totalLimit}` : ''} times · {money(o.discountGiven)} given
            </Text>
            {manage && o.state === 'ACTIVE' && (
              <Action
                title="Disable"
                variant="outline"
                busy={busy}
                onPress={() =>
                  run(() => ownerApi.disableOffer(ctx.venue.id, o.id), 'Offer disabled')
                }
                style={[s.small, { marginTop: 10, alignSelf: 'flex-start' }]}
              />
            )}
          </Box>
        ))
      )}
      {creating && <NewOffer ctx={ctx} onClose={() => setCreating(false)} />}
    </View>
  );
}
function NewOffer({ ctx, onClose }: { ctx: OwnerCtx; onClose: () => void }) {
  const { run, busy, error } = useRun(ctx);
  const [f, setF] = useState({
    code: '',
    name: '',
    type: 'PERCENTAGE' as 'PERCENTAGE' | 'FIXED',
    value: '10',
    maxDiscount: '',
    minAmount: '0',
    days: '30',
    totalLimit: '',
    perUserLimit: '1',
  });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  return (
    <Sheet visible title="New offer" onClose={onClose}>
      <Text style={{ color: k.muted }}>Active right away. Only valid at {ctx.venue.name}.</Text>
      <Field
        label="Coupon code"
        autoCapitalize="characters"
        value={f.code}
        onChangeText={(v) => set('code')(v.toUpperCase())}
      />
      <Field label="Name (for you)" value={f.name} onChangeText={set('name')} />
      <Segment
        value={f.type}
        onChange={(type) => setF((x) => ({ ...x, type }))}
        items={[
          { value: 'PERCENTAGE', label: 'Percent off' },
          { value: 'FIXED', label: 'Fixed amount off' },
        ]}
      />
      <Field
        label={f.type === 'PERCENTAGE' ? 'Percent' : 'Amount (NPR)'}
        keyboardType="number-pad"
        value={f.value}
        onChangeText={set('value')}
      />
      {f.type === 'PERCENTAGE' && (
        <Field
          label="Max discount (NPR, optional)"
          keyboardType="number-pad"
          value={f.maxDiscount}
          onChangeText={set('maxDiscount')}
        />
      )}
      <Field
        label="Minimum court amount (NPR)"
        keyboardType="number-pad"
        value={f.minAmount}
        onChangeText={set('minAmount')}
      />
      <Text weight="bold" style={{ fontSize: 13 }}>
        Valid for
      </Text>
      <Chips
        value={f.days}
        onChange={set('days')}
        items={['7', '14', '30', '60', '90'].map((d) => ({ value: d, label: `${d} days` }))}
      />
      <Field
        label="Total uses (optional)"
        keyboardType="number-pad"
        value={f.totalLimit}
        onChangeText={set('totalLimit')}
      />
      <Field
        label="Uses per player"
        keyboardType="number-pad"
        value={f.perUserLimit}
        onChangeText={set('perUserLimit')}
      />
      {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
      <Action
        title="Create offer"
        busy={busy}
        disabled={f.code.trim().length < 3 || f.name.trim().length < 3 || !(Number(f.value) > 0)}
        onPress={async () => {
          const now = Date.now();
          const body = {
            code: f.code.trim().toUpperCase(),
            name: f.name.trim(),
            type: f.type,
            value: Math.round(Number(f.value) * 100),
            maxDiscount:
              f.type === 'PERCENTAGE' && f.maxDiscount
                ? Math.round(Number(f.maxDiscount) * 100)
                : null,
            minAmount: Math.round(Number(f.minAmount || 0) * 100),
            startsAt: new Date(now).toISOString(),
            endsAt: new Date(now + Number(f.days) * 86400000).toISOString(),
            totalLimit: f.totalLimit ? Number(f.totalLimit) : null,
            perUserLimit: Number(f.perUserLimit || 1),
          };
          if (await run(() => ownerApi.createOffer(ctx.venue.id, body), 'Offer created')) onClose();
        }}
      />
    </Sheet>
  );
}

function Customers({ ctx }: { ctx: OwnerCtx }) {
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['owner', 'customers', ctx.venue.id, search],
    queryFn: () => ownerApi.customers(ctx.venue.id, search.trim() || undefined),
  });
  return (
    <View style={{ gap: 12 }}>
      <Field label="Search" placeholder="Name or phone" value={search} onChangeText={setSearch} />
      {!list.data ? (
        <Loader error={list.error} />
      ) : !list.data.length ? (
        <Box>
          <Empty title="No customers yet" />
        </Box>
      ) : (
        list.data.map((c) => (
          <View key={c.id} style={s.row}>
            <View style={s.avatar}>
              <Text weight="bold" style={{ color: k.green }}>
                {c.name
                  .split(/\s+/)
                  .map((w) => w[0])
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text weight="bold">{c.name}</Text>
              <Text style={{ fontSize: 12, color: k.muted }}>
                {c.phone} · last {when(c.lastVisit)}
              </Text>
              <Text style={{ fontSize: 12, color: k.ink2 }}>
                {c.channels.map((x) => CHANNEL[x] ?? x).join(', ')}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text weight="bold">{money(c.spent)}</Text>
              <Text style={{ fontSize: 12, color: k.muted }}>
                {c.bookings} booking{c.bookings === 1 ? '' : 's'}
              </Text>
            </View>
          </View>
        ))
      )}
    </View>
  );
}

function StaffList({ ctx }: { ctx: OwnerCtx }) {
  const { run, busy, error } = useRun(ctx);
  const staff = useQuery({
    queryKey: ['owner', 'staff', ctx.venue.id],
    queryFn: () => ownerApi.staff(ctx.venue.id),
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'MANAGER' | 'CASHIER'>('CASHIER');
  return (
    <View style={{ gap: 12 }}>
      <Box style={{ backgroundColor: k.surface2 }}>
        <Text style={{ fontSize: 13, color: k.ink2 }}>
          Cashiers take bookings and payments. Managers can also change prices, block time, run
          offers and see reports. Staff sign in with their own number in the Kheldim app or on the
          web POS.
        </Text>
      </Box>
      <Action title="Add staff" icon="person-add-outline" onPress={() => setAdding(true)} />
      {!staff.data ? (
        <Loader error={staff.error} />
      ) : !staff.data.length ? (
        <Box>
          <Empty title="No staff yet" />
        </Box>
      ) : (
        staff.data.map((m) => (
          <View key={m.userId} style={s.row}>
            <View style={{ flex: 1 }}>
              <Text weight="bold">{m.name}</Text>
              <Text style={{ fontSize: 12, color: k.muted }}>
                {m.phone} · {ROLE[m.role]}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${m.name}`}
              disabled={busy}
              hitSlop={8}
              onPress={() =>
                run(() => ownerApi.removeStaff(ctx.venue.id, m.userId), `${m.name} removed`)
              }
            >
              <Icon name="trash-outline" size={20} color={k.danger} />
            </Pressable>
          </View>
        ))
      )}
      {!!error && !adding && <Text style={{ color: k.danger }}>{error}</Text>}
      <Sheet visible={adding} title="Add staff" onClose={() => setAdding(false)}>
        <Field label="Name" value={name} onChangeText={setName} />
        <Field
          label="Mobile number"
          keyboardType="phone-pad"
          placeholder="98XXXXXXXX"
          value={phone}
          onChangeText={setPhone}
        />
        <Segment
          value={role}
          onChange={setRole}
          items={[
            { value: 'CASHIER', label: 'Cashier' },
            { value: 'MANAGER', label: 'Manager' },
          ]}
        />
        {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
        <Action
          title="Add"
          busy={busy}
          disabled={name.trim().length < 2 || phone.trim().length < 10}
          onPress={async () => {
            if (
              await run(
                () =>
                  ownerApi.addStaff(ctx.venue.id, { name: name.trim(), phone: phone.trim(), role }),
                'Staff added',
              )
            ) {
              setAdding(false);
              setName('');
              setPhone('');
            }
          }}
        />
      </Sheet>
    </View>
  );
}

function Reports({ ctx }: { ctx: OwnerCtx }) {
  const [range, setRange] = useState<'7' | '30' | '90'>('7');
  const [metric, setMetric] = useState<'revenue' | 'bookings'>('revenue');
  const to = today();
  const from = shiftDay(to, -(Number(range) - 1));
  const report = useQuery({
    queryKey: ['owner', 'report', ctx.venue.id, from, to],
    queryFn: () => ownerApi.reports(ctx.venue.id, from, to),
    placeholderData: (p) => p,
  });
  const r = report.data;
  const value = (d: { bookings: number; revenue: number }) =>
    metric === 'revenue' ? d.revenue : d.bookings;
  return (
    <View style={{ gap: 14 }}>
      <Segment
        value={range}
        onChange={setRange}
        items={[
          { value: '7', label: '7 days' },
          { value: '30', label: '30 days' },
          { value: '90', label: '90 days' },
        ]}
      />
      {!r ? (
        <Loader error={report.error} />
      ) : (
        <>
          <View style={s.stats}>
            <Stat label="Bookings" value={String(r.totals.bookings)} />
            <Stat label="Booking value" value={money(r.totals.revenue)} />
            <Stat label="Money received" value={money(r.totals.collected)} />
            <Stat label="Kheldim commission" value={money(r.totals.commission)} />
          </View>
          <Box
            title="Per day"
            right={
              <Segment
                value={metric}
                onChange={setMetric}
                items={[
                  { value: 'revenue', label: 'Value' },
                  { value: 'bookings', label: 'Bookings' },
                ]}
              />
            }
          >
            {r.daily.length <= 7 ? (
              <WeekChart
                data={r.daily.map((d) => ({
                  date: d.date,
                  value: metric === 'revenue' ? d.revenue / 100 : d.bookings,
                }))}
                highlight={to}
                format={(v) =>
                  metric === 'revenue'
                    ? v >= 1000
                      ? `${+(v / 1000).toFixed(1)}K`
                      : String(v)
                    : String(v)
                }
              />
            ) : (
              <Bars
                rows={r.daily
                  .filter((d) => value(d) > 0)
                  .map((d) => ({
                    label: d.date,
                    value: value(d),
                    text: metric === 'revenue' ? money(d.revenue) : String(d.bookings),
                  }))}
              />
            )}
          </Box>
          <Box title="By court">
            <Bars
              rows={r.byCourt.map((c) => ({
                label: c.court,
                value: c.revenue,
                text: `${money(c.revenue)} · ${c.hours} h`,
              }))}
            />
          </Box>
          <Box title="By source">
            <Bars
              rows={r.byChannel.map((c) => ({
                label: CHANNEL[c.channel] ?? c.channel,
                value: c.bookings,
                text: `${c.bookings} · ${money(c.revenue)}`,
              }))}
            />
          </Box>
          <Box title="Busiest hours">
            <Bars
              rows={r.byHour.map((h) => ({
                label: hourLabel(h.hour),
                value: h.bookings,
                text: `${h.bookings} hours booked`,
              }))}
            />
          </Box>
          <Box title="Money received by method">
            <Bars
              rows={Object.entries(r.collectedByMethod ?? {}).map(([m, v]) => ({
                label: METHOD[m] ?? m,
                value: v,
                text: money(v),
              }))}
            />
          </Box>
          <Text style={{ fontSize: 12, color: k.muted, textAlign: 'center' }}>
            Bookings played in the period, by game date. Export CSV from the web POS.
          </Text>
        </>
      )}
    </View>
  );
}

function Stepper({
  label,
  value,
  onChange,
  min,
  max,
  format,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  format: (v: number) => string;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6,
      }}
    >
      <Text weight="bold" style={{ fontSize: 14 }}>
        {label}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          disabled={value <= min}
          onPress={() => onChange(value - 1)}
          style={[s.step, value <= min && { opacity: 0.35 }]}
        >
          <Icon name="remove" size={18} color={k.ink} />
        </Pressable>
        <Text weight="bold" style={{ minWidth: 84, textAlign: 'center' }}>
          {format(value)}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          disabled={value >= max}
          onPress={() => onChange(value + 1)}
          style={[s.step, value >= max && { opacity: 0.35 }]}
        >
          <Icon name="add" size={18} color={k.ink} />
        </Pressable>
      </View>
    </View>
  );
}
function Settings({ ctx }: { ctx: OwnerCtx }) {
  const user = useApp((x) => x.user);
  const { run, busy, error } = useRun(ctx);
  const data = useQuery({
    queryKey: ['owner', 'courts', ctx.venue.id],
    queryFn: () => ownerApi.courts(ctx.venue.id),
  });
  const [f, setF] = useState({
    openingHour: 6,
    closingHour: 22,
    cancellationHours: 24,
    amenities: '',
  });
  useEffect(() => {
    const v = data.data?.venue;
    if (v)
      setF({
        openingHour: v.openingHour ?? 6,
        closingHour: v.closingHour ?? 21,
        cancellationHours: v.cancellationHours,
        amenities: v.amenities.join(', '),
      });
  }, [data.data]);
  const manage = ctx.can('MANAGER');
  return (
    <View style={{ gap: 14 }}>
      <Box title="Venue hours and policy">
        {!data.data ? (
          <Loader error={data.error} />
        ) : (
          <View style={{ gap: 8 }}>
            <Stepper
              label="Opens at"
              value={f.openingHour}
              min={0}
              max={Math.min(23, f.closingHour - 1)}
              format={hourLabel}
              onChange={(openingHour) => manage && setF({ ...f, openingHour })}
            />
            <Stepper
              label="Closes at"
              value={f.closingHour}
              min={f.openingHour + 1}
              max={24}
              format={(h) => (h === 24 ? 'Midnight' : hourLabel(h))}
              onChange={(closingHour) => manage && setF({ ...f, closingHour })}
            />
            <Stepper
              label="Free cancellation"
              value={f.cancellationHours}
              min={0}
              max={168}
              format={(h) => `${h} h before`}
              onChange={(cancellationHours) => manage && setF({ ...f, cancellationHours })}
            />
            <Field
              label="Amenities"
              editable={manage}
              hint="Comma separated, shown to players"
              value={f.amenities}
              onChangeText={(amenities) => setF({ ...f, amenities })}
            />
            {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
            {manage ? (
              <Action
                title="Save settings"
                busy={busy}
                disabled={f.closingHour <= f.openingHour}
                onPress={() =>
                  run(
                    () =>
                      ownerApi.updateVenue(ctx.venue.id, {
                        openingHour: f.openingHour,
                        closingHour: f.closingHour,
                        cancellationHours: f.cancellationHours,
                        amenities: f.amenities
                          .split(',')
                          .map((a) => a.trim())
                          .filter(Boolean),
                      }),
                    'Settings saved. New hours apply to bookable slots from now on.',
                  )
                }
              />
            ) : (
              <Text style={{ fontSize: 12, color: k.muted }}>
                Only the owner or a manager can change these.
              </Text>
            )}
            <Text style={{ fontSize: 12, color: k.muted }}>
              To change the venue name, address or photos, contact Kheldim support so the listing
              can be re-verified.
            </Text>
          </View>
        )}
      </Box>
      <Box title="Your account">
        <Text weight="bold">{user?.name}</Text>
        <Text style={{ color: k.muted, marginBottom: 12 }}>
          {user?.phone} · {ROLE[ctx.venue.role]} at {ctx.venue.name}
        </Text>
        <Action
          title="Sign out"
          icon="log-out-outline"
          variant="outline"
          onPress={() => router.push('/account/logout')}
        />
      </Box>
    </View>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 26, lineHeight: 32, letterSpacing: -0.6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: k.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: k.border,
    padding: 12,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: k.border,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stat: {
    width: '48.4%',
    backgroundColor: k.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: k.border,
    padding: 12,
  },
  small: { minHeight: 38, paddingHorizontal: 12 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: k.tileGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  step: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: k.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hourGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hour: {
    width: '31.5%',
    minHeight: 54,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CFD8D4',
    backgroundColor: k.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
});
