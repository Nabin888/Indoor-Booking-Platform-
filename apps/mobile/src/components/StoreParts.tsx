import React, { type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { money } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, Text } from './ui';
import { FREE_DELIVERY_FROM } from '../lib/store-checkout';

export function ProductThumb({
  icon,
  image,
  category,
  size = 72,
}: {
  icon: string;
  image?: string;
  category: string;
  size?: number;
}) {
  return (
    <View style={[styles.thumb, { width: size, height: size }]}>
      {image ? (
        <Image
          loading="eager"
          source={{ uri: image }}
          contentFit="cover"
          accessible={false}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <Icon
          name={icon}
          size={size * 0.5}
          color={category === 'TEAMWEAR' ? '#C2283F' : '#1F3A2A'}
        />
      )}
    </View>
  );
}

export function StoreSection({
  step,
  title,
  action,
  children,
}: PropsWithChildren<{ step?: number; title: string; action?: React.ReactNode }>) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        {step != null && (
          <View style={styles.step}>
            <Text weight="bold" style={styles.stepText}>
              {step}
            </Text>
          </View>
        )}
        <Text weight="bold" style={styles.sectionTitle}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function BillSummary({
  count,
  subtotal,
  savings,
  delivery,
  total,
}: {
  count: number;
  subtotal: number;
  savings: number;
  delivery: number;
  total: number;
}) {
  return (
    <View style={styles.bill}>
      <BillRow label={`Subtotal (${count} ${count === 1 ? 'item' : 'items'})`} value={money(subtotal)} />
      {savings > 0 && <BillRow label="You save" value={`− ${money(savings)}`} tone="green" />}
      <BillRow
        label="Delivery"
        value={delivery ? money(delivery) : 'FREE'}
        tone={delivery ? undefined : 'green'}
      />
      {delivery > 0 && (
        <Text style={styles.billHint}>
          Add {money(FREE_DELIVERY_FROM - subtotal)} more for free delivery.
        </Text>
      )}
      <View style={styles.divider} />
      <View style={styles.billRow}>
        <Text weight="bold" style={styles.totalLabel}>
          Total
        </Text>
        <Text weight="bold" style={styles.totalValue}>
          {money(total)}
        </Text>
      </View>
    </View>
  );
}

function BillRow({ label, value, tone }: { label: string; value: string; tone?: 'green' }) {
  return (
    <View style={styles.billRow}>
      <Text style={styles.billLabel}>{label}</Text>
      <Text weight="medium" style={[styles.billValue, tone === 'green' && { color: c.green }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  thumb: {
    borderRadius: 12,
    backgroundColor: '#F1F3EE',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  section: {
    backgroundColor: c.white,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: p.line,
    padding: 14,
    gap: 12,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 12, lineHeight: 16, color: p.ink },
  sectionTitle: { flex: 1, fontSize: 15, lineHeight: 21, color: p.ink },
  bill: { gap: 8 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  billLabel: { fontSize: 13, lineHeight: 18, color: c.muted },
  billValue: { fontSize: 13, lineHeight: 18, color: p.ink },
  billHint: { fontSize: 11, lineHeight: 15, color: c.amber },
  divider: { height: 1, backgroundColor: p.line, marginVertical: 2 },
  totalLabel: { fontSize: 15, lineHeight: 21, color: p.ink },
  totalValue: { fontSize: 18, lineHeight: 24, color: p.ink },
});
