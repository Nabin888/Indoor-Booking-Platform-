import React, { useEffect, useMemo, useReducer, useState, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { dateAfter, nepalDate } from '@kheldim/domain';
import { colors as c, playSpot as p } from '@kheldim/design-tokens';
import { Card, Icon, MAX_FONT_SCALE, Row, State, Text } from '../components/ui';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { gateway, DEMO } from '../lib/gateway';
import LiveCourtBookingScreen from './LiveCourtBookingScreen';
import { CheckoutRequirementDialog } from '../components/CheckoutRequirementDialog';
import { esewaCheckoutRequirement } from '../lib/esewa-requirement';
import { venueSource } from '../lib/images';
import {
  COURTS,
  GEAR,
  bookingDateLabel,
  courtPrototypeReducer,
  durationLabel,
  formatNpr,
  groupedTimeRanges,
  initialCourtPrototype,
  prototypeSlots,
  prototypeTotals,
  selectedSlots,
  slotRange,
} from '../lib/court-prototype';

const green = '#005D31';
function Control({
  label,
  onPress,
  children,
  disabled = false,
  selected,
  expanded,
  style,
  testID,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
  disabled?: boolean;
  selected?: boolean;
  expanded?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(Platform.OS === 'web' ? { 'aria-pressed': selected, 'aria-expanded': expanded } : {})}
      accessibilityState={{
        disabled,
        ...(selected === undefined ? {} : { selected }),
        ...(expanded === undefined ? {} : { expanded }),
      }}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [
        styles.control,
        style,
        pressed && !disabled && { opacity: 0.78 },
        focused && { outlineColor: green, outlineWidth: 2, outlineOffset: 2 },
      ]}
    >
      {children}
    </Pressable>
  );
}
export type CourtBookingProps = {
  venueId: string;
  initialDate?: string;
  initialHour?: number | null;
  /** From Quick Book: the chosen court and every chosen hour. */
  initialCourtId?: string;
  initialHours?: number[];
};
export default function CourtBookingScreen(props: CourtBookingProps) {
  return DEMO ? <CourtBookingPrototype {...props} /> : <LiveCourtBookingScreen {...props} />;
}
function CourtBookingPrototype({
  venueId,
  initialDate,
  initialHour = null,
  initialCourtId,
  initialHours,
}: CourtBookingProps) {
  const { width, height, fontScale } = useWindowDimensions();
  const desktop = width >= 1024;
  // Text never renders larger than MAX_FONT_SCALE, so judge the layout by that capped scale.
  const pinTop = !desktop && height >= 720 && Math.min(fontScale, MAX_FONT_SCALE) <= 1.2;
  const [now, setNow] = useState(() => new Date());
  const today = nepalDate(now);
  const validDate =
    initialDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(initialDate) &&
    initialDate >= today &&
    initialDate <= dateAfter(14)
      ? initialDate
      : today;
  const [state, dispatch] = useReducer(courtPrototypeReducer, undefined, () =>
    initialCourtPrototype(validDate, today, initialHours ?? initialHour, now, initialCourtId),
  );
  const [favorite, setFavorite] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const [previewed, setPreviewed] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const venue = useQuery({ queryKey: ['venue', venueId], queryFn: () => gateway.venue(venueId) });
  useEffect(() => {
    const timer = setInterval(() => {
      const current = new Date();
      setNow(current);
      dispatch({ type: 'refresh', now: current });
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  const slots = useMemo(
    () => prototypeSlots(state.courtId, state.date, state.referenceDate, now),
    [state.courtId, state.date, state.referenceDate, now],
  );
  const selected = selectedSlots(state, slots);
  const totals = prototypeTotals(selected, state.quantities);
  const minutes = selected.length * 60;
  const court = COURTS.find((item) => item.id === state.courtId)!;
  const valid = selected.length > 0 && selected.length === state.hours.length && !!venue.data;
  const summary = selected.length
    ? `${court.name} · ${groupedTimeRanges(selected.map((s) => s.hour))} · ${durationLabel(minutes)}`
    : 'Choose your hours to get started.';
  const select = (hour: number) => {
    setPreviewed(false);
    dispatch({ type: 'slot', hour, now: new Date() });
  };

  const bookingControls = venue.data && (
    <View testID="booking-top" style={[styles.bookingTop, !pinTop && { paddingHorizontal: 0 }]}>
      <Card style={styles.venue}>
        <Row style={{ gap: 10, alignItems: 'stretch' }}>
          <Image
            loading="eager"
            source={venueSource(venue.data.id, venue.data.image)}
            contentFit="cover"
            accessibilityLabel={`${venue.data.name} court photo`}
            style={styles.photo}
          />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text weight="bold" style={{ fontSize: 15, lineHeight: 20 }}>
              {venue.data.name}
            </Text>
            <Text style={styles.caption}>
              <Text style={{ color: '#B66E00', fontSize: 12 }}>
                ★ {venue.data.rating.toFixed(1)}
              </Text>{' '}
              ({venue.data.reviewCount}) · {venue.data.location}
              {venue.data.distance ? ` · ${venue.data.distance} km` : ''}
            </Text>
            <Row style={{ gap: 9, flexWrap: 'wrap' }}>
              {[
                ['car-outline', 'Parking'],
                ['cafe-outline', 'Café'],
                ['water-outline', 'Shower'],
              ].map(([icon, name]) => (
                <Row key={name} style={{ gap: 3 }}>
                  <Icon name={icon!} size={13} color={c.muted} />
                  <Text style={styles.amenity}>{name}</Text>
                </Row>
              ))}
            </Row>
          </View>
        </Row>
      </Card>
      <Row style={{ gap: 6, alignItems: 'stretch' }}>
        {COURTS.map((item) => (
          <Control
            key={item.id}
            testID={item.id}
            label={`${item.name}, ${item.format}`}
            selected={state.courtId === item.id}
            onPress={() => {
              setPreviewed(false);
              dispatch({ type: 'court', id: item.id });
            }}
            style={[
              styles.court,
              state.courtId === item.id && { backgroundColor: p.lime, borderColor: p.lime },
            ]}
          >
            <Text style={{ fontSize: 12, lineHeight: 18 }}>
              <Text weight="bold" style={{ fontSize: 12 }}>
                {item.name}
              </Text>{' '}
              · {item.format}
            </Text>
          </Control>
        ))}
      </Row>
      <Row style={{ gap: 8, alignItems: 'stretch' }}>
        <Control
          testID="date-picker"
          label={`Choose date, ${bookingDateLabel(state.date, now)}`}
          expanded={dateOpen}
          onPress={() => setDateOpen(true)}
          style={styles.picker}
        >
          <Icon name="calendar-outline" size={18} />
          <Text
            testID="selected-date"
            weight="medium"
            style={{ fontSize: 12, lineHeight: 18, flex: 1 }}
          >
            {bookingDateLabel(state.date, now)}
          </Text>
          <Icon name="chevron-down" size={14} color={c.muted} />
        </Control>
        <View style={styles.duration}>
          <Text testID="selected-duration" weight="medium" style={{ fontSize: 12, lineHeight: 18 }}>
            {durationLabel(minutes)} selected
          </Text>
        </View>
      </Row>
    </View>
  );
  const payment = (
    <SafeAreaView
      edges={desktop ? [] : ['bottom']}
      testID="checkout-panel"
      style={[styles.payment, desktop && styles.sidePayment]}
    >
      <Row style={styles.billRow}>
        <Text style={styles.small}>Court · {durationLabel(minutes)}</Text>
        <Text testID="court-subtotal" weight="medium" style={styles.small}>
          {formatNpr(totals.court)}
        </Text>
      </Row>
      <Row style={styles.billRow}>
        <Text style={styles.small}>Gear subtotal</Text>
        <Text testID="gear-subtotal" style={styles.small}>
          {formatNpr(totals.gear)}
        </Text>
      </Row>
      <Row style={styles.billRow}>
        <Text weight="bold" style={styles.totalLabel}>
          Booking total
        </Text>
        <Text testID="booking-total" weight="bold" style={styles.totalLabel}>
          {formatNpr(totals.total)}
        </Text>
      </Row>
      <Row style={{ gap: 8, alignItems: 'stretch' }}>
        <View style={[styles.amount, { borderColor: '#C9DCB3', backgroundColor: '#F0F8E9' }]}>
          <Text style={[styles.caption, { color: green }]}>Pay now · 8%</Text>
          <Text testID="pay-now" weight="bold" style={styles.amountValue}>
            {formatNpr(totals.advance)}
          </Text>
        </View>
        <View style={styles.amount}>
          <Text style={styles.caption}>At venue · 92%</Text>
          <Text testID="pay-at-venue" weight="bold" style={styles.amountValue}>
            {formatNpr(totals.remaining)}
          </Text>
        </View>
      </Row>
      <Control
        testID="prototype-checkout"
        label={`Confirm & Pay ${formatNpr(totals.advance)}`}
        disabled={!valid}
        onPress={() => {
          if (valid) {
            setPreviewed(true);
            setCheckoutOpen(true);
          }
        }}
        style={[styles.checkout, !valid && { opacity: 0.5 }]}
      >
        <Text weight="bold" style={{ fontSize: 15, color: c.ink }}>
          Confirm & Pay {formatNpr(totals.advance)}
        </Text>
        <Icon name="arrow-forward" size={20} />
      </Control>
      <Row style={{ gap: 4, justifyContent: 'center' }}>
        <Icon name="lock-closed-outline" size={12} color={green} />
        <Text
          testID="checkout-status"
          accessibilityLiveRegion="polite"
          style={[styles.caption, { textAlign: 'center', color: green, flexShrink: 1 }]}
        >
          {previewed
            ? 'Checkout setup required · Review the dialog to continue.'
            : 'Design preview · eSewa checkout requires sandbox setup.'}
        </Text>
      </Row>
    </SafeAreaView>
  );
  return (
    <SafeAreaView
      testID="court-booking-screen"
      edges={['top', 'left', 'right']}
      style={styles.screen}
    >
      <View style={styles.header}>
        <Control
          label="Go back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.iconControl}
        >
          <Icon name="arrow-back" size={24} />
        </Control>
        <Text weight="bold" style={{ fontSize: 20, flex: 1, textAlign: 'center' }}>
          Book Your Court
        </Text>
        <Control
          label={favorite ? 'Remove venue from favourites' : 'Add venue to favourites'}
          selected={favorite}
          onPress={() => setFavorite((value) => !value)}
          style={styles.iconControl}
        >
          <Icon
            name={favorite ? 'heart' : 'heart-outline'}
            color={favorite ? green : c.ink}
            size={26}
          />
        </Control>
      </View>
      <View style={[styles.body, desktop && styles.desktopBody]}>
        <View style={styles.main}>
          {pinTop && bookingControls}
          <ScrollView
            testID="court-controls"
            style={styles.scroll}
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {!pinTop && bookingControls}
            {venue.isPending || venue.error || !venue.data ? (
              <State
                loading={venue.isPending}
                error={venue.error}
                onRetry={() => void venue.refetch()}
              />
            ) : (
              <>
                <View style={{ gap: 2 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <Text weight="bold" style={styles.heading}>
                      Choose time
                    </Text>
                    <View
                      testID="slot-legend"
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                    >
                      {(
                        [
                          ['#FFFFFF', 'Available'],
                          ['#E9EEF2', 'Booked'],
                          [p.lime, 'Selected'],
                        ] as const
                      ).map(([color, label]) => (
                        <Row key={label} style={{ gap: 3 }}>
                          <View style={[styles.swatch, { backgroundColor: color }]} />
                          <Text style={styles.legend}>{label}</Text>
                        </Row>
                      ))}
                    </View>
                  </Row>
                  <Text style={styles.caption}>Tap multiple slots to book</Text>
                </View>
                <View testID="hour-grid" style={styles.grid}>
                  {slots.map((slot) => {
                    const chosen = selected.some((item) => item.hour === slot.hour);
                    return (
                      <Control
                        key={slot.hour}
                        testID={`slot-${slot.hour}`}
                        label={`${slotRange(slot.hour)}, ${formatNpr(slot.price)}, ${chosen ? 'selected' : slot.status}`}
                        disabled={!slot.available}
                        selected={chosen}
                        onPress={() => select(slot.hour)}
                        style={[
                          styles.slot,
                          !slot.available && styles.unavailable,
                          chosen && { backgroundColor: p.lime, borderColor: '#789719' },
                        ]}
                      >
                        <Text
                          weight="bold"
                          style={[styles.slotTime, !slot.available && { color: '#7E8B9E' }]}
                        >
                          {slotRange(slot.hour)}
                        </Text>
                        <Row style={{ gap: 3 }}>
                          {chosen && <Icon name="checkmark" size={12} />}
                          <Text style={[styles.slotPrice, !slot.available && { color: '#7E8B9E' }]}>
                            {slot.available
                              ? formatNpr(slot.price)
                              : slot.status === 'elapsed'
                                ? 'Elapsed'
                                : 'Booked'}
                          </Text>
                        </Row>
                      </Control>
                    );
                  })}
                </View>
                {!!state.notice && (
                  <Text
                    testID="selection-notice"
                    accessibilityRole="alert"
                    accessibilityLiveRegion="assertive"
                    style={styles.notice}
                  >
                    {state.notice}
                  </Text>
                )}
                {selected.length > 0 && (
                  <Row style={styles.summary}>
                    <Icon name="calendar-outline" size={18} color={green} />
                    <Text
                      testID="booking-summary"
                      accessibilityLiveRegion="polite"
                      style={{ flex: 1, fontSize: 12, lineHeight: 18 }}
                    >
                      {summary}
                    </Text>
                    {selected.length > 0 && (
                      <Control
                        label="Clear selected hours"
                        onPress={() => {
                          setPreviewed(false);
                          dispatch({ type: 'clear' });
                        }}
                        style={styles.iconControl}
                      >
                        <Icon name="close-circle-outline" size={20} color={green} />
                      </Control>
                    )}
                  </Row>
                )}
                <Control
                  testID="gear-toggle"
                  label="Add matchday gear"
                  expanded={gearOpen}
                  onPress={() => setGearOpen((open) => !open)}
                  style={styles.gearToggle}
                >
                  <Icon name="footsteps-outline" size={21} />
                  <Text weight="medium" style={{ flex: 1, fontSize: 13 }}>
                    Add matchday gear
                  </Text>
                  <Text style={styles.caption}>Optional</Text>
                  <Icon name={gearOpen ? 'remove' : 'add'} size={22} />
                </Control>
                {gearOpen && (
                  <Card style={{ padding: 10, gap: 8 }}>
                    <Text style={styles.caption}>Per item, per booking</Text>
                    {GEAR.map((item) => (
                      <Row key={item.id} style={{ gap: 7 }}>
                        <Icon name={item.icon} size={22} color={green} />
                        <View style={{ flex: 1 }}>
                          <Text weight="medium" style={{ fontSize: 13 }}>
                            {item.name}
                          </Text>
                          <Text style={styles.caption}>{formatNpr(item.price)} each</Text>
                        </View>
                        <Row style={{ gap: 1 }}>
                          <Control
                            label={`Remove ${item.name}`}
                            disabled={state.quantities[item.id] === 0}
                            onPress={() => {
                              setPreviewed(false);
                              dispatch({ type: 'gear', id: item.id, change: -1 });
                            }}
                            style={[
                              styles.quantity,
                              !state.quantities[item.id] && { opacity: 0.4 },
                            ]}
                          >
                            <Icon name="remove" size={18} />
                          </Control>
                          <Text
                            testID={`quantity-${item.id}`}
                            accessibilityLabel={`${item.name} quantity`}
                            style={{ width: 18, textAlign: 'center' }}
                          >
                            {state.quantities[item.id]}
                          </Text>
                          <Control
                            label={`Add ${item.name}`}
                            disabled={state.quantities[item.id] >= 10}
                            onPress={() => {
                              setPreviewed(false);
                              dispatch({ type: 'gear', id: item.id, change: 1 });
                            }}
                            style={styles.quantity}
                          >
                            <Icon name="add" size={18} />
                          </Control>
                        </Row>
                      </Row>
                    ))}
                  </Card>
                )}
                {selected.length > 0 && (
                  <View testID="selected-charges" style={{ gap: 5, padding: 8 }}>
                    <Text weight="medium" style={styles.small}>
                      Selected hours
                    </Text>
                    {selected.map((slot) => (
                      <Row key={slot.hour} style={styles.billRow}>
                        <Text style={styles.small}>{slotRange(slot.hour)}</Text>
                        <Text style={styles.small}>{formatNpr(slot.price)}</Text>
                      </Row>
                    ))}
                    {GEAR.filter((item) => state.quantities[item.id] > 0).map((item) => (
                      <Row key={item.id} style={styles.billRow}>
                        <Text style={styles.small}>
                          {item.name} × {state.quantities[item.id]}
                        </Text>
                        <Text style={styles.small}>
                          {formatNpr(item.price * state.quantities[item.id])}
                        </Text>
                      </Row>
                    ))}
                  </View>
                )}
              </>
            )}
          </ScrollView>
        </View>
        {payment}
      </View>
      <CheckoutRequirementDialog
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        requirement={
          esewaCheckoutRequirement() ?? {
            title: 'Sandbox checkout is not connected',
            message:
              'This is the design preview. Open the API-connected Kheldim app to reserve your selected hours and test eSewa payment.',
          }
        }
        details={[
          venue.data?.name ?? 'Venue',
          `${court.name} · ${court.format}`,
          bookingDateLabel(state.date, now),
          `${groupedTimeRanges(selected.map((s) => s.hour))} · ${durationLabel(minutes)}`,
        ]}
        court={totals.court}
        gear={totals.gear}
        total={totals.total}
        advance={totals.advance}
        remaining={totals.remaining}
      />
      <ChoiceSheet
        title="Choose booking date"
        visible={dateOpen}
        options={Array.from({ length: 14 }, (_, i) => ({
          id: dateAfter(i),
          label: bookingDateLabel(dateAfter(i), now),
        }))}
        selected={state.date}
        onSelect={(date) => {
          setPreviewed(false);
          dispatch({ type: 'date', date });
        }}
        onClose={() => setDateOpen(false)}
      />
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  screen: { flex: 1, minHeight: 0, backgroundColor: c.white },
  header: {
    minHeight: 48,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F3F5',
  },
  control: { alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  iconControl: { minWidth: 44, minHeight: 44 },
  body: { flex: 1, minHeight: 0 },
  desktopBody: { flexDirection: 'row', gap: 20, padding: 20, alignItems: 'flex-start' },
  main: { flex: 1, minHeight: 0, minWidth: 0, alignSelf: 'stretch' },
  bookingTop: { gap: 4, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 4 },
  venue: { padding: 8, borderRadius: 12, borderColor: c.border },
  photo: { width: 60, height: 56, borderRadius: 8 },
  amenity: { fontSize: 10, lineHeight: 15, color: c.muted },
  court: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: '#F3F5F7',
    borderRadius: 9,
  },
  picker: {
    flex: 1,
    flexDirection: 'row',
    minHeight: 44,
    paddingHorizontal: 8,
    gap: 6,
    borderWidth: 1,
    borderColor: c.border,
  },
  duration: {
    minHeight: 44,
    maxWidth: '42%',
    paddingHorizontal: 9,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#F3F5F7',
  },
  scroll: { flex: 1, minHeight: 0, minWidth: 0 },
  content: { gap: 6, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 12 },
  heading: { fontSize: 17, lineHeight: 24 },
  caption: { fontSize: 11, lineHeight: 16, color: c.muted },
  legend: { fontSize: 10, lineHeight: 16, color: c.muted },
  swatch: { width: 10, height: 10, borderWidth: 1, borderColor: '#CBD5DF', borderRadius: 3 },
  small: { fontSize: 12, lineHeight: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  slot: {
    width: '32.4%',
    minHeight: 48,
    paddingVertical: 5,
    paddingHorizontal: 2,
    gap: 1,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    backgroundColor: c.white,
  },
  slotTime: { fontSize: 12, lineHeight: 17, textAlign: 'center' },
  slotPrice: { fontSize: 12, lineHeight: 17, color: c.muted },
  unavailable: { backgroundColor: '#F1F4F7', borderColor: '#F1F4F7' },
  summary: {
    minHeight: 36,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 6,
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
  gearToggle: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 44,
    borderWidth: 1,
    borderColor: c.border,
  },
  quantity: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: '#F8FAF7',
  },
  payment: {
    flexShrink: 0,
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    gap: 4,
    borderTopWidth: 1,
    borderColor: '#DFE7DA',
    backgroundColor: '#F8FCF4',
  },
  sidePayment: { width: 320, borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
  billRow: { justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  totalLabel: { fontSize: 16, lineHeight: 22 },
  amount: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 9,
    backgroundColor: c.white,
  },
  amountValue: { fontSize: 18, lineHeight: 24 },
  checkout: {
    minHeight: 48,
    backgroundColor: p.lime,
    borderRadius: 10,
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
});
