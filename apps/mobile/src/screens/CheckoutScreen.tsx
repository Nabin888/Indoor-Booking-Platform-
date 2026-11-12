import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { money, normalizeNepalPhone } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Button, Icon, Input, Page, State, Text } from '../components/ui';
import { BillSummary, ProductThumb, StoreSection } from '../components/StoreParts';
import { DEMO, gateway } from '../lib/gateway';
import { useApp } from '../lib/state';
import {
  STORE_ORDERS_LIVE,
  cartLines,
  cartTotals,
  orderCode,
  validateBilling,
  type BillingDetails,
  type PaymentMethod,
} from '../lib/store-checkout';

export default function Checkout() {
  const query = useQuery({ queryKey: ['products'], queryFn: gateway.products });
  const cart = useApp((s) => s.cart);
  const sizes = useApp((s) => s.cartSizes);
  const user = useApp((s) => s.user);
  const placeOrder = useApp((s) => s.placeOrder);
  const [billing, setBilling] = useState<BillingDetails>({
    name: user?.name && user.name !== 'Kheldim player' ? user.name : '',
    phone: user?.phone.replace(/^\+977/, '') ?? '',
    area: '',
    address: '',
    landmark: '',
    note: '',
  });
  const [payment, setPayment] = useState<PaymentMethod>('COD');
  const [showErrors, setShowErrors] = useState(false);
  const [notice, setNotice] = useState('');
  const [placing, setPlacing] = useState(false);
  const lines = cartLines(query.data ?? [], cart, sizes);
  const totals = cartTotals(lines);
  const errors = validateBilling(billing);
  const visible = showErrors ? errors : {};
  const update = (key: keyof BillingDetails) => (value: string) => {
    setBilling((b) => ({ ...b, [key]: value }));
    setNotice('');
  };

  const submit = async () => {
    setShowErrors(true);
    if (Object.keys(errors).length) {
      setNotice('Please complete your billing details above.');
      return;
    }
    if (lines.some((line) => !line.size)) {
      router.replace('/cart');
      return;
    }
    if (payment === 'ESEWA' && !DEMO) {
      setNotice(
        'eSewa wallet payments for store orders are not enabled yet. Choose Cash on Delivery to place your order.',
      );
      return;
    }
    setPlacing(true);
    // The eSewa option is a labelled simulation until the store payment integration is configured.
    if (payment === 'ESEWA') await new Promise((resolve) => setTimeout(resolve, 1200));
    const id = Crypto.randomUUID();
    placeOrder({
      id,
      code: orderCode(),
      createdAt: new Date().toISOString(),
      items: lines.map(({ product, quantity, size }) => ({
        productId: product.id,
        name: product.name,
        category: product.category,
        icon: product.icon,
        image: product.image,
        price: product.price,
        quantity,
        size,
      })),
      billing: {
        ...billing,
        name: billing.name.trim(),
        phone: normalizeNepalPhone(billing.phone),
        address: billing.address.trim(),
        landmark: billing.landmark.trim(),
        note: billing.note.trim(),
      },
      payment,
      paymentStatus: payment === 'COD' ? 'PAY_ON_DELIVERY' : 'DEMO_PAID',
      subtotal: totals.subtotal,
      delivery: totals.delivery,
      total: totals.total,
    });
    router.replace({ pathname: '/order/[id]', params: { id } });
  };

  if (query.isPending || query.error)
    return (
      <Page title="Checkout" back background={p.white}>
        <State loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      </Page>
    );
  if (!lines.length)
    return (
      <Page title="Checkout" back background={p.white}>
        <State empty="Your cart is empty. Add gear from the store to check out." />
        <Button title="Browse gear" onPress={() => router.replace('/store')} />
      </Page>
    );

  return (
    <Page
      title="Checkout"
      back
      background={p.white}
      footer={
        <>
          {!!notice && (
            <Text accessibilityRole="alert" style={styles.notice}>
              {notice}
            </Text>
          )}
          <Button
            title={
              payment === 'COD'
                ? `Place Order · ${money(totals.total)}`
                : `Pay ${money(totals.total)} with eSewa`
            }
            loading={placing}
            onPress={() => void submit()}
          />
        </>
      }
    >
      <View style={styles.steps}>
        {['Review', 'Billing', 'Payment'].map((label, index) => (
          <React.Fragment key={label}>
            {index > 0 && <View style={styles.stepLine} />}
            <View style={styles.stepItem}>
              <View style={styles.stepDot}>
                <Text weight="bold" style={styles.stepDotText}>
                  {index + 1}
                </Text>
              </View>
              <Text weight="medium" style={styles.stepLabel}>
                {label}
              </Text>
            </View>
          </React.Fragment>
        ))}
      </View>

      <StoreSection
        step={1}
        title="Review order"
        action={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit cart"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/cart'))}
            hitSlop={8}
          >
            <Text weight="bold" style={styles.link}>
              Edit
            </Text>
          </Pressable>
        }
      >
        {lines.map(({ product, quantity, size }) => (
          <View key={product.id} style={styles.reviewLine}>
            <ProductThumb
              icon={product.icon}
              image={product.image}
              category={product.category}
              size={52}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="bold" numberOfLines={1} style={styles.reviewName}>
                {product.name}
              </Text>
              <Text style={styles.meta}>
                {[size, `Qty ${quantity}`].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text weight="bold" style={styles.reviewPrice}>
              {money(product.price * quantity)}
            </Text>
          </View>
        ))}
      </StoreSection>

      <StoreSection step={2} title="Billing & delivery details">
        <Input
          label="Full name"
          placeholder="Receiver’s full name"
          autoComplete="name"
          value={billing.name}
          onChangeText={update('name')}
          error={visible.name}
        />
        <Input
          label="Mobile number"
          placeholder="98XXXXXXXX"
          keyboardType="phone-pad"
          autoComplete="tel"
          maxLength={14}
          value={billing.phone}
          onChangeText={update('phone')}
          error={visible.phone}
        />
        <Input
          label="City / District"
          placeholder="e.g. Pokhara, Kaski"
          autoComplete="postal-address-locality"
          value={billing.area}
          onChangeText={update('area')}
          error={visible.area}
        />
        <Input
          label="Street address / Tole"
          placeholder="e.g. Baneshwor-10, near Shantinagar Gate"
          autoComplete="street-address"
          value={billing.address}
          onChangeText={update('address')}
          error={visible.address}
        />
        <Input
          label="Landmark (optional)"
          placeholder="Nearby school, temple or shop"
          value={billing.landmark}
          onChangeText={update('landmark')}
        />
        <Input
          label="Note for delivery (optional)"
          placeholder="Best time to call, gate code…"
          value={billing.note}
          onChangeText={update('note')}
          multiline
          style={{ minHeight: 72, paddingTop: 12, textAlignVertical: 'top' }}
        />
      </StoreSection>

      <StoreSection step={3} title="Payment method">
        <PaymentOption
          selected={payment === 'COD'}
          onPress={() => {
            setPayment('COD');
            setNotice('');
          }}
          title="Cash on Delivery"
          detail="Pay in cash when your gear arrives."
          mark={
            <View style={[styles.mark, { backgroundColor: p.pale }]}>
              <Icon name="cash-outline" size={22} color={c.greenDark} />
            </View>
          }
        />
        <PaymentOption
          selected={payment === 'ESEWA'}
          onPress={() => {
            setPayment('ESEWA');
            setNotice('');
          }}
          title="eSewa Wallet"
          detail="Pay instantly from your eSewa balance."
          badge={DEMO ? 'Demo · no money charged' : 'Coming soon'}
          mark={
            <View style={[styles.mark, { backgroundColor: '#60BB46' }]}>
              <Text weight="bold" style={styles.esewaMark}>
                e
              </Text>
            </View>
          }
        />
      </StoreSection>

      <StoreSection title="Bill summary">
        <BillSummary {...totals} />
      </StoreSection>

      {!STORE_ORDERS_LIVE && (
        <View style={styles.preview}>
          <Icon name="information-circle-outline" size={18} color={c.amber} />
          <Text style={styles.previewText}>
            Store ordering is in preview. Orders are saved on this device and are not yet sent to
            Kheldim for delivery.
          </Text>
        </View>
      )}
    </Page>
  );
}

function PaymentOption({
  selected,
  onPress,
  title,
  detail,
  badge,
  mark,
}: {
  selected: boolean;
  onPress: () => void;
  title: string;
  detail: string;
  badge?: string;
  mark: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={title}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={[styles.option, selected && styles.optionSelected]}
    >
      {mark}
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold" style={styles.optionTitle}>
          {title}
        </Text>
        <Text style={styles.meta}>{detail}</Text>
        {!!badge && (
          <View style={styles.optionBadge}>
            <Text weight="medium" style={styles.optionBadgeText}>
              {badge}
            </Text>
          </View>
        )}
      </View>
      <View style={[styles.radio, selected && styles.radioSelected]}>
        {selected && <View style={styles.radioDot} />}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  notice: { fontSize: 12, lineHeight: 17, color: c.danger },
  steps: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 },
  stepItem: { alignItems: 'center', gap: 4 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotText: { fontSize: 12, lineHeight: 16, color: p.ink },
  stepLabel: { fontSize: 11, lineHeight: 15, color: p.ink },
  stepLine: { flex: 1, height: 2, backgroundColor: p.lime, marginBottom: 18, marginHorizontal: 6 },
  link: { fontSize: 12, lineHeight: 16, color: c.green },
  reviewLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewName: { fontSize: 13, lineHeight: 18, color: p.ink },
  reviewPrice: { fontSize: 13, lineHeight: 18, color: p.ink },
  meta: { fontSize: 11, lineHeight: 15, color: c.muted },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: p.line,
  },
  optionSelected: { borderColor: '#9BC414', backgroundColor: '#FBFEF0' },
  mark: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  esewaMark: { fontSize: 24, lineHeight: 28, color: c.white },
  optionTitle: { fontSize: 14, lineHeight: 19, color: p.ink },
  optionBadge: {
    alignSelf: 'flex-start',
    marginTop: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FFF3D8',
  },
  optionBadgeText: { fontSize: 10, lineHeight: 14, color: c.amber },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: c.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: p.ink },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: p.ink },
  preview: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FFF8E8',
  },
  previewText: { flex: 1, fontSize: 11, lineHeight: 16, color: '#7A5206' },
});
