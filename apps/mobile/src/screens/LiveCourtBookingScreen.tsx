import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import {
  dateAfter,
  nepalDate,
  quote,
  type Booking,
  type CreateBooking,
  type Slot,
} from '@kheldim/domain';
import { colors as c, playSpot as p } from '@kheldim/design-tokens';
import { Button, Card, ErrorText, Icon, IconButton, Row, State, Text } from '../components/ui';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';
import { venueSource } from '../lib/images';
import { bookingDateLabel, formatNpr, groupedTimeRanges, slotRange } from '../lib/court-prototype';
import { useEsewaPayment } from '../lib/use-esewa-payment';
import { bookingTimeSummary, confirmedDuration } from '../lib/booking-confirmation';
import { esewaCheckoutRequirement } from '../lib/esewa-requirement';
import { CheckoutRequirementDialog } from '../components/CheckoutRequirementDialog';
import type { CourtBookingProps } from './CourtBookingScreen';
const hourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  hour: '2-digit',
  hour12: false,
});
const hourOf = (slot: Slot) => Number(hourFormat.format(new Date(slot.startsAt)));
const dayFor = (date?: string) =>
  date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= nepalDate() && date <= dateAfter(14)
    ? date
    : nepalDate();
export default function LiveCourtBookingScreen({
  venueId,
  initialDate,
  initialHour,
  initialCourtId,
  initialHours,
}: CourtBookingProps) {
  const { width } = useWindowDimensions();
  const desktop = width >= 1024;
  const user = useApp((s) => s.user),
    setDraft = useApp((s) => s.setDraft);
  const client = useQueryClient();
  const [date, setDate] = useState(() => dayFor(initialDate));
  const [courtId, setCourtId] = useState(initialCourtId ?? '');
  const [hours, setHours] = useState<number[]>(
    initialHours?.length
      ? [...new Set(initialHours)].sort((a, b) => a - b)
      : initialHour === undefined || initialHour === null
        ? []
        : [initialHour],
  );
  const [gear, setGear] = useState<Record<string, { quantity: number; size?: string }>>({});
  const [dateOpen, setDateOpen] = useState(false),
    [sizeItem, setSizeItem] = useState<string | null>(null);
  const [gearOpen, setGearOpen] = useState(false),
    [favourite, setFavourite] = useState(false);
  const [notice, setNotice] = useState(''),
    [reviewOpen, setReviewOpen] = useState(false);
  const [reservation, setReservation] = useState<Booking | null>(null);
  const [checkoutRequirement, setCheckoutRequirement] =
    useState<ReturnType<typeof esewaCheckoutRequirement>>(null);
  const [now, setNow] = useState(Date.now());
  const [focusedControl, setFocusedControl] = useState<string | null>(null);
  const key = useRef<{ fingerprint: string; value: string } | null>(null);
  const reviewRequest = useRef<{ input: CreateBooking; idempotencyKey: string } | null>(null);
  const venue = useQuery({ queryKey: ['venue', venueId], queryFn: () => gateway.venue(venueId) });
  const config = useQuery({ queryKey: ['config'], queryFn: gateway.config });
  // A court passed in from Quick Book is used only if it belongs to this venue.
  const actualCourt =
    (venue.data?.courts.some((court) => court.id === courtId) ? courtId : '') ||
    venue.data?.courts[0]?.id ||
    '';
  const availability = useQuery({
    queryKey: ['slots', venueId, actualCourt, date],
    queryFn: () => gateway.slots(venueId, actualCourt, date),
    enabled: !!actualCourt,
    refetchInterval: reviewOpen ? false : 10000,
  });
  const booking = useQuery({
    queryKey: ['booking', reservation?.id],
    queryFn: () => gateway.booking(reservation!.id),
    enabled: !!reservation && reviewOpen,
    refetchInterval: reviewOpen ? 5000 : false,
  });
  const payment = useEsewaPayment();
  const held = booking.data ?? reservation;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!reviewOpen && availability.data)
      setHours((current) => {
        const valid = current.filter((hour) =>
          availability.data!.some(
            (s) => hourOf(s) === hour && s.available && Date.parse(s.startsAt) > now,
          ),
        );
        if (valid.length !== current.length)
          setNotice(
            'Some selected hours are no longer available. Your remaining selections are kept.',
          );
        return valid.length === current.length ? current : valid;
      });
  }, [availability.data, now, reviewOpen]);
  useEffect(() => {
    if (held && ['CONFIRMED', 'CHECKED_IN'].includes(held.status))
      router.replace({ pathname: '/booking/[id]', params: { id: held.id, confirmed: '1' } });
  }, [held]);
  const slots = useMemo(
    () =>
      (availability.data ?? []).filter(
        (s) =>
          hourOf(s) >= 6 &&
          hourOf(s) < 21 &&
          Date.parse(s.endsAt) - Date.parse(s.startsAt) === 3600000,
      ),
    [availability.data],
  );
  const selected = slots.filter(
    (s) => hours.includes(hourOf(s)) && s.available && Date.parse(s.startsAt) > now,
  );
  const equipment: CreateBooking['equipment'] = Object.entries(gear)
    .filter(([, value]) => value.quantity > 0)
    .map(([equipmentId, value]) => ({ equipmentId, ...value }));
  const gearTotal = equipment.reduce(
    (sum, item) =>
      sum +
      (venue.data?.equipment.find((e) => e.id === item.equipmentId)?.price ?? 0) * item.quantity,
    0,
  );
  const courtTotal = selected.reduce((sum, s) => sum + s.price, 0);
  const totals = quote(
    courtTotal,
    gearTotal,
    config.data?.commissionBps ?? 800,
    config.data?.advanceBps ?? 800,
  );
  const missingSize = equipment.some((e) => {
    const item = venue.data?.equipment.find((i) => i.id === e.equipmentId);
    return !!item?.sizes.length && !e.size;
  });
  const canBook =
    selected.length > 0 &&
    selected.length === hours.length &&
    !!venue.data &&
    !!config.data &&
    !availability.error &&
    !availability.isPending &&
    !missingSize;
  const simulation = config.data?.developmentPayments === true;
  const court = venue.data?.courts.find((court) => court.id === actualCourt);
  const prepare = useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CreateBooking; idempotencyKey: string }) =>
      gateway.createBooking(input, idempotencyKey),
    onSuccess: (result) => {
      setReservation(result);
      client.setQueryData(['booking', result.id], result);
    },
  });
  const release = useMutation({
    mutationFn: async () => {
      if (held?.status === 'PAYMENT_PENDING') await gateway.cancelBooking(held.id);
    },
    onSuccess: () => {
      setReservation(null);
      setReviewOpen(false);
      if (held) key.current = null;
      void client.invalidateQueries({ queryKey: ['slots'] });
      void client.invalidateQueries({ queryKey: ['bookings'] });
    },
  });
  const review = () => {
    if (!canBook) return;
    const requirement = simulation ? null : esewaCheckoutRequirement();
    if (requirement) {
      setCheckoutRequirement(requirement);
      return;
    }
    const fingerprint = JSON.stringify({ ids: selected.map((s) => s.id).sort(), equipment });
    if (key.current?.fingerprint !== fingerprint)
      key.current = { fingerprint, value: Crypto.randomUUID() };
    setDraft({ venueId, slot: selected[0]!, slots: selected, equipment, key: key.current.value });
    reviewRequest.current = {
      input: { slotId: selected[0]!.id, slotIds: selected.map((s) => s.id), equipment },
      idempotencyKey: key.current.value,
    };
    if (!user) {
      router.push('/login');
      return;
    }
    setReviewOpen(true);
    setReservation(null);
    prepare.mutate(reviewRequest.current);
  };
  const updateGear = (id: string, change: number) =>
    setGear((current) => ({
      ...current,
      [id]: {
        ...current[id],
        quantity: Math.max(0, Math.min(10, (current[id]?.quantity ?? 0) + change)),
      },
    }));
  const panel = (
    <SafeAreaView
      testID="checkout-panel"
      edges={desktop ? [] : ['bottom']}
      style={[styles.payment, desktop && { width: 320, borderWidth: 1, borderRadius: 16 }]}
    >
      <Row style={styles.between}>
        <Text style={styles.small}>
          Court · {selected.length} {selected.length === 1 ? 'hour' : 'hours'}
        </Text>
        <Text testID="court-subtotal" style={styles.small}>
          {formatNpr(courtTotal)}
        </Text>
      </Row>
      <Row style={styles.between}>
        <Text style={styles.small}>Gear subtotal</Text>
        <Text testID="gear-subtotal" style={styles.small}>
          {formatNpr(gearTotal)}
        </Text>
      </Row>
      <Row style={styles.between}>
        <Text weight="bold">Booking total</Text>
        <Text testID="booking-total" weight="bold">
          {formatNpr(totals.total)}
        </Text>
      </Row>
      <Row style={{ gap: 8 }}>
        <View style={styles.amount}>
          <Text style={styles.caption}>Pay now · {(config.data?.advanceBps ?? 800) / 100}%</Text>
          <Text testID="pay-now" weight="bold" style={{ fontSize: 18 }}>
            {formatNpr(totals.advance)}
          </Text>
        </View>
        <View style={styles.amount}>
          <Text style={styles.caption}>
            At venue · {100 - (config.data?.advanceBps ?? 800) / 100}%
          </Text>
          <Text testID="pay-at-venue" weight="bold" style={{ fontSize: 18 }}>
            {formatNpr(totals.remaining)}
          </Text>
        </View>
      </Row>
      <Button
        title={user ? `Review & Pay ${formatNpr(totals.advance)}` : 'Sign in to book'}
        onPress={review}
        disabled={!canBook || prepare.isPending}
        style={{ backgroundColor: p.lime }}
        icon="arrow-forward"
      />
      <Text style={[styles.caption, { textAlign: 'center' }]}>
        {simulation
          ? 'Test simulation · No eSewa payment'
          : config.data?.paymentEnvironment === 'uat'
            ? 'eSewa sandbox · Test funds only'
            : 'Pay the advance with eSewa. Pay the rest at the venue.'}
      </Text>
    </SafeAreaView>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.white }} edges={['top', 'left', 'right']}>
      <Row style={{ paddingHorizontal: 8, minHeight: 48 }}>
        <IconButton
          label="Go back"
          icon="arrow-back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
        <Text weight="bold" style={{ flex: 1, fontSize: 20, textAlign: 'center' }}>
          Book Your Court
        </Text>
        <IconButton
          label="Favourite venue"
          icon={favourite ? 'heart' : 'heart-outline'}
          onPress={() => setFavourite((v) => !v)}
        />
      </Row>
      <View
        style={[
          { flex: 1, minHeight: 0 },
          desktop && { flexDirection: 'row', gap: 16, padding: 16, alignItems: 'flex-start' },
        ]}
      >
        <ScrollView
          testID="court-controls"
          style={{ flex: 1, minHeight: 0, alignSelf: 'stretch' }}
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 20 }}
        >
          {venue.isPending || venue.error || !venue.data ? (
            <State
              loading={venue.isPending}
              error={venue.error}
              onRetry={() => void venue.refetch()}
            />
          ) : (
            <>
              <Card style={{ padding: 8 }}>
                <Row style={{ gap: 10 }}>
                  <Image
                    loading="eager"
                    source={venueSource(venue.data.id, venue.data.image)}
                    contentFit="cover"
                    style={{ width: 62, height: 60, borderRadius: 8 }}
                  />
                  <View style={{ flex: 1 }}>
                    <Text weight="bold">{venue.data.name}</Text>
                    <Text style={styles.caption}>
                      ★ {venue.data.rating.toFixed(1)} ({venue.data.reviewCount}) ·{' '}
                      {venue.data.location}
                      {' · '}
                      {venue.data.distance.toFixed(1)} km
                    </Text>
                    <Text style={styles.caption}>
                      {venue.data.amenities.slice(0, 3).join(' · ')}
                    </Text>
                  </View>
                </Row>
              </Card>
              <Row style={{ gap: 6, flexWrap: 'wrap' }}>
                {venue.data.courts.map((item) => (
                  <Pressable
                    key={item.id}
                    testID={`court-${item.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.name}, ${item.format}`}
                    accessibilityState={{ selected: actualCourt === item.id }}
                    onPress={() => {
                      setCourtId(item.id);
                      setNotice('');
                    }}
                    aria-pressed={actualCourt === item.id}
                    onFocus={() => setFocusedControl(item.id)}
                    onBlur={() => setFocusedControl(null)}
                    style={[
                      styles.court,
                      actualCourt === item.id && { backgroundColor: p.lime },
                      focusedControl === item.id && styles.focus,
                    ]}
                  >
                    <Text weight="medium" style={styles.small}>
                      {item.name}
                    </Text>
                    <Text style={styles.caption}>{item.format}</Text>
                  </Pressable>
                ))}
              </Row>
              <Row style={{ gap: 8 }}>
                <Button
                  title={bookingDateLabel(date)}
                  variant="outline"
                  icon="calendar-outline"
                  onPress={() => setDateOpen(true)}
                  style={{ flex: 1 }}
                />
                <Text testID="selected-duration" style={styles.small}>
                  {selected.length} {selected.length === 1 ? 'hour' : 'hours'} selected
                </Text>
              </Row>
              <Row style={styles.between}>
                <View>
                  <Text weight="bold" style={{ fontSize: 17 }}>
                    Choose time
                  </Text>
                  <Text style={styles.caption}>Tap multiple slots to book</Text>
                </View>
                <Text style={styles.caption}>□ Available ▣ Booked ✓ Selected</Text>
              </Row>
              {availability.isPending || availability.error ? (
                <State
                  loading={availability.isPending}
                  error={availability.error}
                  onRetry={() => void availability.refetch()}
                />
              ) : (
                <View testID="hour-grid" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                  {Array.from({ length: 15 }, (_, i) => i + 6).map((hour) => {
                    const slot = slots.find((s) => hourOf(s) === hour),
                      available = !!slot?.available && Date.parse(slot.startsAt) > now,
                      chosen = available && hours.includes(hour);
                    return (
                      <Pressable
                        key={hour}
                        testID={`slot-${hour}`}
                        accessibilityRole="button"
                        accessibilityLabel={`${slotRange(hour)}, ${slot ? formatNpr(slot.price) : 'unavailable'}, ${chosen ? 'selected' : available ? 'available' : 'unavailable'}`}
                        accessibilityState={{ selected: chosen, disabled: !available }}
                        aria-pressed={chosen}
                        onFocus={() => setFocusedControl(`slot-${hour}`)}
                        onBlur={() => setFocusedControl(null)}
                        disabled={!available}
                        onPress={() => {
                          setNotice('');
                          setHours((current) =>
                            current.includes(hour)
                              ? current.filter((h) => h !== hour)
                              : [...current, hour].sort((a, b) => a - b),
                          );
                        }}
                        style={[
                          styles.slot,
                          !available && { backgroundColor: '#F1F4F7' },
                          chosen && { backgroundColor: p.lime, borderColor: '#789719' },
                          focusedControl === `slot-${hour}` && styles.focus,
                        ]}
                      >
                        <Text weight="bold" style={styles.small}>
                          {slotRange(hour)}
                        </Text>
                        <Text style={styles.caption}>
                          {chosen ? '✓ ' : ''}
                          {available
                            ? formatNpr(slot!.price)
                            : slot && Date.parse(slot.startsAt) <= now
                              ? 'Elapsed'
                              : slot
                                ? 'Booked'
                                : 'Unavailable'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {!!notice && (
                <Text accessibilityRole="alert" style={styles.notice}>
                  {notice}
                </Text>
              )}
              {selected.length > 0 && (
                <Text testID="booking-summary" style={styles.summary}>
                  {court?.name} · {groupedTimeRanges(selected.map(hourOf))} · {selected.length}{' '}
                  {selected.length === 1 ? 'hour' : 'hours'}
                </Text>
              )}
              <Button
                title="Add matchday gear"
                icon={gearOpen ? 'remove' : 'add'}
                variant="outline"
                onPress={() => setGearOpen((v) => !v)}
              />
              {gearOpen && (
                <Card>
                  {venue.data.equipment.map((item) => (
                    <View key={item.id} style={{ gap: 4, paddingVertical: 4 }}>
                      <Row style={{ gap: 6 }}>
                        <Icon name="shirt-outline" size={20} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.small}>{item.name}</Text>
                          <Text style={styles.caption}>{formatNpr(item.price)} per booking</Text>
                        </View>
                        <IconButton
                          label={`Remove ${item.name}`}
                          icon="remove"
                          onPress={() => updateGear(item.id, -1)}
                        />
                        <Text>{gear[item.id]?.quantity ?? 0}</Text>
                        <IconButton
                          label={`Add ${item.name}`}
                          icon="add"
                          onPress={() => updateGear(item.id, 1)}
                        />
                      </Row>
                      {(gear[item.id]?.quantity ?? 0) > 0 && item.sizes.length > 0 && (
                        <Button
                          title={`Size: ${gear[item.id]?.size ?? 'Choose size'}`}
                          variant="outline"
                          onPress={() => setSizeItem(item.id)}
                        />
                      )}
                    </View>
                  ))}
                  <Text style={styles.caption}>Gear is charged per item, per booking.</Text>
                </Card>
              )}
              {missingSize && (
                <Text style={styles.notice}>Choose a size for each selected gear item.</Text>
              )}
              <ErrorText error={config.error} />
            </>
          )}
        </ScrollView>
        {panel}
      </View>
      <ChoiceSheet
        title="Choose booking date"
        visible={dateOpen}
        selected={date}
        options={Array.from({ length: 14 }, (_, i) => ({
          id: dateAfter(i),
          label: bookingDateLabel(dateAfter(i)),
        }))}
        onSelect={(value) => {
          setDate(value);
          setNotice('');
        }}
        onClose={() => setDateOpen(false)}
      />
      <ChoiceSheet
        title="Choose gear size"
        visible={!!sizeItem}
        selected={sizeItem ? gear[sizeItem]?.size : undefined}
        options={(venue.data?.equipment.find((e) => e.id === sizeItem)?.sizes ?? []).map(
          (size) => ({ id: size, label: size }),
        )}
        onSelect={(size) => {
          if (sizeItem)
            setGear((current) => ({
              ...current,
              [sizeItem]: { quantity: current[sizeItem]?.quantity ?? 1, size },
            }));
        }}
        onClose={() => setSizeItem(null)}
      />
      <CheckoutRequirementDialog
        visible={!!checkoutRequirement}
        onClose={() => setCheckoutRequirement(null)}
        requirement={checkoutRequirement ?? { title: '', message: '' }}
        advancePercent={(config.data?.advanceBps ?? 800) / 100}
        details={[
          venue.data?.name ?? 'Venue',
          court?.name ?? 'Court',
          bookingDateLabel(date),
          `${groupedTimeRanges(selected.map(hourOf))} · ${selected.length} ${selected.length === 1 ? 'hour' : 'hours'}`,
        ]}
        court={courtTotal}
        gear={gearTotal}
        total={totals.total}
        advance={totals.advance}
        remaining={totals.remaining}
      />
      <Modal
        transparent
        visible={reviewOpen}
        animationType="fade"
        onRequestClose={() => {
          if (!payment.paying && !prepare.isPending) release.mutate();
        }}
      >
        <SafeAreaView
          style={{
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 20,
            backgroundColor: '#0F172A66',
          }}
        >
          <Card style={{ width: '100%', maxWidth: 420, maxHeight: '90%', padding: 16, gap: 12 }}>
            <Row style={styles.between}>
              <Text weight="bold" style={{ fontSize: 19 }}>
                Review your booking
              </Text>
              <Button
                title="Close"
                variant="ghost"
                disabled={payment.paying || prepare.isPending || release.isPending}
                onPress={() => release.mutate()}
              />
            </Row>
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              {prepare.isPending ? (
                <State loading />
              ) : held ? (
                <>
                  <Text weight="bold">
                    {held.venueName} · {held.courtName}
                  </Text>
                  <Text>{bookingDateLabel(nepalDate(new Date(held.startsAt)))}</Text>
                  <Text testID="review-time">
                    {bookingTimeSummary(held)} · {confirmedDuration(held)}
                  </Text>
                  <Row style={styles.between}>
                    <Text>Booking total</Text>
                    <Text testID="review-total" weight="bold">
                      {formatNpr(held.total)}
                    </Text>
                  </Row>
                  <Row style={styles.between}>
                    <Text>Pay now</Text>
                    <Text testID="review-advance" weight="bold">
                      {formatNpr(held.advance)}
                    </Text>
                  </Row>
                  <Row style={styles.between}>
                    <Text>At venue</Text>
                    <Text>{formatNpr(held.remaining)}</Text>
                  </Row>
                  <Text style={styles.caption}>
                    These are the server-recorded prices. Your time is held for 10 minutes or until
                    it starts.
                  </Text>
                  {held.status === 'PAYMENT_PENDING' && Date.parse(held.expiresAt) > now ? (
                    <>
                      <Button
                        title={
                          simulation
                            ? 'Simulate test payment'
                            : `Pay with eSewa · ${formatNpr(held.advance)}`
                        }
                        loading={payment.paying}
                        disabled={release.isPending}
                        onPress={() => void payment.pay(held.id, simulation)}
                        style={{ backgroundColor: p.lime }}
                        icon="arrow-forward"
                      />
                      {!simulation && (
                        <Button
                          title="Check payment status"
                          variant="outline"
                          loading={payment.paying}
                          onPress={() => void payment.check(held.id)}
                        />
                      )}
                    </>
                  ) : (
                    <>
                      <Text accessibilityRole="alert">
                        {held.status === 'REFUND_PENDING'
                          ? 'Payment was received after the hold ended. This booking needs refund review and is not confirmed.'
                          : 'This hold has ended. Please choose another time.'}
                      </Text>
                      <Button title="My Bookings" onPress={() => router.replace('/bookings')} />
                    </>
                  )}
                  <Text style={styles.caption}>
                    {simulation
                      ? 'Simulation only · No eSewa payment'
                      : config.data?.paymentEnvironment === 'uat'
                        ? Platform.OS !== 'web' && !config.data.nativeVerificationReady
                          ? 'SDK sandbox only · Server verification is not configured. Test payments will not confirm bookings yet.'
                          : 'eSewa sandbox · Test funds only'
                        : 'Your booking is confirmed after eSewa verification.'}
                  </Text>
                </>
              ) : (
                <Button
                  title="Retry reservation"
                  onPress={() => reviewRequest.current && prepare.mutate(reviewRequest.current)}
                  disabled={prepare.isPending}
                />
              )}
              <ErrorText error={prepare.error ?? payment.error ?? release.error ?? booking.error} />
            </ScrollView>
          </Card>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  focus: { borderWidth: 2, borderColor: '#185C32' },
  caption: { fontSize: 11, lineHeight: 16, color: c.muted },
  small: { fontSize: 12, lineHeight: 18 },
  between: { justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  court: {
    flex: 1,
    minWidth: 90,
    minHeight: 44,
    padding: 6,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F3F5F7',
  },
  slot: {
    width: '32.4%',
    minHeight: 48,
    padding: 4,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summary: {
    fontSize: 12,
    lineHeight: 18,
    padding: 10,
    borderRadius: 9,
    backgroundColor: '#F0F9F1',
  },
  notice: {
    fontSize: 12,
    lineHeight: 18,
    padding: 10,
    borderRadius: 9,
    backgroundColor: '#FFF7E8',
    color: '#80551B',
  },
  payment: {
    flexShrink: 0,
    padding: 12,
    gap: 4,
    borderTopWidth: 1,
    borderColor: '#DFE7DA',
    backgroundColor: '#F8FCF4',
  },
  amount: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.white,
    borderRadius: 9,
    padding: 6,
    borderWidth: 1,
    borderColor: c.border,
  },
});
