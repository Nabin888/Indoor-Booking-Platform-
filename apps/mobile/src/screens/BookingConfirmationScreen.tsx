import React, { useRef, useState, type ReactNode } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import QRCode from 'react-native-qrcode-svg';
import { colors as c, playSpot as p } from '@kheldim/design-tokens';
import type { Booking, Sport, Venue } from '@kheldim/domain';
import { router } from 'expo-router';
import { Card, Icon, Page, Row, State, Text } from '../components/ui';
import { BookingCelebration } from '../components/BookingCelebration';
import { venueSource } from '../lib/images';
import { formatNpr } from '../lib/court-prototype';
import {
  confirmedCourt,
  bookingTimeSummary,
  confirmedDate,
  confirmedDuration,
  directionsUrl,
  isConfirmedBooking,
  neutralBookingMessage,
  passFileName,
  passSvg,
  publicBookingSummary,
  recordedPercent,
  venueAddress,
} from '../lib/booking-confirmation';
import { downloadPass, shareBooking } from '../lib/confirmation-actions';

function Action({
  label,
  onPress,
  children,
  style,
  disabled = false,
  testID,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  testID?: string;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      style={({ pressed }) => [
        styles.action,
        style,
        pressed && { opacity: 0.8 },
        disabled && { opacity: 0.45 },
        focus && { outlineWidth: 2, outlineOffset: 2, outlineColor: c.greenDark },
      ]}
    >
      {children}
    </Pressable>
  );
}
function Detail({
  icon,
  label,
  value,
  extra,
  testID,
}: {
  icon: string;
  label: string;
  value: string;
  extra?: string;
  testID?: string;
}) {
  return (
    <View style={styles.detail}>
      <Icon name={icon} size={20} />
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={styles.caption}>{label}</Text>
        <Text testID={testID} weight="bold" style={styles.detailValue}>
          {value}
        </Text>
        {extra && <Text style={styles.caption}>{extra}</Text>}
      </View>
    </View>
  );
}
export default function BookingConfirmationScreen({
  booking,
  venue,
  sports = [],
  loading = false,
  error,
  onRetry,
  demo = false,
  celebrate = false,
  detail = false,
  onViewBooking,
}: {
  booking?: Booking;
  venue?: Venue;
  sports?: Sport[];
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  demo?: boolean;
  celebrate?: boolean;
  detail?: boolean;
  onViewBooking?: () => void;
}) {
  const [notice, setNotice] = useState('');
  const [copyOpen, setCopyOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const qr = useRef<{ toDataURL: (callback: (data: string) => void) => void } | null>(null);
  const confirmed = !loading && !error && isConfirmedBooking(booking);
  const b = booking;
  const neutral = neutralBookingMessage(b);
  const address = venueAddress(venue);
  const directions = directionsUrl(venue);
  const court = b ? confirmedCourt(b, venue, sports) : null;
  const shareText = b && confirmed ? publicBookingSummary(b, venue, demo) : '';
  const share = async () => {
    const result = await shareBooking(shareText);
    if (result === 'copied')
      setNotice('Booking summary copied. Entry credentials are kept private.');
    if (result === 'copy') setCopyOpen(true);
  };
  const download = async () => {
    if (!b || !confirmed || downloading) return;
    setDownloading(true);
    try {
      let png: string | undefined;
      if (!demo && b.qrToken) {
        if (!qr.current) throw new Error('The entry pass is still loading. Please try again.');
        png = await new Promise<string>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error('Pass export timed out. Please try again.')),
            5000,
          );
          qr.current!.toDataURL((data) => {
            clearTimeout(timer);
            resolve(data);
          });
        });
      }
      const result = await downloadPass(passSvg(b, address, demo, png), passFileName(b, demo));
      if (result === 'saved')
        setNotice(
          demo
            ? 'Demo pass exported. Not valid for entry.'
            : 'Your private entry pass has been exported.',
        );
    } catch (e) {
      setNotice(
        e instanceof Error
          ? e.message
          : 'The pass could not be exported. You can show it here at the venue.',
      );
    } finally {
      setDownloading(false);
    }
  };
  return (
    <Page
      title={
        detail && confirmed ? 'My booking' : confirmed ? 'Booking confirmed' : 'Booking status'
      }
      back
      background={c.white}
      contentStyle={styles.content}
    >
      <View testID="confirmation-screen" style={styles.column}>
        {demo && (
          <Text testID="demo-confirmation" style={styles.demo}>
            DEMO PREVIEW · No payment made · Not valid for entry
          </Text>
        )}
        {!confirmed || !b ? (
          <View testID="neutral-booking" style={{ gap: 16 }}>
            {loading || error ? (
              <State loading={loading} error={error} onRetry={onRetry} />
            ) : (
              <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
                <Icon name="information-circle-outline" size={40} color={c.muted} />
                <Text weight="bold" style={{ fontSize: 19, textAlign: 'center' }}>
                  {neutral.title}
                </Text>
                <Text style={[styles.secondary, { textAlign: 'center' }]}>{neutral.message}</Text>
              </Card>
            )}
            <Action
              label="Go to My Bookings"
              onPress={() => router.replace('/bookings')}
              style={styles.primary}
            >
              <Text weight="bold">Go to My Bookings</Text>
              <Icon name="arrow-forward" size={19} />
            </Action>
          </View>
        ) : (
          <>
            {!detail && (
              <BookingCelebration
                bookingId={`${demo ? 'preview:' : ''}${b.id}`}
                animate={celebrate}
              />
            )}
            <View testID="booking-pass" style={styles.ticket}>
              <Row style={styles.venueRow}>
                <Image
                  loading="eager"
                  source={venueSource(b.venueId, b.venueImage)}
                  accessibilityLabel={`${b.venueName} court`}
                  contentFit="cover"
                  style={styles.photo}
                />
                <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text weight="bold" style={styles.venueName}>
                    {b.venueName}
                  </Text>
                  <Row style={{ gap: 4, alignItems: 'flex-start' }}>
                    <Icon name="location-outline" size={14} color={c.muted} />
                    <Text style={[styles.secondary, { flex: 1 }]}>
                      {address || 'Venue address unavailable'}
                    </Text>
                  </Row>
                </View>
              </Row>
              <View style={styles.details}>
                <Detail
                  icon="football-outline"
                  label="Court"
                  value={[court!.name, court!.sport].filter(Boolean).join(' · ')}
                  extra={court!.format}
                  testID="pass-court"
                />
                <Detail
                  icon="time-outline"
                  label="Time"
                  value={bookingTimeSummary(b)}
                  testID="pass-time"
                />
                <Detail
                  icon="calendar-outline"
                  label="Date"
                  value={confirmedDate(b.startsAt)}
                  testID="pass-date"
                />
                <Detail
                  icon="hourglass-outline"
                  label="Duration"
                  value={confirmedDuration(b)}
                  testID="pass-duration"
                />
              </View>
              <View style={styles.divider} />
              <View style={styles.entry}>
                <View style={styles.qr}>
                  {!demo && b.qrToken ? (
                    <View
                      accessibilityRole="image"
                      accessibilityLabel="Private booking entry QR code"
                    >
                      <QRCode
                        value={b.qrToken}
                        size={80}
                        quietZone={4}
                        color={c.ink}
                        backgroundColor={c.white}
                        getRef={(ref) => {
                          qr.current = ref;
                        }}
                      />
                    </View>
                  ) : (
                    <View testID="qr-placeholder" style={styles.placeholder}>
                      <Icon name="qr-code-outline" size={32} color={c.muted} />
                      <Text
                        style={{ fontSize: 9, lineHeight: 13, textAlign: 'center', color: c.muted }}
                      >
                        {demo ? 'DEMO\nNO ENTRY' : 'QR unavailable'}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <Text style={styles.caption}>Your entry pass</Text>
                  <Text
                    testID="booking-reference"
                    weight="bold"
                    selectable
                    style={styles.reference}
                  >
                    {b.code}
                  </Text>
                  <Text style={styles.secondary}>
                    {demo ? 'Demo pass · Not valid for entry.' : 'Show this at the venue.'}
                  </Text>
                </View>
                <Action
                  label={
                    downloading
                      ? 'Exporting pass'
                      : demo
                        ? 'Download demo pass'
                        : 'Download booking pass'
                  }
                  disabled={downloading}
                  onPress={() => void download()}
                  style={styles.download}
                >
                  <Icon name="download-outline" size={23} />
                </Action>
              </View>
            </View>
            <Card style={styles.payment}>
              <Row style={{ alignItems: 'stretch', gap: 12 }}>
                <View style={styles.paymentPart}>
                  <Row style={{ gap: 5 }}>
                    <Icon name="wallet-outline" size={17} color={c.greenDark} />
                    <Text style={styles.secondary}>
                      {b.source === 'WALK_IN' ? 'Paid at venue' : 'Paid · eSewa'}
                    </Text>
                  </Row>
                  <Text testID="recorded-paid" weight="bold" style={styles.amount}>
                    {formatNpr(b.advance)}
                  </Text>
                  <Text testID="advance-percent" style={styles.caption}>
                    {recordedPercent(b.advance, b.total)} advance
                  </Text>
                </View>
                <View style={{ width: 1, backgroundColor: c.border }} />
                <View style={styles.paymentPart}>
                  <Row style={{ gap: 5 }}>
                    <Icon name="receipt-outline" size={17} color={c.muted} />
                    <Text style={styles.secondary}>Due at venue</Text>
                  </Row>
                  <Text testID="recorded-remaining" weight="bold" style={styles.amount}>
                    {formatNpr(b.remaining)}
                  </Text>
                  <Text style={styles.caption}>
                    {recordedPercent(b.remaining, b.total)} remaining
                  </Text>
                </View>
              </Row>
              <Row style={styles.total}>
                <Text style={styles.secondary}>Booking total</Text>
                <Text testID="recorded-total" weight="bold" style={{ fontSize: 16 }}>
                  {formatNpr(b.total)}
                </Text>
              </Row>
            </Card>
            <Action
              label={detail ? 'Back to My Bookings' : 'View my booking'}
              onPress={() =>
                detail
                  ? router.replace('/bookings')
                  : onViewBooking
                    ? onViewBooking()
                    : router.replace({
                        pathname: '/booking/[id]',
                        params: { id: b.id, view: 'pass' },
                      })
              }
              style={styles.primary}
            >
              <Text weight="bold" style={{ fontSize: 16 }}>
                {detail ? 'Back to My Bookings' : 'View my booking'}
              </Text>
              <Icon name="chevron-forward" size={20} />
            </Action>
            <Row style={{ gap: 8, alignItems: 'stretch' }}>
              <Action
                label="Get directions"
                disabled={!directions}
                onPress={() => {
                  if (directions)
                    void Linking.openURL(directions).catch(() =>
                      setNotice(
                        'Maps could not be opened. Please use the venue address shown on your pass.',
                      ),
                    );
                }}
                style={styles.secondaryAction}
              >
                <Icon name="location-outline" size={19} />
                <Text weight="medium" style={styles.actionText}>
                  Get directions
                </Text>
              </Action>
              <Action
                label="Share booking"
                onPress={() => void share()}
                style={styles.secondaryAction}
              >
                <Icon name="share-social-outline" size={19} />
                <Text weight="medium" style={styles.actionText}>
                  Share booking
                </Text>
              </Action>
            </Row>
            {!directions && (
              <Text style={styles.caption}>
                Directions will be available when the venue address is loaded.
              </Text>
            )}
            {!!notice && (
              <Text
                testID="confirmation-notice"
                accessibilityLiveRegion="polite"
                style={styles.notice}
              >
                {notice}
              </Text>
            )}
          </>
        )}
      </View>
      <Modal
        transparent
        visible={copyOpen}
        animationType="fade"
        onRequestClose={() => setCopyOpen(false)}
      >
        <SafeAreaView style={styles.modal}>
          <Card style={{ width: '100%', maxWidth: 400, gap: 16 }}>
            <Text weight="bold" style={{ fontSize: 18 }}>
              Copy booking summary
            </Text>
            <Text style={styles.secondary}>Select the text below to copy and share.</Text>
            <Text testID="copy-summary" selectable>
              {shareText}
            </Text>
            <Action label="Close sharing" onPress={() => setCopyOpen(false)} style={styles.primary}>
              <Text weight="bold">Done</Text>
            </Action>
          </Card>
        </SafeAreaView>
      </Modal>
    </Page>
  );
}
const styles = StyleSheet.create({
  content: { padding: 14, paddingBottom: 28, alignItems: 'center' },
  column: { width: '100%', maxWidth: 600, gap: 12 },
  action: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 9,
  },
  primary: { minHeight: 48, backgroundColor: p.lime },
  secondaryAction: {
    flex: 1,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.white,
    flexWrap: 'wrap',
  },
  actionText: { fontSize: 12, lineHeight: 18 },
  ticket: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 18,
    backgroundColor: c.white,
    padding: 12,
    gap: 12,
  },
  venueRow: { gap: 10, alignItems: 'center' },
  photo: { width: 70, height: 64, borderRadius: 10 },
  venueName: { fontSize: 16, lineHeight: 22, letterSpacing: -0.3 },
  secondary: { color: '#596579', fontSize: 12, lineHeight: 18 },
  caption: { color: '#64748B', fontSize: 11, lineHeight: 16 },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    borderTopWidth: 1,
    borderColor: c.border,
    paddingTop: 12,
  },
  detail: { width: '47%', flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  detailValue: { fontSize: 13, lineHeight: 19 },
  divider: {
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CDD6DF',
    marginHorizontal: -12,
  },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  qr: {
    minWidth: 84,
    minHeight: 84,
    padding: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#EDF0F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    width: 76,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: '#F6F8FA',
    borderRadius: 8,
  },
  reference: { fontSize: 13, lineHeight: 20 },
  download: { backgroundColor: '#F3F5F7', width: 44, height: 44 },
  payment: { padding: 12, gap: 10, borderColor: c.border },
  paymentPart: { flex: 1, minWidth: 0, gap: 2 },
  amount: { fontSize: 20, lineHeight: 28, letterSpacing: -0.3 },
  total: {
    borderTopWidth: 1,
    borderColor: c.border,
    paddingTop: 8,
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  demo: {
    fontSize: 10,
    lineHeight: 15,
    color: c.greenDark,
    textAlign: 'center',
    backgroundColor: p.pale,
    padding: 6,
    borderRadius: 6,
  },
  notice: {
    fontSize: 12,
    lineHeight: 18,
    color: c.greenDark,
    backgroundColor: '#F1F8ED',
    padding: 10,
    borderRadius: 8,
  },
  modal: {
    flex: 1,
    backgroundColor: '#0F172A66',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
});
