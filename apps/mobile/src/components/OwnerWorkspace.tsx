import React, { useMemo, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { router } from 'expo-router';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { dateAfter, dateLabel, money, nepalDate, timeLabel, type Booking } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import { gateway, DEMO } from '../lib/gateway';
import { useApp } from '../lib/state';
import { venueSource } from '../lib/images';
import {
  Badge,
  Brand,
  BrandMark,
  Button,
  Card,
  ErrorText,
  Icon,
  IconButton,
  Input,
  Row,
  State,
  Text,
  s,
} from './ui';
import { ChoiceSheet } from './ChoiceSheet';
import { WalkInDrawer } from './WalkInDrawer';
type Section =
  'overview' | 'calendar' | 'bookings' | 'courts' | 'customers' | 'billing' | 'checkin';
const menu: { id: Section; title: string; icon: string }[] = [
  { id: 'overview', title: 'Overview', icon: 'grid-outline' },
  { id: 'calendar', title: 'Booking Calendar', icon: 'calendar-outline' },
  { id: 'bookings', title: 'All Bookings', icon: 'list-outline' },
  { id: 'checkin', title: 'Check-in / POS', icon: 'scan-outline' },
  { id: 'billing', title: 'Billing & Payments', icon: 'wallet-outline' },
  { id: 'courts', title: 'Courts & Pricing', icon: 'layers-outline' },
  { id: 'customers', title: 'Customers', icon: 'people-outline' },
];
const valid = (b: Booking) => ['CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(b.status);
const hourFormatter = new Intl.DateTimeFormat('en', {
  timeZone: 'Asia/Kathmandu',
  hour: '2-digit',
  hour12: false,
});
const hourAt = (iso: string) => Number(hourFormatter.format(new Date(iso)));
function BookingTable({ rows }: { rows: Booking[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={{ minWidth: 720, flex: 1 }}>
        <Row style={{ padding: 10, backgroundColor: c.bg, gap: 10 }}>
          {['Customer', 'Court', 'Time', 'Source', 'Payment', 'Status'].map((title, i) => (
            <Text
              key={title}
              weight="medium"
              style={{ width: i === 0 ? 150 : i === 2 ? 130 : 95, fontSize: 10, color: c.muted }}
            >
              {title}
            </Text>
          ))}
        </Row>
        {rows.length ? (
          rows.map((b) => (
            <Row
              key={b.id}
              style={{ padding: 10, borderBottomWidth: 1, borderBottomColor: '#EFF2F5', gap: 10 }}
            >
              <Text weight="medium" numberOfLines={1} style={{ width: 150, fontSize: 11 }}>
                {b.customerName ?? 'Player booking'}
              </Text>
              <Text style={{ width: 95, fontSize: 11 }}>{b.courtName}</Text>
              <Text style={{ width: 130, fontSize: 11 }}>
                {timeLabel(b.startsAt)} – {timeLabel(b.endsAt)}
              </Text>
              <Text style={{ width: 95, fontSize: 11 }}>
                {b.source === 'WALK_IN' ? 'Walk-in' : 'App'}
              </Text>
              <View style={{ width: 95 }}>
                <Badge tone={b.remaining === 0 ? 'green' : 'blue'}>
                  {b.remaining === 0 ? 'Paid' : 'Advance paid'}
                </Badge>
              </View>
              <View style={{ width: 95 }}>
                <Badge tone={valid(b) ? 'green' : 'blue'}>
                  {b.status === 'CHECKED_IN'
                    ? 'Checked in'
                    : b.status.replace(/_/g, ' ').toLowerCase()}
                </Badge>
              </View>
            </Row>
          ))
        ) : (
          <View style={{ padding: 28, alignItems: 'center', gap: 8 }}>
            <Icon name="calendar-outline" color={c.muted} size={30} />
            <Text style={s.muted}>Bookings for this date will appear here.</Text>
          </View>
        )}
      </View>
    </ScrollView>
  );
}
function WeeklyChart({ bookings }: { bookings: Booking[] }) {
  const days = Array.from({ length: 7 }, (_, i) => dateAfter(i - 6));
  const counts = days.map(
    (day) => bookings.filter((b) => nepalDate(new Date(b.startsAt)) === day && valid(b)).length,
  );
  const max = Math.max(4, ...counts);
  const points = counts.map((count, i) => [32 + i * 64, 104 - (count / max) * 72]);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  return (
    <Svg width="100%" height={150} viewBox="0 0 450 150">
      {[0, 1, 2, 3].map((i) => (
        <Line
          key={i}
          x1={24}
          x2={430}
          y1={32 + i * 24}
          y2={32 + i * 24}
          stroke="#EAF0E7"
          strokeDasharray="3 5"
        />
      ))}
      <Path d={`${path} L416,108 L32,108 Z`} fill="#EAF8DE" />
      <Path d={path} stroke="#44A45C" strokeWidth={2} fill="none" />
      {points.map((p, i) => (
        <React.Fragment key={i}>
          <Circle cx={p[0]} cy={p[1]} r={3} fill={c.green} />
          <SvgText x={p[0]} y={(p[1] ?? 0) - 9} fontSize={9} textAnchor="middle" fill={c.greenDark}>
            {counts[i]}
          </SvgText>
          <SvgText x={p[0]} y={132} fontSize={9} textAnchor="middle" fill={c.muted}>
            {new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'Asia/Kathmandu' }).format(
              new Date(`${days[i]}T12:00:00+05:45`),
            )}
          </SvgText>
        </React.Fragment>
      ))}
    </Svg>
  );
}
export function OwnerWorkspace() {
  const user = useApp((s) => s.user);
  const { width } = useWindowDimensions();
  const wide = width >= 1000;
  const client = useQueryClient();
  const [section, setSection] = useState<Section>('overview');
  const [date, setDate] = useState(dateAfter(0));
  const [venueId, setVenueId] = useState('');
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState<'venue' | 'date' | null>(null);
  const [drawer, setDrawer] = useState<{ court?: string; hour?: number } | null>(null);
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const venues = useQuery({
    queryKey: ['owner-venues', user?.id],
    queryFn: gateway.ownerVenues,
    enabled: user?.role === 'VENUE_OWNER',
  });
  const query = useQuery({
    queryKey: ['owner-bookings', user?.id],
    queryFn: gateway.ownerBookings,
    enabled: user?.role === 'VENUE_OWNER',
    refetchInterval: 15000,
  });
  const venue = venues.data?.find((v) => v.id === venueId) ?? venues.data?.[0];
  const all = useMemo(
    () =>
      query.data?.filter(
        (b) =>
          (!venue || b.venueId === venue.id) &&
          `${b.customerName ?? ''} ${b.code} ${b.customerPhone ?? ''}`
            .toLowerCase()
            .includes(search.toLowerCase()),
      ) ?? [],
    [query.data, venue, search],
  );
  const daily = all.filter((b) => nepalDate(new Date(b.startsAt)) === date);
  const active = daily.filter(valid);
  const courts = venue?.courts ?? [];
  const availability = useQueries({
    queries: courts.map((court) => ({
      queryKey: ['slots', venue!.id, court.id, date],
      queryFn: () => gateway.slots(venue!.id, court.id, date),
      refetchInterval: 15000,
    })),
  });
  const availabilityReady = availability.length > 0 && availability.every((q) => q.isSuccess);
  const availableHours = availability.reduce(
    (sum, q) => sum + (q.data?.filter((s) => s.available).length ?? 0),
    0,
  );
  const calendarWidth = Math.max(
    640,
    courts.length * 185 + 64,
    wide ? Math.min(width, 1440) - 260 : width - 56,
  );
  const calendarCellWidth = (calendarWidth - 64) / Math.max(courts.length, 1) - 12;
  const appBookings = active.filter((b) => b.source !== 'WALK_IN').length;
  const walkIns = active.length - appBookings;
  const checkIn = useMutation({
    mutationFn: ({ value, qr }: { value: string; qr: boolean }) =>
      qr ? gateway.checkInToken(value) : gateway.checkIn(value),
    onSuccess: () => {
      setCode('');
      setNotice('Customer checked in successfully.');
      void client.invalidateQueries({ queryKey: ['owner-bookings'] });
    },
  });
  const stats = [
    {
      title: "Today's Bookings",
      value: String(daily.length),
      icon: 'calendar-outline',
      tint: c.successPale,
    },
    {
      title: 'Completed',
      value: String(daily.filter((b) => b.status === 'COMPLETED').length),
      icon: 'checkmark-circle-outline',
      tint: c.successPale,
    },
    {
      title: 'Remaining Today',
      value: String(active.filter((b) => new Date(b.startsAt) > new Date()).length),
      icon: 'time-outline',
      tint: '#FFF6DC',
    },
    {
      title: 'Available Court-hours',
      value: availabilityReady ? String(availableHours) : '—',
      icon: 'grid-outline',
      tint: c.bluePale,
    },
    {
      title: 'Collected Today',
      value: money(active.reduce((sum, b) => sum + b.advance, 0)),
      icon: 'cash-outline',
      tint: c.successPale,
    },
    {
      title: 'Outstanding',
      value: money(active.reduce((sum, b) => sum + b.remaining, 0)),
      icon: 'receipt-outline',
      tint: '#FFF0F1',
    },
    {
      title: 'Occupancy',
      value: `${courts.length ? Math.round((active.length / (courts.length * 16)) * 100) : 0}%`,
      icon: 'bar-chart-outline',
      tint: '#F2EAFF',
    },
    {
      title: 'Live Courts',
      value: `${daily.filter((b) => b.status === 'CHECKED_IN' && new Date(b.startsAt) <= new Date() && new Date(b.endsAt) >= new Date()).length} / ${courts.length}`,
      icon: 'football-outline',
      tint: c.successPale,
    },
  ];
  const openWalkIn = (court?: string, hour?: number) => {
    setNotice('');
    setDrawer({ court, hour });
  };
  const scan = async () => {
    if (permission?.granted || (await requestPermission()).granted) setScanning(true);
  };
  if (!user || user.role !== 'VENUE_OWNER')
    return (
      <SafeAreaView
        style={{ flex: 1, padding: 24, backgroundColor: c.bg, justifyContent: 'center' }}
      >
        <Card>
          <Brand />
          <Text weight="bold" style={{ fontSize: 23 }}>
            Owner workspace
          </Text>
          <Text style={s.muted}>
            Sign in with an approved venue owner account to manage your arena.
          </Text>
          <Button title="Sign in" variant="green" onPress={() => router.push('/login')} />
          <Button
            title="Back to player app"
            variant="outline"
            onPress={() => router.replace('/')}
          />
        </Card>
      </SafeAreaView>
    );
  const customers = [...new Map(all.map((b) => [b.customerPhone ?? b.code, b])).values()];
  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={{ flex: 1, flexDirection: 'row', backgroundColor: '#F5F7FA' }}
    >
      {wide && (
        <View style={{ width: 192, backgroundColor: '#142024', padding: 12, gap: 24 }}>
          <Row style={{ paddingTop: 12, paddingHorizontal: 4 }}>
            <BrandMark size={27} />
            <Text weight="bold" style={{ color: c.white, fontSize: 18 }}>
              Kheldim
            </Text>
          </Row>
          <Text style={{ color: '#A1B0AD', fontSize: 9, letterSpacing: 1.2, paddingLeft: 7 }}>
            OWNER WORKSPACE
          </Text>
          <View style={{ gap: 6 }}>
            {menu.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={item.title}
                accessibilityState={{ selected: section === item.id }}
                onPress={() => setSection(item.id)}
                style={{
                  minHeight: 42,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 9,
                  paddingHorizontal: 10,
                  borderRadius: 5,
                  backgroundColor: section === item.id ? c.lime : 'transparent',
                }}
              >
                <Icon name={item.icon} size={16} color={section === item.id ? c.ink : '#C2CFCE'} />
                <Text
                  weight={section === item.id ? 'bold' : 'regular'}
                  style={{ fontSize: 11, color: section === item.id ? c.ink : '#C2CFCE' }}
                >
                  {item.title}
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Owner profile"
            onPress={() => router.push('/profile')}
            style={{ borderTopWidth: 1, borderTopColor: '#35413F', paddingVertical: 14 }}
          >
            <Row style={{ gap: 8 }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 16,
                  backgroundColor: '#DCECCB',
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text weight="bold">{user.name[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: c.white }}>{user.name}</Text>
                <Text style={{ fontSize: 9, color: '#8EAAA0' }}>Turf owner</Text>
              </View>
              <Icon name="chevron-forward" color="#8EAAA0" size={13} />
            </Row>
          </Pressable>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row
          style={{
            minHeight: 58,
            paddingHorizontal: wide ? 24 : 12,
            gap: 12,
            backgroundColor: c.white,
            borderBottomWidth: 1,
            borderBottomColor: c.border,
          }}
        >
          {!wide && (
            <IconButton
              icon="chevron-back"
              label="Back to profile"
              onPress={() => router.replace('/profile')}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Choose owner venue"
            onPress={() => setChoice('venue')}
            style={{ flex: 1 }}
          >
            <Row style={{ gap: 8 }}>
              {venue && (
                <Image
                  loading="eager"
                  source={venueSource(venue.id, venue.image)}
                  style={{ width: 30, height: 27, borderRadius: 5 }}
                />
              )}
              <Text weight="medium" style={{ fontSize: 12 }} numberOfLines={1}>
                {venue?.name ?? 'Your venue'}
              </Text>
              <Icon name="chevron-down" size={12} />
            </Row>
          </Pressable>
          {wide && (
            <Input
              containerStyle={{ width: 220 }}
              style={{ minHeight: 32, fontSize: 10 }}
              placeholder="Search bookings, customers…"
              value={search}
              onChangeText={setSearch}
              accessibilityLabel="Search owner bookings"
            />
          )}
          <IconButton
            icon="notifications-outline"
            label="Owner notifications"
            onPress={() => router.push('/account/notifications')}
          />
          <IconButton
            icon="person-outline"
            label="Owner account"
            onPress={() => router.push('/profile')}
          />
        </Row>
        {!wide && (
          <ScrollView
            horizontal
            style={{ flexGrow: 0, backgroundColor: c.white }}
            contentContainerStyle={{ gap: 6, padding: 10 }}
            showsHorizontalScrollIndicator={false}
          >
            {menu.map((item) => (
              <Button
                key={item.id}
                title={item.title}
                variant={item.id === section ? 'primary' : 'outline'}
                style={{ minHeight: 38, paddingVertical: 5 }}
                onPress={() => setSection(item.id)}
              />
            ))}
          </ScrollView>
        )}
        {DEMO && (
          <View style={{ backgroundColor: '#EEF6E1', padding: 3, alignItems: 'center' }}>
            <Text style={{ fontSize: 9, lineHeight: 14, color: c.greenDark }}>
              DEMO WORKSPACE · Sample data · No real payments
            </Text>
          </View>
        )}
        <ScrollView contentContainerStyle={{ padding: wide ? 22 : 14, gap: 16 }}>
          <Row
            style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap' }}
          >
            <View style={{ gap: 3 }}>
              <Text weight="bold" style={{ fontSize: wide ? 25 : 22, lineHeight: 32 }}>
                {section === 'overview'
                  ? 'Arena overview'
                  : menu.find((m) => m.id === section)?.title}
              </Text>
              <Text style={{ color: c.muted, fontSize: 11 }}>
                {dateLabel(date)} ·{' '}
                {section === 'overview'
                  ? "Here's your day at a glance."
                  : 'Manage your court bookings and availability.'}
              </Text>
            </View>
            <Row style={{ gap: 8 }}>
              <Button
                title={dateLabel(date)}
                icon="calendar-outline"
                variant="outline"
                onPress={() => setChoice('date')}
                style={{ minHeight: 38, paddingVertical: 6 }}
              />
              <Button
                title="New Booking"
                icon="add"
                variant="green"
                disabled={!venue}
                onPress={() => openWalkIn()}
                style={{ minHeight: 38, paddingVertical: 6 }}
              />
            </Row>
          </Row>
          {!!notice && <Badge>{notice}</Badge>}
          {query.error || venues.error ? (
            <State
              error={query.error ?? venues.error}
              onRetry={() => {
                void query.refetch();
                void venues.refetch();
              }}
            />
          ) : null}
          {section === 'overview' && (
            <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {stats.map((stat) => (
                  <Card
                    key={stat.title}
                    style={{ width: wide ? '23.8%' : '48%', flexGrow: 1, padding: 12 }}
                  >
                    <Row style={{ gap: 10 }}>
                      <View style={{ backgroundColor: stat.tint, padding: 8, borderRadius: 8 }}>
                        <Icon name={stat.icon} size={19} color={c.green} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 10, color: c.muted }}>{stat.title}</Text>
                        <Text weight="bold" style={{ fontSize: wide ? 20 : 17, lineHeight: 27 }}>
                          {stat.value}
                        </Text>
                      </View>
                    </Row>
                  </Card>
                ))}
              </View>
              <View style={{ flexDirection: wide ? 'row' : 'column', gap: 12 }}>
                <Card style={{ flex: 2, padding: 14 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text weight="bold" style={{ fontSize: 13 }}>
                      Bookings this week
                    </Text>
                    <Badge tone="lime">Bookings</Badge>
                  </Row>
                  <WeeklyChart bookings={all} />
                </Card>
                <Card style={{ flex: 1, padding: 14 }}>
                  <Text weight="bold" style={{ fontSize: 13 }}>
                    Booking sources
                  </Text>
                  <Row>
                    <Svg width={120} height={130} viewBox="0 0 120 130">
                      <Circle
                        cx={57}
                        cy={63}
                        r={38}
                        fill="none"
                        stroke="#EFF2E8"
                        strokeWidth={14}
                      />
                      <Circle
                        cx={57}
                        cy={63}
                        r={38}
                        fill="none"
                        stroke={c.lime}
                        strokeWidth={14}
                        strokeDasharray={`${active.length ? (walkIns / active.length) * 239 : 0} 239`}
                        transform="rotate(-90 57 63)"
                      />
                      <Circle
                        cx={57}
                        cy={63}
                        r={38}
                        fill="none"
                        stroke={c.green}
                        strokeWidth={14}
                        strokeDasharray={`${active.length ? (appBookings / active.length) * 239 : 0} 239`}
                        transform="rotate(-90 57 63)"
                        strokeDashoffset={active.length ? (-walkIns / active.length) * 239 : 0}
                      />
                      <SvgText
                        x={57}
                        y={62}
                        textAnchor="middle"
                        fontSize={21}
                        fontWeight="bold"
                        fill={c.ink}
                      >
                        {active.length}
                      </SvgText>
                      <SvgText x={57} y={78} textAnchor="middle" fontSize={9} fill={c.muted}>
                        bookings
                      </SvgText>
                    </Svg>
                    <View style={{ gap: 12, flex: 1 }}>
                      <Text style={{ fontSize: 11 }}>
                        ● App <Text weight="bold">{appBookings}</Text>
                      </Text>
                      <Text style={{ fontSize: 11, color: '#739300' }}>
                        ● Walk-ins <Text weight="bold">{walkIns}</Text>
                      </Text>
                    </View>
                  </Row>
                </Card>
              </View>
              <Card style={{ padding: 13 }}>
                <Text weight="bold" style={{ fontSize: 13 }}>
                  Live court status
                </Text>
                <Row style={{ flexWrap: 'wrap', gap: 8 }}>
                  {courts.map((court) => {
                    const current = active.find(
                      (b) =>
                        b.courtName === court.name &&
                        new Date(b.startsAt) <= new Date() &&
                        new Date(b.endsAt) > new Date(),
                    );
                    return (
                      <Pressable
                        key={court.id}
                        accessibilityRole="button"
                        accessibilityLabel={`Book ${court.name}`}
                        onPress={() => openWalkIn(court.id)}
                        style={{
                          flexGrow: 1,
                          flexBasis: 180,
                          backgroundColor: c.bg,
                          padding: 9,
                          borderRadius: 7,
                        }}
                      >
                        <Row style={{ gap: 8 }}>
                          <Image
                            loading="eager"
                            source={venueSource(venue!.id, venue!.image)}
                            style={{ width: 42, height: 30, borderRadius: 5 }}
                          />
                          <View style={{ flex: 1 }}>
                            <Text weight="medium" style={{ fontSize: 11 }}>
                              {court.name}
                            </Text>
                            <Text style={{ fontSize: 9, color: c.muted }}>{court.format}</Text>
                          </View>
                          <Badge>{current ? 'In play' : 'View slots'}</Badge>
                        </Row>
                      </Pressable>
                    );
                  })}
                </Row>
              </Card>
              <Card style={{ padding: 14 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text weight="bold" style={{ fontSize: 13 }}>
                    Today's bookings
                  </Text>
                  <Button
                    title="See all"
                    variant="ghost"
                    style={{ minHeight: 32, paddingVertical: 2 }}
                    onPress={() => setSection('bookings')}
                  />
                </Row>
                <BookingTable rows={daily} />
              </Card>
            </>
          )}
          {section === 'calendar' && (
            <Card style={{ padding: 12 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text weight="bold">Court availability · day view</Text>
                <Badge>60-minute slots</Badge>
              </Row>
              <ScrollView horizontal>
                <View style={{ minWidth: calendarWidth }}>
                  <Row style={{ paddingBottom: 10 }}>
                    <Text style={{ width: 52, fontSize: 10, color: c.muted }}>Time</Text>
                    {courts.map((court) => (
                      <View key={court.id} style={{ width: calendarCellWidth }}>
                        <Text weight="bold" style={{ fontSize: 12 }}>
                          {court.name}
                        </Text>
                        <Text style={{ fontSize: 9, color: c.muted }}>{court.format}</Text>
                      </View>
                    ))}
                  </Row>
                  {Array.from({ length: 16 }, (_, i) => i + 6).map((hour) => (
                    <Row key={hour} style={{ alignItems: 'stretch', minHeight: 58, gap: 12 }}>
                      <Text style={{ width: 52, fontSize: 10, color: c.muted, paddingTop: 9 }}>
                        {hour % 12 || 12} {hour < 12 ? 'AM' : 'PM'}
                      </Text>
                      {courts.map((court, courtIndex) => {
                        const courtAvailability = availability[courtIndex];
                        const availableSlot = courtAvailability?.data?.find(
                          (slot) => hourAt(slot.startsAt) === hour && slot.available,
                        );
                        const booking = daily.find(
                          (b) =>
                            b.courtName === court.name &&
                            ['PAYMENT_PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED'].includes(
                              b.status,
                            ) &&
                            hourAt(b.startsAt) === hour,
                        );
                        return (
                          <Pressable
                            key={court.id}
                            accessibilityRole="button"
                            accessibilityLabel={
                              booking
                                ? `${booking.customerName ?? 'Booking'} at ${hour}:00`
                                : availableSlot
                                  ? `New booking ${court.name} at ${hour}:00`
                                  : `${court.name} unavailable at ${hour}:00`
                            }
                            disabled={!booking && !availableSlot}
                            onPress={() =>
                              booking
                                ? setNotice(
                                    `${booking.code} · ${booking.customerName ?? 'Player'} · ${money(booking.total)}`,
                                  )
                                : openWalkIn(court.id, hour)
                            }
                            style={{
                              width: calendarCellWidth,
                              marginBottom: 4,
                              borderRadius: 6,
                              padding: 8,
                              borderWidth: 1,
                              borderStyle: booking ? 'solid' : 'dashed',
                              borderColor: booking ? '#BCE1C3' : c.border,
                              backgroundColor: booking
                                ? c.successPale
                                : availableSlot
                                  ? '#FCFDFE'
                                  : '#F0F2F5',
                              justifyContent: 'center',
                            }}
                          >
                            {booking ? (
                              <>
                                <Text weight="bold" style={{ fontSize: 10 }}>
                                  {booking.customerName ?? 'Player booking'}
                                </Text>
                                <Text style={{ fontSize: 9, color: c.green }}>
                                  {timeLabel(booking.startsAt)} ·{' '}
                                  {booking.status.toLowerCase().replace(/_/g, ' ')}
                                </Text>
                              </>
                            ) : (
                              <Text style={{ color: '#8997A4', textAlign: 'center', fontSize: 11 }}>
                                {availableSlot
                                  ? '+'
                                  : courtAvailability?.isPending
                                    ? 'Loading…'
                                    : courtAvailability?.isError
                                      ? 'Could not load'
                                      : 'Unavailable'}
                              </Text>
                            )}
                          </Pressable>
                        );
                      })}
                    </Row>
                  ))}
                </View>
              </ScrollView>
            </Card>
          )}
          {(section === 'bookings' || section === 'billing') && (
            <Card>
              <Text weight="bold">
                {section === 'billing' ? 'Payments and balances' : 'All venue bookings'}
              </Text>
              <Input
                placeholder="Search customer or booking code"
                value={search}
                onChangeText={setSearch}
              />
              <BookingTable rows={section === 'billing' ? all.filter(valid) : all} />
              {section === 'billing' && (
                <Text style={s.muted}>
                  8% commission is deducted from court revenue. Cash records indicate money
                  collected by venue staff; online settlements and refunds are reviewed separately.
                </Text>
              )}
            </Card>
          )}
          {section === 'customers' && (
            <Card>
              <Text weight="bold">Customers</Text>
              {customers.length ? (
                customers.map((b) => (
                  <Row
                    key={b.customerPhone ?? b.id}
                    style={{
                      paddingVertical: 10,
                      borderBottomWidth: 1,
                      borderBottomColor: c.border,
                    }}
                  >
                    <Icon name="person-circle-outline" color={c.green} size={30} />
                    <View style={{ flex: 1 }}>
                      <Text weight="medium">{b.customerName ?? 'Player'}</Text>
                      <Text style={s.muted}>{b.customerPhone ?? b.code}</Text>
                    </View>
                    <Badge>
                      {
                        all.filter(
                          (r) => (r.customerPhone ?? r.code) === (b.customerPhone ?? b.code),
                        ).length
                      }{' '}
                      bookings
                    </Badge>
                  </Row>
                ))
              ) : (
                <State empty="Customers appear here when they book your venue." />
              )}
            </Card>
          )}
          {section === 'courts' && (
            <View style={{ gap: 12 }}>
              {courts.map((court) => (
                <Card key={court.id}>
                  <Row>
                    <Image
                      loading="eager"
                      source={venueSource(venue!.id, venue!.image)}
                      style={{ width: 80, height: 55, borderRadius: 8 }}
                    />
                    <View style={{ flex: 1 }}>
                      <Text weight="bold">{court.name}</Text>
                      <Text style={s.muted}>{court.format}</Text>
                      <Text weight="medium">From {money(venue!.startingPrice)} / hour</Text>
                    </View>
                  </Row>
                  <Button
                    title="View availability"
                    variant="outline"
                    onPress={() => {
                      setSection('calendar');
                    }}
                  />
                </Card>
              ))}
              <Text style={s.muted}>
                Slot prices are loaded from the venue catalog. Peak-hour prices can differ from the
                starting rate.
              </Text>
            </View>
          )}
          {section === 'checkin' && (
            <Card>
              <Text weight="bold" style={{ fontSize: 19 }}>
                Customer check-in
              </Text>
              <Text style={s.muted}>
                Verify a booking pass or enter the code below the customer's QR.
              </Text>
              <Input
                label="Booking code"
                placeholder="KHL-…"
                value={code}
                onChangeText={setCode}
                autoCapitalize="characters"
              />
              <ErrorText error={checkIn.error} />
              <Button
                title="Verify code & check in"
                variant="green"
                disabled={!code.trim()}
                loading={checkIn.isPending}
                onPress={() => checkIn.mutate({ value: code, qr: false })}
              />
              {Platform.OS !== 'web' && (
                <Button
                  title="Scan booking QR"
                  variant="outline"
                  icon="qr-code-outline"
                  onPress={() => void scan()}
                />
              )}
              <Text style={s.muted}>
                Passes must belong to this venue and are valid for one check-in during the arrival
                window.
              </Text>
            </Card>
          )}
        </ScrollView>
      </View>
      <ChoiceSheet
        title={choice === 'venue' ? 'Your venues' : 'Choose date'}
        visible={choice !== null}
        options={
          choice === 'venue'
            ? (venues.data?.map((v) => ({ id: v.id, label: v.name, detail: v.location })) ?? [])
            : Array.from({ length: 14 }, (_, i) => ({
                id: dateAfter(i),
                label: dateLabel(dateAfter(i)),
              }))
        }
        selected={choice === 'venue' ? venue?.id : date}
        onSelect={(id) => (choice === 'venue' ? setVenueId(id) : setDate(id))}
        onClose={() => setChoice(null)}
      />
      {drawer && venue && (
        <WalkInDrawer
          venue={venue}
          initialDate={date}
          initialCourt={drawer.court}
          preferredHour={drawer.hour}
          onClose={() => setDrawer(null)}
          onSuccess={(booking) => {
            setDrawer(null);
            setDate(nepalDate(new Date(booking.startsAt)));
            setNotice(`Booking ${booking.code} recorded · ${money(booking.total)} cash collected`);
          }}
        />
      )}
      <Modal visible={scanning} onRequestClose={() => setScanning(false)} animationType="slide">
        <View style={{ flex: 1, paddingTop: 50, backgroundColor: c.navy }}>
          <Button title="Close scanner" variant="outline" onPress={() => setScanning(false)} />
          <CameraView
            style={{ flex: 1, marginTop: 20 }}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              setScanning(false);
              checkIn.mutate({ value: data, qr: true });
            }}
          />
        </View>
      </Modal>
    </SafeAreaView>
  );
}
