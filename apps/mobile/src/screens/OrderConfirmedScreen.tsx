import React from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { money } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Button, Icon, Page, State, Text } from '../components/ui';
import { BillSummary, ProductThumb, StoreSection } from '../components/StoreParts';
import { useApp } from '../lib/state';
import { STORE_ORDERS_LIVE } from '../lib/store-checkout';

export default function OrderConfirmed() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const order = useApp((s) => s.orders.find((o) => o.id === id));

  if (!order)
    return (
      <Page title="Order" back background={p.white}>
        <State empty="We couldn’t find this order on this device." />
        <Button title="Back to store" onPress={() => router.replace('/store')} />
      </Page>
    );

  const count = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const placed = new Date(order.createdAt).toLocaleString('en-NP', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const firstName = order.billing.name.split(' ')[0];

  return (
    <Page
      title="Order confirmed"
      background={p.white}
      footer={
        <View style={styles.footer}>
          <Button
            title="Back to Home"
            variant="outline"
            onPress={() => router.replace('/')}
            style={{ flex: 1 }}
          />
          <Button
            title="Continue Shopping"
            onPress={() => router.replace('/store')}
            style={{ flex: 1.3 }}
          />
        </View>
      }
    >
      <View testID="order-confirmed" style={styles.hero}>
        <View style={styles.ring}>
          <View style={styles.check}>
            <Icon name="checkmark" size={44} color={p.ink} />
          </View>
        </View>
        <Text weight="bold" style={styles.title}>
          Order Confirmed!
        </Text>
        <Text style={styles.subtitle}>
          Thank you, {firstName}. Your gear order has been placed
          {order.payment === 'COD' ? ' for cash on delivery.' : ' and paid.'}
        </Text>
        <View style={styles.codeBox}>
          <View>
            <Text style={styles.meta}>Order ID</Text>
            <Text weight="bold" style={styles.code}>
              {order.code}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.meta}>Placed on</Text>
            <Text weight="medium" style={styles.placed}>
              {placed}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.timeline}>
        {[
          { label: 'Order placed', done: true },
          { label: 'Confirmation call', done: false },
          { label: 'Out for delivery', done: false },
          { label: 'Delivered', done: false },
        ].map((stage, index, all) => (
          <View key={stage.label} style={styles.stage}>
            <View style={styles.stageTrack}>
              <View style={[styles.stageDot, stage.done && styles.stageDone]}>
                {stage.done && <Icon name="checkmark" size={12} color={p.ink} />}
              </View>
              {index < all.length - 1 && <View style={styles.stageLine} />}
            </View>
            <Text weight={stage.done ? 'bold' : 'regular'} style={styles.stageText}>
              {stage.label}
            </Text>
          </View>
        ))}
      </View>

      <StoreSection title={`Items (${count})`}>
        {order.items.map((item) => (
          <View key={item.productId} style={styles.line}>
            <ProductThumb icon={item.icon} image={item.image} category={item.category} size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="bold" numberOfLines={1} style={styles.name}>
                {item.name}
              </Text>
              <Text style={styles.meta}>
                {[item.size, `Qty ${item.quantity}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text weight="bold" style={styles.name}>
              {money(item.price * item.quantity)}
            </Text>
          </View>
        ))}
      </StoreSection>

      <StoreSection title="Delivery to">
        <View style={styles.infoRow}>
          <Icon name="person-outline" size={18} color={c.muted} />
          <Text style={styles.info}>
            {order.billing.name} · {order.billing.phone}
          </Text>
        </View>
        <View style={styles.infoRow}>
          <Icon name="location-outline" size={18} color={c.muted} />
          <Text style={styles.info}>
            {[order.billing.address, order.billing.landmark, order.billing.area]
              .filter(Boolean)
              .join(', ')}
          </Text>
        </View>
        {!!order.billing.note && (
          <View style={styles.infoRow}>
            <Icon name="chatbox-ellipses-outline" size={18} color={c.muted} />
            <Text style={styles.info}>{order.billing.note}</Text>
          </View>
        )}
      </StoreSection>

      <StoreSection title="Payment">
        <View style={styles.payment}>
          <View
            style={[
              styles.payMark,
              { backgroundColor: order.payment === 'COD' ? p.pale : '#60BB46' },
            ]}
          >
            {order.payment === 'COD' ? (
              <Icon name="cash-outline" size={20} color={c.greenDark} />
            ) : (
              <Text weight="bold" style={styles.esewaMark}>
                e
              </Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text weight="bold" style={styles.name}>
              {order.payment === 'COD' ? 'Cash on Delivery' : 'eSewa Wallet'}
            </Text>
            <Text style={styles.meta}>
              {order.payment === 'COD'
                ? `Pay ${money(order.total)} when your order arrives`
                : 'Demo payment · no money was charged'}
            </Text>
          </View>
          <View
            style={[
              styles.status,
              { backgroundColor: order.payment === 'COD' ? '#FFF3D8' : c.successPale },
            ]}
          >
            <Text
              weight="bold"
              style={[
                styles.statusText,
                { color: order.payment === 'COD' ? c.amber : c.greenDark },
              ]}
            >
              {order.payment === 'COD' ? 'To pay' : 'Paid'}
            </Text>
          </View>
        </View>
        <View style={styles.divider} />
        <BillSummary
          count={count}
          subtotal={order.subtotal}
          savings={0}
          delivery={order.delivery}
          total={order.total}
        />
      </StoreSection>

      {!STORE_ORDERS_LIVE && (
        <View style={styles.preview}>
          <Icon name="information-circle-outline" size={18} color={c.amber} />
          <Text style={styles.previewText}>
            Preview order · saved on this device only. Store orders are not yet sent to Kheldim, so
            nothing will be delivered.
          </Text>
        </View>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  footer: { flexDirection: 'row', gap: 10 },
  hero: { alignItems: 'center', gap: 8, paddingTop: 8 },
  ring: {
    width: 104,
    height: 104,
    borderRadius: 52,
    backgroundColor: p.pale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  check: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 24, lineHeight: 31, letterSpacing: -0.6, color: p.ink, marginTop: 4 },
  subtitle: { fontSize: 13, lineHeight: 19, color: c.muted, textAlign: 'center', maxWidth: 300 },
  codeBox: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#9BC414',
    backgroundColor: '#FBFEF0',
  },
  code: { fontSize: 18, lineHeight: 24, letterSpacing: 1, color: p.ink },
  placed: { fontSize: 12, lineHeight: 17, color: p.ink },
  meta: { fontSize: 11, lineHeight: 15, color: c.muted },
  timeline: { flexDirection: 'row', paddingHorizontal: 4 },
  stage: { flex: 1, gap: 6 },
  stageTrack: { flexDirection: 'row', alignItems: 'center' },
  stageDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: p.line,
    backgroundColor: c.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageDone: { borderColor: p.lime, backgroundColor: p.lime },
  stageLine: { flex: 1, height: 2, backgroundColor: p.line },
  stageText: { fontSize: 10, lineHeight: 14, color: p.ink, paddingRight: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { fontSize: 13, lineHeight: 18, color: p.ink },
  infoRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  info: { flex: 1, fontSize: 13, lineHeight: 19, color: p.ink },
  payment: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  payMark: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  esewaMark: { fontSize: 22, lineHeight: 26, color: c.white },
  status: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  statusText: { fontSize: 11, lineHeight: 15 },
  divider: { height: 1, backgroundColor: p.line },
  preview: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFF8E8',
  },
  previewText: { flex: 1, fontSize: 11, lineHeight: 16, color: '#7A5206' },
});
