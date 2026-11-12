import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { money } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Button, Icon, Page, State, Text } from '../components/ui';
import { BillSummary, ProductThumb, StoreSection } from '../components/StoreParts';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';
import { cartLines, cartTotals, needsSize } from '../lib/store-checkout';

export default function Cart() {
  const query = useQuery({ queryKey: ['products'], queryFn: gateway.products });
  const cart = useApp((s) => s.cart);
  const sizes = useApp((s) => s.cartSizes);
  const add = useApp((s) => s.addCart);
  const remove = useApp((s) => s.removeCart);
  const deleteLine = useApp((s) => s.deleteCartLine);
  const setSize = useApp((s) => s.setCartSize);
  const lines = cartLines(query.data ?? [], cart, sizes);
  const totals = cartTotals(lines);
  const missingSize = lines.some((line) => !line.size);

  return (
    <Page
      title="My Cart"
      back
      background={p.white}
      footer={
        lines.length > 0 && (
          <>
            {missingSize && (
              <Text accessibilityRole="alert" style={styles.warning}>
                Choose a size for every item to continue.
              </Text>
            )}
            <View style={styles.footerRow}>
              <View>
                <Text style={styles.footerHint}>Total to pay</Text>
                <Text weight="bold" style={styles.footerTotal}>
                  {money(totals.total)}
                </Text>
              </View>
              <Button
                title="Checkout"
                icon="arrow-forward"
                disabled={missingSize}
                onPress={() => router.push('/checkout')}
                style={{ flex: 1, minHeight: 50 }}
              />
            </View>
          </>
        )
      }
    >
      {query.isPending || query.error ? (
        <State loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      ) : !lines.length ? (
        <View style={styles.empty}>
          <View style={styles.emptyIcon}>
            <Icon name="cart-outline" size={38} color={p.ink} />
          </View>
          <Text weight="bold" style={styles.emptyTitle}>
            Your cart is empty
          </Text>
          <Text style={styles.emptyText}>Add boots, gloves and match essentials from the store.</Text>
          <Button title="Browse gear" onPress={() => router.replace('/store')} />
        </View>
      ) : (
        <>
          <StoreSection
            title={`Items in cart (${totals.count})`}
            action={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add more gear"
                onPress={() => router.navigate('/store')}
                hitSlop={8}
              >
                <Text weight="bold" style={styles.link}>
                  + Add more
                </Text>
              </Pressable>
            }
          >
            {lines.map(({ product, quantity, size }, index) => (
              <View
                key={product.id}
                testID={`cart-line-${product.id}`}
                style={[styles.line, index > 0 && styles.lineDivider]}
              >
                <ProductThumb icon={product.icon} image={product.image} category={product.category} />
                <View style={styles.lineBody}>
                  <View style={styles.lineTop}>
                    <View style={{ flex: 1 }}>
                      <Text weight="bold" style={styles.category}>
                        {product.category}
                      </Text>
                      <Text weight="bold" numberOfLines={2} style={styles.name}>
                        {product.name}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${product.name} from cart`}
                      onPress={() => deleteLine(product.id)}
                      hitSlop={8}
                      style={styles.trash}
                    >
                      <Icon name="trash-outline" size={17} color={c.danger} />
                    </Pressable>
                  </View>
                  {needsSize(product) ? (
                    <View style={styles.sizes}>
                      {product.sizes.map((value) => {
                        const selected = size === value;
                        return (
                          <Pressable
                            key={value}
                            accessibilityRole="button"
                            accessibilityLabel={`${product.name} size ${value}`}
                            accessibilityState={{ selected }}
                            onPress={() => setSize(product.id, value)}
                            style={[styles.size, selected && styles.sizeSelected]}
                          >
                            <Text weight={selected ? 'bold' : 'medium'} style={styles.sizeText}>
                              {value}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : (
                    <Text style={styles.meta}>{size}</Text>
                  )}
                  {needsSize(product) && !size && (
                    <Text style={styles.sizeHint}>Select a size</Text>
                  )}
                  <View style={styles.lineBottom}>
                    <View>
                      <Text weight="bold" style={styles.price}>
                        {money(product.price * quantity)}
                      </Text>
                      {quantity > 1 && (
                        <Text style={styles.meta}>{money(product.price)} each</Text>
                      )}
                    </View>
                    <View style={styles.stepper}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Decrease ${product.name} quantity`}
                        onPress={() => remove(product.id)}
                        style={styles.stepButton}
                      >
                        <Icon name="remove" size={16} color={p.ink} />
                      </Pressable>
                      <Text weight="bold" style={styles.quantity}>
                        {quantity}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Increase ${product.name} quantity`}
                        disabled={quantity >= 10}
                        onPress={() => add(product.id)}
                        style={[styles.stepButton, styles.stepAdd, quantity >= 10 && { opacity: 0.4 }]}
                      >
                        <Icon name="add" size={16} color={p.ink} />
                      </Pressable>
                    </View>
                  </View>
                </View>
              </View>
            ))}
          </StoreSection>
          <StoreSection title="Bill summary">
            <BillSummary {...totals} />
          </StoreSection>
          <View style={styles.trust}>
            <Icon name="shield-checkmark-outline" size={18} color={c.green} />
            <Text style={styles.trustText}>
              Cash on Delivery and eSewa wallet available at checkout.
            </Text>
          </View>
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  footerHint: { fontSize: 11, lineHeight: 15, color: c.muted },
  footerTotal: { fontSize: 19, lineHeight: 25, color: p.ink },
  warning: { fontSize: 12, lineHeight: 17, color: c.danger },
  empty: { alignItems: 'center', gap: 12, paddingVertical: 48, paddingHorizontal: 16 },
  emptyIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: p.pale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 18, lineHeight: 24, color: p.ink },
  emptyText: { fontSize: 13, lineHeight: 19, color: c.muted, textAlign: 'center' },
  link: { fontSize: 12, lineHeight: 16, color: c.green },
  line: { flexDirection: 'row', gap: 12 },
  lineDivider: { borderTopWidth: 1, borderTopColor: p.line, paddingTop: 12 },
  lineBody: { flex: 1, gap: 6 },
  lineTop: { flexDirection: 'row', gap: 8 },
  category: { fontSize: 9, lineHeight: 12, letterSpacing: 0.8, color: c.muted },
  name: { fontSize: 13, lineHeight: 18, color: p.ink },
  trash: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: c.dangerPale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizes: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  size: {
    minWidth: 30,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeSelected: { backgroundColor: p.lime, borderColor: p.lime },
  sizeText: { fontSize: 10, lineHeight: 14, color: p.ink },
  sizeHint: { fontSize: 11, lineHeight: 15, color: c.amber },
  meta: { fontSize: 11, lineHeight: 15, color: c.muted },
  lineBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  price: { fontSize: 15, lineHeight: 20, color: p.ink },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    padding: 2,
    gap: 4,
  },
  stepButton: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepAdd: { backgroundColor: p.lime },
  quantity: { minWidth: 18, textAlign: 'center', fontSize: 14, lineHeight: 18, color: p.ink },
  trust: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: c.successPale,
  },
  trustText: { flex: 1, fontSize: 12, lineHeight: 17, color: c.greenDark },
});
