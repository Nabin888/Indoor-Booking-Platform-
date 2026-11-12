import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import type { BookingDetail, CalendarCourt } from '@kheldim/domain';
import { Icon, Text } from '../components/ui';
import { useApp } from '../lib/state';
import { ApiError } from '../lib/gateway';
import {
  CHANNEL,
  METHOD,
  clock,
  compact,
  dateOf,
  dayShort,
  dayTitle,
  money,
  ownerApi,
  shiftDay,
  slotLabel,
  timeRange,
  today,
  type Method,
  type Role,
} from './api';
import { BookedCelebration } from './Celebrate';
import { SourcesDonut, WeekChart } from './charts';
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
  useSportFilter,
  type OwnerCtx,
} from './kit';
import { MoreScreen } from './More';

type Tab = 'overview' | 'calendar' | 'pos' | 'bookings' | 'more';
type PosPreset = { date?: string; courtId?: string; slotId?: string };
const LEVEL: Record<Role, number> = { CASHIER: 1, MANAGER: 2, OWNER: 3 };
const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** Turf owner POS on the phone: the same owner API and sections as the web POS. */
export function OwnerPos() {
  const user = useApp((s) => s.user);
  const client = useQueryClient();
  const venues = useQuery({
    queryKey: ['owner', 'workspaces'],
    queryFn: ownerApi.workspaces,
    enabled: !!user,
  });
  const [venueId, setVenueId] = useState('');
  const [tab, setTab] = useState<Tab>('overview');
  const [preset, setPreset] = useState<PosPreset>({});
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  if (!user)
    return (
      <SafeAreaView style={[s.center, { backgroundColor: k.bg }]}>
        <Text weight="bold" style={{ fontSize: 18 }}>
          Sign in to open your venue workspace
        </Text>
        <Action
          title="Sign in"
          onPress={() => router.replace('/login')}
          style={{ marginTop: 14 }}
        />
      </SafeAreaView>
    );
  if (venues.isLoading)
    return (
      <SafeAreaView style={s.center}>
        <ActivityIndicator color={k.green} />
      </SafeAreaView>
    );
  const list = venues.data ?? [];
  const venue =
    list.find((v) => v.id === venueId) ?? list.find((v) => v.status === 'APPROVED') ?? list[0];
  if (venues.error || !venue)
    return (
      <SafeAreaView style={[s.center, { backgroundColor: k.bg, padding: 24 }]}>
        <Text weight="bold" style={{ fontSize: 18, textAlign: 'center' }}>
          {venues.error ? 'Could not open your workspace' : 'No venue linked to this number'}
        </Text>
        <Text style={{ color: k.muted, textAlign: 'center', marginTop: 6 }}>
          {venues.error
            ? message(venues.error)
            : 'Ask your venue owner to add you as staff, or contact Kheldim.'}
        </Text>
        <Action
          title="Back to player app"
          variant="outline"
          onPress={() => router.replace('/')}
          style={{ marginTop: 16 }}
        />
      </SafeAreaView>
    );
  const ctx: OwnerCtx = {
    venue,
    can: (min) => LEVEL[venue.role] >= LEVEL[min],
    openBooking: setBookingId,
    toast: setNotice,
  };
  const book = (p: PosPreset) => {
    setPreset(p);
    setTab('pos');
  };
  return (
    <View style={{ flex: 1, backgroundColor: k.bg }}>
      <SafeAreaView edges={['top']} style={{ backgroundColor: k.rail }}>
        <View style={s.header}>
          <View>
            <Text weight="bold" style={{ color: '#fff', fontSize: 20, lineHeight: 24 }}>
              <Text weight="bold" style={{ color: k.lime, fontSize: 20 }}>
                K{' '}
              </Text>
              Kheldim
            </Text>
            <Text
              weight="bold"
              style={{ color: '#8D9A96', fontSize: 10, lineHeight: 14, letterSpacing: 1.2 }}
            >
              OWNER WORKSPACE
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Needs attention"
              style={s.headerBtn}
              onPress={() => setTab('overview')}
            >
              <Icon name="notifications-outline" size={21} color="#fff" />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More"
              style={s.headerBtn}
              onPress={() => setTab('more')}
            >
              <Icon name="person-circle-outline" size={23} color="#fff" />
            </Pressable>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Venue: ${venue.name}. Change venue`}
          onPress={() => list.length > 1 && setPicker(true)}
          style={s.venuePill}
        >
          <View style={s.pitch} />
          <Text weight="bold" numberOfLines={1} style={{ color: '#fff', flex: 1 }}>
            {venue.name}
          </Text>
          {list.length > 1 && <Icon name="chevron-down" size={18} color="#fff" />}
        </Pressable>
      </SafeAreaView>
      <View style={{ flex: 1 }}>
        {tab === 'overview' && <Overview ctx={ctx} onBook={book} onTab={setTab} />}
        {tab === 'calendar' && <CalendarScreen ctx={ctx} onBook={book} />}
        {tab === 'pos' && <PosScreen key={JSON.stringify(preset)} ctx={ctx} preset={preset} />}
        {tab === 'bookings' && <BookingsScreen ctx={ctx} />}
        {tab === 'more' && <MoreScreen ctx={ctx} />}
      </View>
      {!!notice && (
        <View style={s.toast} accessibilityLiveRegion="polite">
          <Text style={{ color: '#fff' }}>{notice}</Text>
        </View>
      )}
      <SafeAreaView edges={['bottom']} style={s.tabBar}>
        {(
          [
            ['overview', 'Overview', 'grid-outline'],
            ['calendar', 'Calendar', 'calendar-outline'],
            ['pos', 'Walk-in POS', 'cart-outline'],
            ['bookings', 'Bookings', 'list-outline'],
            ['more', 'More', 'menu-outline'],
          ] as const
        ).map(([key, label, icon]) => {
          const on = tab === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={label}
              onPress={() => {
                if (key === 'pos') setPreset({});
                setTab(key);
              }}
              style={s.tabItem}
            >
              <View style={[s.tabIcon, on && { backgroundColor: k.lime }]}>
                <Icon name={icon} size={21} color={on ? k.limeInk : '#C9D2CF'} />
              </View>
              <Text
                weight={on ? 'bold' : 'medium'}
                numberOfLines={1}
                style={{ fontSize: 11, lineHeight: 14, color: on ? '#fff' : '#9AA6A2' }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </SafeAreaView>
      <BookingSheet
        id={bookingId}
        onClose={() => {
          setBookingId(null);
          void client.invalidateQueries({ queryKey: ['owner'] });
        }}
        ctx={ctx}
      />
      <Sheet visible={picker} title="Your venues" onClose={() => setPicker(false)}>
        {list.map((v) => (
          <Pressable
            key={v.id}
            accessibilityRole="button"
            onPress={() => {
              setVenueId(v.id);
              setPicker(false);
            }}
            style={[s.listRow, v.id === venue.id && { borderColor: k.green }]}
          >
            <View style={{ flex: 1 }}>
              <Text weight="bold">{v.name}</Text>
              <Text style={{ fontSize: 12, color: k.muted }}>
                {v.city} ·{' '}
                {v.role === 'OWNER' ? 'Owner' : v.role === 'MANAGER' ? 'Manager' : 'Cashier'}
                {v.status !== 'APPROVED' ? ' · not live yet' : ''}
              </Text>
            </View>
            {v.id === venue.id && <Icon name="checkmark-circle" size={22} color={k.green} />}
          </Pressable>
        ))}
      </Sheet>
    </View>
  );
}

function Overview({
  ctx,
  onBook,
  onTab,
}: {
  ctx: OwnerCtx;
  onBook: (p: PosPreset) => void;
  onTab: (t: Tab) => void;
}) {
  const [date, setDate] = useState(today());
  const [metric, setMetric] = useState<'bookings' | 'revenue'>('bookings');
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'completed'>('all');
  const [invoice, setInvoice] = useState(false);
  const dash = useQuery({
    queryKey: ['owner', 'dashboard', ctx.venue.id, date],
    queryFn: () => ownerApi.dashboard(ctx.venue.id, date),
    refetchInterval: 60000,
  });
  const d = dash.data;
  const isToday = date === today();
  const rows = (d?.bookings ?? []).filter((b) =>
    filter === 'all'
      ? true
      : filter === 'completed'
        ? b.state === 'COMPLETED'
        : b.state !== 'COMPLETED',
  );
  const kpis = d
    ? [
        [
          isToday ? "Today's Bookings" : 'Bookings',
          String(d.kpis.todaysBookings),
          'calendar-outline',
          k.tileGreen,
          '#16A34A',
        ],
        ['Completed', String(d.kpis.completed), 'checkmark-circle-outline', k.tileGreen, '#16A34A'],
        [
          isToday ? 'Remaining Today' : 'Remaining',
          String(d.kpis.remaining),
          'time-outline',
          k.tileAmber,
          '#F59E0B',
        ],
        [
          'Available Court-hours',
          String(d.kpis.availableCourtHours),
          'calendar-clear-outline',
          k.tileBlue,
          '#3B82F6',
        ],
        [
          isToday ? 'Collected Today' : 'Collected',
          money(d.kpis.collectedToday),
          'wallet-outline',
          k.tileGreen,
          '#16A34A',
        ],
        ['Outstanding', money(d.kpis.outstanding), 'document-text-outline', k.tileRed, '#EF4444'],
        [
          'Occupancy',
          d.kpis.occupancy === null ? '—' : `${Math.round(d.kpis.occupancy * 100)}%`,
          'bar-chart-outline',
          k.tileViolet,
          '#7C3AED',
        ],
        [
          'Live Courts',
          `${d.kpis.liveCourts} / ${d.kpis.totalCourts}`,
          'easel-outline',
          k.tileTeal,
          '#0F9D76',
        ],
      ]
    : [];
  return (
    <ScrollView contentContainerStyle={s.page} refreshControl={undefined}>
      <Text weight="bold" style={s.h1}>
        Arena overview
      </Text>
      <Text style={{ color: k.ink2, marginBottom: 12 }}>
        {dayTitle(date)} · {isToday ? 'Here’s your day at a glance.' : 'Viewing this day.'}
      </Text>
      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
        <DateStep date={date} onChange={setDate} />
        <Action
          title="New Booking"
          icon="add"
          onPress={() => onBook({ date })}
          style={{ flex: 1 }}
        />
      </View>
      {ctx.venue.status !== 'APPROVED' && (
        <Box style={{ backgroundColor: k.warnBg, marginBottom: 12 }}>
          <Text>This venue is not live yet. Players cannot book it until Kheldim approves it.</Text>
        </Box>
      )}
      {dash.error && !d ? (
        <Box>
          <Empty title="Could not load the dashboard" body={message(dash.error)} />
        </Box>
      ) : !d ? (
        <ActivityIndicator color={k.green} style={{ margin: 30 }} />
      ) : (
        <View style={{ gap: 14 }}>
          <View style={s.kpiGrid}>
            {kpis.map(([label, value, icon, bg, color]) => (
              <View key={label} style={s.kpi}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Tile icon={icon!} bg={bg!} color={color!} size={32} />
                  <Text
                    numberOfLines={2}
                    style={{ flex: 1, fontSize: 12, lineHeight: 15, color: k.ink2 }}
                  >
                    {label}
                  </Text>
                </View>
                <Text
                  weight="bold"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ fontSize: 20, lineHeight: 26 }}
                >
                  {value}
                </Text>
              </View>
            ))}
          </View>
          <Box
            title="Bookings this week"
            right={
              <Segment
                value={metric}
                onChange={setMetric}
                items={[
                  { value: 'bookings', label: 'Bookings' },
                  { value: 'revenue', label: 'Revenue' },
                ]}
              />
            }
          >
            <WeekChart
              data={d.week.map((w) => ({
                date: w.date,
                value: metric === 'bookings' ? w.bookings : w.revenue / 100,
              }))}
              highlight={date}
              format={(v) => (metric === 'bookings' ? String(v) : compact(v))}
            />
          </Box>
          <Box title="Booking sources">
            {d.kpis.todaysBookings ? (
              <SourcesDonut
                items={d.sources.map((x) => ({ label: CHANNEL[x.channel]!, value: x.count }))}
              />
            ) : (
              <Empty title="No bookings yet" />
            )}
          </Box>
          <Box title="Live court status">
            <View style={{ gap: 10 }}>
              {d.courts.map((c) => (
                <View key={c.courtId} style={[s.listRow, { marginBottom: 0 }]}>
                  <View style={[s.pitch, { width: 64, height: 40 }]} />
                  <View style={{ flex: 1 }}>
                    <Text weight="bold">{c.name}</Text>
                    <Text style={{ fontSize: 12, color: k.muted }}>{c.format}</Text>
                  </View>
                  {c.status === 'IN_PLAY' && c.current ? (
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <Pill value="IN_PLAY" />
                      <Text style={{ fontSize: 11, color: k.muted }}>
                        {timeRange(c.current.startsAt, c.current.endsAt)}
                      </Text>
                    </View>
                  ) : c.status === 'NEXT' && c.next ? (
                    <Pill value="UPCOMING" label={`Next at ${clock(c.next.startsAt)}`} />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => onBook({ date, courtId: c.courtId })}
                      style={s.bookSlot}
                    >
                      <Text weight="bold" style={{ color: '#fff', fontSize: 12 }}>
                        Book slot
                      </Text>
                    </Pressable>
                  )}
                </View>
              ))}
              {!d.courts.length && <Empty title="No active courts" />}
            </View>
          </Box>
          <Box
            title={isToday ? 'Today’s bookings' : 'Bookings'}
            right={
              <Pressable onPress={() => onTab('bookings')}>
                <Text weight="bold" style={{ color: k.ok }}>
                  See all →
                </Text>
              </Pressable>
            }
          >
            <Segment
              value={filter}
              onChange={setFilter}
              items={[
                { value: 'all', label: 'All' },
                { value: 'upcoming', label: 'Upcoming' },
                { value: 'completed', label: 'Completed' },
              ]}
            />
            <View style={{ marginTop: 10 }}>
              {rows.length ? (
                rows
                  .slice(0, 8)
                  .map((b) => (
                    <BookingItem key={b.id} b={b} onPress={() => ctx.openBooking(b.id)} />
                  ))
              ) : (
                <Empty title="No bookings to show" />
              )}
            </View>
          </Box>
          <Box title="Needs attention">
            <Attention
              icon="bar-chart-outline"
              bg={k.tileRed}
              color="#EF4444"
              title={`${d.attention.balances.count} balance${d.attention.balances.count === 1 ? '' : 's'} to collect`}
              detail={`Total: ${money(d.attention.balances.total)}`}
              onPress={() => onTab('bookings')}
            />
            <Attention
              icon="time-outline"
              bg={k.tileAmber}
              color="#F59E0B"
              title={`${d.attention.awaiting.count} booking${d.attention.awaiting.count === 1 ? '' : 's'} awaiting confirmation`}
              detail={
                d.attention.awaiting.first
                  ? `${d.attention.awaiting.first.courtName} · ${timeRange(d.attention.awaiting.first.startsAt, d.attention.awaiting.first.endsAt)}`
                  : 'Online payments still in progress'
              }
              onPress={() =>
                d.attention.awaiting.first && ctx.openBooking(d.attention.awaiting.first.id)
              }
            />
            {(d.attention.maintenance.length ? d.attention.maintenance.slice(0, 2) : [null]).map(
              (m, i) => (
                <Attention
                  key={i}
                  icon="construct-outline"
                  bg={k.tileBlue}
                  color="#3B82F6"
                  title={m ? `${m.court} · ${m.reason}` : 'No maintenance scheduled'}
                  detail={
                    m
                      ? `${dateOf(m.startsAt)} · ${timeRange(m.startsAt, m.endsAt)}`
                      : 'Block court time under More → Courts & Pricing'
                  }
                  onPress={() => onTab('more')}
                />
              ),
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Action
                title="Walk-in POS"
                icon="cart-outline"
                onPress={() => onBook({})}
                style={{ flex: 1 }}
              />
              <Action
                title="Create invoice"
                icon="document-text-outline"
                variant="outline"
                onPress={() => setInvoice(true)}
                style={{ flex: 1 }}
              />
            </View>
          </Box>
        </View>
      )}
      <Sheet visible={invoice} title="Create invoice" onClose={() => setInvoice(false)}>
        <Text style={{ color: k.muted }}>Choose a booking, then share its receipt.</Text>
        {(d?.bookings ?? [])
          .filter((b) => b.state !== 'AWAITING_PAYMENT')
          .map((b) => (
            <BookingItem
              key={b.id}
              b={b}
              onPress={() => {
                setInvoice(false);
                ctx.openBooking(b.id);
              }}
            />
          ))}
      </Sheet>
    </ScrollView>
  );
}
function Attention({
  icon,
  bg,
  color,
  title,
  detail,
  onPress,
}: {
  icon: string;
  bg: string;
  color: string;
  title: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: k.border,
      }}
    >
      <Tile icon={icon} bg={bg} color={color} size={38} />
      <View style={{ flex: 1 }}>
        <Text weight="medium">{title}</Text>
        <Text style={{ fontSize: 12, color: k.muted }}>{detail}</Text>
      </View>
      <Icon name="chevron-forward" size={18} color={k.muted} />
    </Pressable>
  );
}

function CalendarScreen({ ctx, onBook }: { ctx: OwnerCtx; onBook: (p: PosPreset) => void }) {
  const [date, setDate] = useState(today());
  const [courtId, setCourtId] = useState('');
  const cal = useQuery({
    queryKey: ['owner', 'calendar', ctx.venue.id, date],
    queryFn: () => ownerApi.calendar(ctx.venue.id, date),
    refetchInterval: 60000,
  });
  const { shown, chips } = useSportFilter(cal.data);
  const court = shown.find((c) => c.id === courtId) ?? shown[0];
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Text weight="bold" style={s.h1}>
        Booking calendar
      </Text>
      <View style={{ marginVertical: 12 }}>
        <DateStep date={date} onChange={setDate} />
      </View>
      {!cal.data ? (
        <ActivityIndicator color={k.green} style={{ margin: 30 }} />
      ) : !court ? (
        <Box>
          <Empty title="No active courts" />
        </Box>
      ) : (
        <>
          {chips && <View style={{ marginBottom: 8 }}>{chips}</View>}
          <Chips
            value={court.id}
            onChange={setCourtId}
            items={shown.map((c) => ({ value: c.id, label: `${c.name} · ${c.sport}` }))}
          />
          <View style={{ gap: 8, marginTop: 12 }}>
            {court.slots.map((slot) => {
              const b = slot.booking;
              return (
                <Pressable
                  key={slot.id}
                  accessibilityRole="button"
                  disabled={slot.state === 'PAST' || slot.state === 'BLOCKED'}
                  onPress={() =>
                    b ? ctx.openBooking(b.id) : onBook({ date, courtId: court.id, slotId: slot.id })
                  }
                  style={[
                    s.calRow,
                    b && {
                      backgroundColor: b.state === 'AWAITING_PAYMENT' ? k.tileAmber : k.tileGreen,
                      borderStyle: 'solid',
                      borderColor: 'transparent',
                    },
                    slot.state === 'BLOCKED' && {
                      backgroundColor: '#EEF1F0',
                      borderStyle: 'solid',
                    },
                    slot.state === 'PAST' && { opacity: 0.45 },
                  ]}
                >
                  <Text weight="bold" style={{ width: 96, fontSize: 13 }}>
                    {slotLabel(slot.hour)}
                  </Text>
                  <View style={{ flex: 1 }}>
                    {b ? (
                      <>
                        <Text weight="bold">{b.customerName}</Text>
                        <Text style={{ fontSize: 12, color: k.ink2 }}>
                          {CHANNEL[b.channel]} ·{' '}
                          {b.paymentState === 'PAID' ? 'paid' : `${money(b.outstanding)} due`}
                        </Text>
                      </>
                    ) : slot.state === 'BLOCKED' ? (
                      <Text style={{ color: k.ink2 }}>{slot.blockReason ?? 'Blocked'}</Text>
                    ) : slot.state === 'PAST' ? (
                      <Text style={{ color: k.muted }}>Past</Text>
                    ) : (
                      <Text style={{ color: k.ok }}>Free · {money(slot.price)}</Text>
                    )}
                  </View>
                  {!b && slot.state === 'AVAILABLE' && (
                    <Icon name="add-circle" size={24} color={k.green} />
                  )}
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </ScrollView>
  );
}

type SlotRow = CalendarCourt['slots'][number];
type SlotStatus = 'free' | 'booked' | 'hold' | 'play' | 'in' | 'done' | 'blocked' | 'past';
const STATUS_LABEL: Record<SlotStatus, string> = {
  free: 'Open',
  booked: 'Booked',
  hold: 'On hold',
  play: 'In play',
  in: 'Checked in',
  done: 'Done',
  blocked: 'Blocked',
  past: 'Past',
};
const CELL: Record<SlotStatus, { bg: string; border: string; ink: string }> = {
  free: { bg: '#F1FBF3', border: '#86D39A', ink: k.ok },
  booked: { bg: '#E8F0FF', border: '#C7D7FE', ink: '#1D4ED8' },
  hold: { bg: '#FFF4DC', border: '#FCD34D', ink: '#B45309' },
  play: { bg: '#DCFCE7', border: '#22C55E', ink: '#15803D' },
  in: { bg: '#DCFCE7', border: '#4ADE80', ink: '#15803D' },
  done: { bg: '#F1F5F4', border: k.border, ink: k.muted },
  blocked: { bg: '#EEF1F0', border: '#E1E6E4', ink: k.muted },
  past: { bg: '#F6F8F7', border: k.border, ink: '#A3AEAA' },
};
const ACCENTS = ['#16A34A', '#2563EB', '#F59E0B', '#DB2777', '#0891B2', '#7C3AED'];
const rupees = (paisa: number) => (paisa / 100).toLocaleString('en-IN');
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
function statusOf(s: SlotRow): SlotStatus {
  if (s.state === 'AVAILABLE') return 'free';
  if (s.state === 'BLOCKED') return 'blocked';
  const b = s.booking;
  if (!b) return 'past';
  if (b.state === 'AWAITING_PAYMENT') return 'hold';
  if (b.state === 'IN_PLAY') return 'play';
  if (b.state === 'CHECKED_IN') return 'in';
  if (b.state === 'COMPLETED') return 'done';
  return 'booked';
}

function PosScreen({ ctx, preset }: { ctx: OwnerCtx; preset: PosPreset }) {
  const client = useQueryClient();
  const [date, setDate] = useState(preset.date ?? today());
  const [pick, setPick] = useState<{ courtId: string; slots: string[] } | null>(
    preset.courtId && preset.slotId ? { courtId: preset.courtId, slots: [preset.slotId] } : null,
  );
  const [channel, setChannel] = useState<'WALK_IN' | 'PHONE'>('WALK_IN');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pay, setPay] = useState<'FULL' | 'PART' | 'LATER'>('FULL');
  const [part, setPart] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [key, setKey] = useState(() => Crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<BookingDetail | null>(null);
  const [flash, setFlash] = useState<string[]>([]);
  const cal = useQuery({
    queryKey: ['owner', 'calendar', ctx.venue.id, date],
    queryFn: () => ownerApi.calendar(ctx.venue.id, date),
    refetchInterval: 60000,
  });
  const courts = useMemo(() => cal.data ?? [], [cal.data]);
  const sections = useMemo(() => {
    const bySport = new Map<string, CalendarCourt[]>();
    for (const c of courts) bySport.set(c.sport, [...(bySport.get(c.sport) ?? []), c]);
    return [...bySport.entries()].map(([sport, list], i) => ({
      sport,
      courts: list,
      accent: ACCENTS[i % ACCENTS.length]!,
    }));
  }, [courts]);
  // One sport at a time, so each court's whole day fits on screen without side-scrolling.
  const [sportTab, setSportTab] = useState('');
  const active =
    sections.find((x) => x.sport === sportTab) ??
    sections.find((x) => x.courts.some((c) => c.id === pick?.courtId)) ??
    sections[0];
  const count = (st: SlotStatus[]) =>
    courts.reduce((n, c) => n + c.slots.filter((x) => st.includes(statusOf(x))).length, 0);

  // Real time: flash hours someone else just took and drop them from the ticket.
  const seen = useRef<{ date: string; states: Map<string, SlotStatus> } | null>(null);
  const mine = useRef(new Set<string>());
  useEffect(() => {
    if (!cal.data) return;
    const states = new Map<string, SlotStatus>();
    const changed: { court: CalendarCourt; slot: SlotRow; status: SlotStatus }[] = [];
    for (const court of cal.data)
      for (const slot of court.slots) {
        const status = statusOf(slot);
        states.set(slot.id, status);
        const before = seen.current?.date === date ? seen.current.states.get(slot.id) : undefined;
        if (before === 'free' && status !== 'free' && !mine.current.has(slot.id))
          changed.push({ court, slot, status });
      }
    seen.current = { date, states };
    if (!changed.length) return;
    const ids = changed.map((c) => c.slot.id);
    setFlash((f) => [...f, ...ids]);
    const t = setTimeout(() => setFlash((f) => f.filter((id) => !ids.includes(id))), 5000);
    const first = changed[0]!;
    ctx.toast(
      `${first.court.name} · ${slotLabel(first.slot.hour)} ${first.status === 'hold' ? 'is being booked' : 'was just booked'}${first.slot.booking ? ` (${CHANNEL[first.slot.booking.channel]})` : ''}`,
    );
    setPick((p) => {
      if (!p || !p.slots.some((id) => ids.includes(id))) return p;
      const left = p.slots.filter((id) => !ids.includes(id));
      return left.length ? { ...p, slots: left } : null;
    });
    return () => clearTimeout(t);
  }, [cal.data, date, ctx]);

  const court = courts.find((c) => c.id === pick?.courtId);
  const chosen = (court?.slots.filter((x) => pick!.slots.includes(x.id)) ?? []).sort(
    (a, b) => a.hour - b.hour,
  );
  const total = chosen.reduce((sum, x) => sum + x.price, 0);
  const paidNow =
    pay === 'FULL'
      ? total
      : pay === 'LATER'
        ? 0
        : Math.min(total, Math.round(Number(part || 0) * 100));
  const digits = phone.replace(/\D/g, '');
  const ready =
    chosen.length > 0 &&
    name.trim().length >= 2 &&
    digits.length >= 10 &&
    (pay !== 'PART' || (paidNow > 0 && paidNow < total));
  const lookup = useQuery({
    queryKey: ['owner', 'lookup', ctx.venue.id, digits],
    queryFn: () => ownerApi.customers(ctx.venue.id, digits),
    enabled: digits.length >= 6,
    staleTime: 60000,
  });
  const regulars = (lookup.data ?? [])
    .filter((r) => !(r.phone.endsWith(digits) && r.name === name.trim()))
    .slice(0, 3);

  function toggle(c: CalendarCourt, slot: SlotRow) {
    setPick((p) => {
      if (!p || p.courtId !== c.id) {
        if (p?.slots.length) ctx.toast(`One court per booking: switched to ${c.name}.`);
        return { courtId: c.id, slots: [slot.id] };
      }
      const slots = p.slots.includes(slot.id)
        ? p.slots.filter((x) => x !== slot.id)
        : [...p.slots, slot.id];
      return slots.length ? { ...p, slots } : null;
    });
  }
  async function confirm() {
    setBusy(true);
    setError('');
    chosen.forEach((x) => mine.current.add(x.id));
    try {
      const b = await ownerApi.counterBooking(
        ctx.venue.id,
        {
          slotIds: chosen.map((x) => x.id),
          customerName: name.trim(),
          customerPhone: digits,
          channel,
          paidNow,
          method,
        },
        key,
      );
      setDone(b);
      void client.invalidateQueries({ queryKey: ['owner'] });
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Could not confirm.');
    }
    setBusy(false);
  }
  if (done)
    return (
      <BookedCelebration
        booking={done}
        onShare={() => shareReceipt(done)}
        onView={() => ctx.openBooking(done.id)}
        onNew={() => {
          setDone(null);
          setPick(null);
          setName('');
          setPhone('');
          setPart('');
          setPay('FULL');
          setKey(Crypto.randomUUID());
        }}
      />
    );
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(today(), i));
  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <View style={s.posHero}>
        <Text weight="bold" style={s.posKicker}>
          ● WALK-IN POS · LIVE
        </Text>
        <Text
          weight="bold"
          style={{ color: '#fff', fontSize: 28, lineHeight: 34, letterSpacing: -0.8 }}
        >
          Book a court
        </Text>
        <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13 }}>
          Tap open hours. App bookings show up here the moment they happen.
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
          {(
            [
              ['Open', count(['free']), k.lime],
              ['Booked', count(['booked', 'play', 'in', 'done']), '#7DD3FC'],
              ['On hold', count(['hold']), '#FBBF24'],
              ['Blocked', count(['blocked']), '#fff'],
            ] as const
          ).map(([label, n, color]) => (
            <View key={label} style={s.posStat}>
              <Text weight="bold" style={{ color, fontSize: 22, lineHeight: 26 }}>
                {cal.data ? n : '–'}
              </Text>
              <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 11 }}>{label}</Text>
            </View>
          ))}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, marginTop: 12 }}
        >
          {days.map((d) => {
            const on = d === date;
            return (
              <Pressable
                key={d}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={d === today() ? 'Today' : dayShort(d)}
                onPress={() => {
                  setDate(d);
                  setPick(null);
                }}
                style={[s.dayPill, on && { backgroundColor: k.lime, borderColor: k.lime }]}
              >
                <Text style={{ fontSize: 11, color: on ? k.limeInk : 'rgba(255,255,255,0.65)' }}>
                  {d === today() ? 'TODAY' : dayShort(d).slice(0, 3).toUpperCase()}
                </Text>
                <Text weight="bold" style={{ fontSize: 18, color: on ? k.limeInk : '#fff' }}>
                  {Number(d.slice(8))}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <View style={s.legend}>
        {(['free', 'booked', 'hold', 'play', 'blocked'] as const).map((st) => (
          <View key={st} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <View
              style={{
                width: 14,
                height: 10,
                borderRadius: 3,
                backgroundColor: CELL[st].bg,
                borderWidth: 1,
                borderColor: CELL[st].border,
              }}
            />
            <Text style={{ fontSize: 11, color: k.ink2 }}>{STATUS_LABEL[st]}</Text>
          </View>
        ))}
        <Text style={{ fontSize: 11, color: '#B45309' }}>● Peak</Text>
        <Text style={{ fontSize: 11, color: '#0369A1' }}>● Saver</Text>
      </View>
      {!cal.data ? (
        <ActivityIndicator color={k.green} style={{ margin: 30 }} />
      ) : !sections.length ? (
        <Box>
          <Empty
            title="No courts open on this day"
            body="Add courts under More → Courts & Pricing."
          />
        </Box>
      ) : (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 12 }}
            accessibilityRole="tablist"
          >
            {sections.map((sec) => {
              const on = sec.sport === active?.sport;
              const news = sec.courts.some((c) => c.slots.some((x) => flash.includes(x.id)));
              return (
                <Pressable
                  key={sec.sport}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={sec.sport}
                  onPress={() => setSportTab(sec.sport)}
                  style={[
                    s.sportTab,
                    on && { borderColor: sec.accent, backgroundColor: `${sec.accent}18` },
                  ]}
                >
                  <View style={[s.sportBadge, { backgroundColor: sec.accent }]}>
                    <Text weight="bold" style={{ color: '#fff' }}>
                      {sec.sport.slice(0, 1)}
                    </Text>
                  </View>
                  <View>
                    <Text weight="bold">{sec.sport}</Text>
                    <Text style={{ fontSize: 11, color: k.muted }}>
                      {sec.courts.reduce(
                        (n, c) => n + c.slots.filter((x) => x.state === 'AVAILABLE').length,
                        0,
                      )}{' '}
                      open
                    </Text>
                  </View>
                  {news && !on && (
                    <View style={s.newBadge}>
                      <Text weight="bold" style={{ color: '#fff', fontSize: 8 }}>
                        NEW
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
          {(active ? [active] : []).map((sec) => (
            <View key={sec.sport} style={[s.sportBox, { borderTopColor: sec.accent }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={[s.sportBadge, { backgroundColor: sec.accent }]}>
                  <Text weight="bold" style={{ color: '#fff' }}>
                    {sec.sport.slice(0, 1)}
                  </Text>
                </View>
                <Text weight="bold" style={{ fontSize: 18, lineHeight: 24, flex: 1 }}>
                  {sec.sport}
                </Text>
                <Pill
                  value=""
                  label={`${sec.courts.reduce((n, c) => n + c.slots.filter((x) => x.state === 'AVAILABLE').length, 0)} open`}
                />
              </View>
              {sec.courts.map((c) => (
                <View key={c.id} style={{ gap: 6 }}>
                  <Text weight="bold" style={{ fontSize: 14 }}>
                    {c.name}
                    <Text style={{ fontSize: 12, color: k.muted }}>
                      {'  '}
                      {c.format} · {money(c.basePrice)}/h
                    </Text>
                  </Text>
                  <View style={s.hourGrid}>
                    {c.slots.map((slot) => {
                      const status = statusOf(slot);
                      const picked = pick?.courtId === c.id && pick.slots.includes(slot.id);
                      const tier =
                        slot.price > c.basePrice ? 'peak' : slot.price < c.basePrice ? 'saver' : '';
                      const isNew = flash.includes(slot.id);
                      const look =
                        status === 'free' && tier === 'peak'
                          ? { bg: '#FFF8EB', border: '#F59E0B', ink: '#B45309' }
                          : status === 'free' && tier === 'saver'
                            ? { bg: '#EFFAFF', border: '#38BDF8', ink: '#0369A1' }
                            : CELL[status];
                      const b = slot.booking;
                      return (
                        <Pressable
                          key={slot.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${c.name}, ${slotLabel(slot.hour)}: ${status === 'free' ? `open, ${money(slot.price)}` : `${STATUS_LABEL[status]}${b ? ` by ${b.customerName}` : ''}`}`}
                          accessibilityState={{
                            selected: picked,
                            disabled: status === 'blocked' || status === 'past',
                          }}
                          disabled={status === 'blocked' || status === 'past'}
                          onPress={() =>
                            status === 'free' ? toggle(c, slot) : b && ctx.openBooking(b.id)
                          }
                          style={[
                            s.cell,
                            {
                              backgroundColor: look.bg,
                              borderColor: look.border,
                              borderStyle: status === 'free' ? 'dashed' : 'solid',
                            },
                            picked && {
                              backgroundColor: k.lime,
                              borderColor: k.green,
                              borderWidth: 2,
                              borderStyle: 'solid',
                              transform: [{ scale: 1.04 }],
                            },
                            isNew && { borderColor: '#EF4444', borderWidth: 2 },
                          ]}
                        >
                          <Text style={{ fontSize: 10, color: picked ? k.limeInk : k.muted }}>
                            {slotLabel(slot.hour)}
                          </Text>
                          {status === 'free' ? (
                            <Text
                              weight="bold"
                              style={{ fontSize: 14, color: picked ? k.limeInk : look.ink }}
                            >
                              {rupees(slot.price)}
                            </Text>
                          ) : b ? (
                            <Text weight="bold" style={{ fontSize: 13, color: look.ink }}>
                              {initialsOf(b.customerName)}
                            </Text>
                          ) : null}
                          <Text
                            weight="bold"
                            style={{
                              fontSize: 9,
                              letterSpacing: 0.4,
                              color: picked ? k.limeInk : look.ink,
                            }}
                          >
                            {(picked
                              ? 'Picked'
                              : status === 'free'
                                ? tier === 'peak'
                                  ? 'Peak'
                                  : tier === 'saver'
                                    ? 'Saver'
                                    : 'Open'
                                : status === 'booked' && b
                                  ? CHANNEL[b.channel]!
                                  : STATUS_LABEL[status]
                            ).toUpperCase()}
                          </Text>
                          {isNew && (
                            <View style={s.newBadge}>
                              <Text weight="bold" style={{ color: '#fff', fontSize: 8 }}>
                                NEW
                              </Text>
                            </View>
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ))}
        </>
      )}
      <View style={s.ticketCard}>
        <Text style={{ color: '#8D9A96', fontSize: 11, letterSpacing: 1.4 }}>BOOKING TICKET</Text>
        <Text
          weight="bold"
          style={{ color: court ? '#fff' : 'rgba(255,255,255,0.55)', fontSize: 20 }}
        >
          {court ? court.name : 'Tap open hours to start'}
        </Text>
        {court && (
          <Text style={{ color: '#8D9A96', fontSize: 12 }}>
            {court.sport} · {dayShort(date)}
          </Text>
        )}
        {chosen.map((x) => (
          <View key={x.id} style={s.ticketLine}>
            <Text style={{ color: '#fff', flex: 1 }}>{slotLabel(x.hour)}</Text>
            <Text style={{ color: '#fff' }}>{money(x.price)}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${slotLabel(x.hour)}`}
              hitSlop={8}
              onPress={() => toggle(court!, x)}
            >
              <Icon name="close" size={18} color="#fff" />
            </Pressable>
          </View>
        ))}
        <View style={s.ticketTotal}>
          <Text style={{ color: 'rgba(255,255,255,0.7)' }}>
            {chosen.length} hour{chosen.length === 1 ? '' : 's'}
          </Text>
          <Text weight="bold" style={{ color: k.lime, fontSize: 24, lineHeight: 30 }}>
            {money(total)}
          </Text>
        </View>
      </View>
      <Box title="Customer and payment" style={{ marginTop: 14 }}>
        <View style={{ gap: 12 }}>
          <Segment
            value={channel}
            onChange={setChannel}
            items={[
              { value: 'WALK_IN', label: 'Walk-in' },
              { value: 'PHONE', label: 'Phone call' },
            ]}
          />
          <Field
            label="Mobile number"
            keyboardType="phone-pad"
            placeholder="98XXXXXXXX"
            maxLength={10}
            value={phone}
            onChangeText={(t) => setPhone(t.replace(/\D/g, ''))}
            hint="They get the booking pass in the Kheldim app with this number."
          />
          {regulars.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityLabel={`Use returning player ${r.name}`}
              onPress={() => {
                setName(r.name);
                setPhone(r.phone.replace(/^\+977/, ''));
              }}
              style={s.regular}
            >
              <View style={s.regularAvatar}>
                <Text weight="bold" style={{ color: k.green, fontSize: 12 }}>
                  {initialsOf(r.name)}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text weight="bold">{r.name}</Text>
                <Text style={{ fontSize: 12, color: k.muted }}>
                  Returning · {r.bookings} booking{r.bookings === 1 ? '' : 's'}
                </Text>
              </View>
              <Text weight="bold" style={{ color: k.ok }}>
                Use
              </Text>
            </Pressable>
          ))}
          <Field label="Customer name" value={name} onChangeText={setName} />
          <Text weight="bold" style={{ fontSize: 13 }}>
            Payment now
          </Text>
          <Segment
            value={pay}
            onChange={setPay}
            items={[
              { value: 'FULL', label: 'Full' },
              { value: 'PART', label: 'Part' },
              { value: 'LATER', label: 'Pay later' },
            ]}
          />
          {pay === 'PART' && (
            <Field
              label="Amount received (NPR)"
              keyboardType="number-pad"
              value={part}
              onChangeText={setPart}
            />
          )}
          {pay !== 'LATER' && (
            <Chips
              value={method}
              onChange={setMethod}
              items={(['CASH', 'ESEWA_QR', 'CARD', 'BANK'] as const).map((m) => ({
                value: m,
                label: METHOD[m]!,
              }))}
            />
          )}
          {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
          <Action
            title={`Confirm · ${money(paidNow)} received`}
            variant="lime"
            disabled={!ready}
            busy={busy}
            onPress={confirm}
          />
        </View>
      </Box>
    </ScrollView>
  );
}

function BookingsScreen({ ctx }: { ctx: OwnerCtx }) {
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [state, setState] = useState('');
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['owner', 'bookings', ctx.venue.id, scope, state, search],
    queryFn: () =>
      ownerApi.bookings(ctx.venue.id, {
        date: scope === 'today' ? today() : undefined,
        state,
        search: search.trim(),
      }),
  });
  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Text weight="bold" style={s.h1}>
        All bookings
      </Text>
      <View style={{ gap: 10, marginVertical: 12 }}>
        <Field
          label="Search"
          placeholder="Name, phone or code"
          value={search}
          onChangeText={setSearch}
        />
        <Segment
          value={scope}
          onChange={setScope}
          items={[
            { value: 'today', label: 'Today' },
            { value: 'all', label: 'All dates' },
          ]}
        />
        <Chips
          value={state}
          onChange={setState}
          items={[
            { value: '', label: 'Any' },
            { value: 'UPCOMING', label: 'Upcoming' },
            { value: 'CHECKED_IN', label: 'Checked in' },
            { value: 'COMPLETED', label: 'Completed' },
            { value: 'AWAITING_PAYMENT', label: 'Awaiting' },
            { value: 'CANCELLED', label: 'Cancelled' },
          ]}
        />
      </View>
      {!list.data ? (
        <ActivityIndicator color={k.green} />
      ) : list.data.rows.length ? (
        list.data.rows.map((b) => (
          <BookingItem
            key={b.id}
            b={b}
            showDate={scope === 'all'}
            onPress={() => ctx.openBooking(b.id)}
          />
        ))
      ) : (
        <Box>
          <Empty title="No bookings match" />
        </Box>
      )}
    </ScrollView>
  );
}

function shareReceipt(b: BookingDetail) {
  const lines = [
    `${b.venue.name}`,
    `${b.outstanding ? 'Invoice' : 'Receipt'} ${b.code}`,
    `${b.customerName} · ${b.customerPhone}`,
    `${b.courtName} · ${dateOf(b.startsAt)} · ${timeRange(b.startsAt, b.endsAt)}`,
    `Total: ${money(b.total)}`,
    ...b.payments.map((p) => `Paid (${METHOD[p.method] ?? p.method}): ${money(p.amount)}`),
    `Balance due: ${money(b.outstanding)}`,
    'Booked with Kheldim · kheldim.com.np',
  ];
  void Share.share({ message: lines.join('\n') });
}

function BookingSheet({
  id,
  onClose,
  ctx,
}: {
  id: string | null;
  onClose: () => void;
  ctx: OwnerCtx;
}) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ['owner', 'booking', id],
    queryFn: () => ownerApi.booking(id!),
    enabled: !!id,
  });
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('CASH');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const b = q.data;
  useEffect(() => {
    if (b) setAmount(String(b.outstanding / 100));
  }, [b]);
  async function act(work: () => Promise<unknown>, done: string) {
    setBusy(true);
    setError('');
    try {
      await work();
      ctx.toast(done);
      await client.invalidateQueries({ queryKey: ['owner'] });
    } catch (e) {
      setError(message(e));
    }
    setBusy(false);
  }
  return (
    <Sheet visible={!!id} title={b ? b.customerName : 'Booking'} onClose={onClose}>
      {!b ? (
        <ActivityIndicator color={k.green} />
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pill value={b.state} />
            <Pill value={b.paymentState} />
          </View>
          <Text style={{ color: k.ink2 }}>
            {b.courtName} · {dateOf(b.startsAt)} · {timeRange(b.startsAt, b.endsAt)}
            {'\n'}
            {CHANNEL[b.channel]} · {b.customerPhone} · {b.code}
          </Text>
          <View style={{ backgroundColor: k.surface2, borderRadius: 12, padding: 12, gap: 4 }}>
            <Row label="Total" value={money(b.total)} bold />
            {b.discount > 0 && <Row label="Discount" value={`−${money(b.discount)}`} />}
            {b.payments.map((p, i) => (
              <Row
                key={i}
                label={`Paid · ${METHOD[p.method] ?? p.method}${p.kind === 'ONLINE' ? ' (app)' : ''}`}
                value={money(p.amount)}
              />
            ))}
            <Row label="Balance due" value={money(b.outstanding)} bold />
          </View>
          {b.outstanding > 0 && (
            <View style={{ gap: 10 }}>
              <Field
                label="Collect now (NPR)"
                keyboardType="number-pad"
                value={amount}
                onChangeText={setAmount}
              />
              <Chips
                value={method}
                onChange={setMethod}
                items={(['CASH', 'ESEWA_QR', 'CARD', 'BANK'] as const).map((m) => ({
                  value: m,
                  label: METHOD[m]!,
                }))}
              />
              <Action
                title={`Record ${money(Math.round(Number(amount || 0) * 100))}`}
                busy={busy}
                disabled={!(Number(amount) > 0) || Math.round(Number(amount) * 100) > b.outstanding}
                onPress={() =>
                  act(
                    () => ownerApi.collect(b.id, Math.round(Number(amount) * 100), method),
                    'Payment recorded',
                  )
                }
              />
            </View>
          )}
          {b.canCheckIn && (
            <Action
              title="Check in"
              icon="checkmark-circle-outline"
              variant="lime"
              busy={busy}
              onPress={() => act(() => ownerApi.checkIn(b.id), 'Checked in')}
            />
          )}
          {b.state !== 'AWAITING_PAYMENT' && (
            <Action
              title="Share receipt"
              icon="share-outline"
              variant="outline"
              onPress={() => shareReceipt(b)}
            />
          )}
          {b.canCancel && (
            <View style={{ gap: 8 }}>
              <Field label="Reason to cancel" value={reason} onChangeText={setReason} />
              <Action
                title="Cancel booking"
                variant="danger"
                busy={busy}
                disabled={reason.trim().length < 3}
                onPress={() => act(() => ownerApi.cancel(b.id, reason.trim()), 'Booking cancelled')}
              />
            </View>
          )}
          {!!error && <Text style={{ color: k.danger }}>{error}</Text>}
        </>
      )}
    </Sheet>
  );
}
function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Text weight={bold ? 'bold' : 'regular'} style={{ fontSize: 14 }}>
        {label}
      </Text>
      <Text weight={bold ? 'bold' : 'regular'} style={{ fontSize: 14 }}>
        {value}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  headerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  venuePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    margin: 12,
    marginTop: 10,
    padding: 6,
    paddingRight: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pitch: {
    width: 44,
    height: 30,
    borderRadius: 8,
    backgroundColor: '#1F6F3A',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.6)',
  },
  page: { padding: 16, paddingBottom: 40 },
  h1: { fontSize: 26, lineHeight: 32, letterSpacing: -0.6 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: {
    width: '48.4%',
    gap: 8,
    backgroundColor: k.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: k.border,
    padding: 12,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: k.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: k.border,
    padding: 12,
    marginBottom: 8,
  },
  bookSlot: {
    backgroundColor: k.green,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  calRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CFD8D4',
    backgroundColor: k.surface,
  },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  posHero: { backgroundColor: '#0F1D17', borderRadius: 20, padding: 18, marginBottom: 12 },
  posKicker: { color: k.lime, fontSize: 11, letterSpacing: 1.6, marginBottom: 4 },
  posStat: {
    flex: 1,
    padding: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  dayPill: {
    width: 58,
    paddingVertical: 8,
    borderRadius: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 },
  sportBox: {
    backgroundColor: k.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: k.border,
    borderTopWidth: 4,
    padding: 14,
    gap: 12,
    marginBottom: 12,
  },
  sportBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cell: {
    width: '31.5%',
    minHeight: 78,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 6,
  },
  hourGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sportTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: k.border,
    backgroundColor: k.surface,
  },
  newBadge: {
    position: 'absolute',
    top: -6,
    right: -4,
    backgroundColor: '#EF4444',
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  ticketCard: { backgroundColor: k.rail, borderRadius: 18, padding: 16, gap: 6 },
  ticketLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  ticketTotal: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    borderTopWidth: 2,
    borderStyle: 'dashed',
    borderTopColor: 'rgba(255,255,255,0.2)',
    paddingTop: 10,
    marginTop: 6,
  },
  regular: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: k.border,
    backgroundColor: k.tileGreen,
  },
  regularAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slot: {
    width: '31.5%',
    minHeight: 54,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CFD8D4',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 96,
    backgroundColor: k.ink,
    borderRadius: 12,
    padding: 12,
  },
  tabBar: { flexDirection: 'row', backgroundColor: k.rail, paddingTop: 8, paddingHorizontal: 4 },
  tabItem: { flex: 1, alignItems: 'center', gap: 3, paddingBottom: 6 },
  tabIcon: {
    width: 44,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
