import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { money, type Product } from '@kheldim/domain';
import { colors as c, playSpotHome as p } from '@kheldim/design-tokens';
import { Icon, State, Text, fontScaling } from '../components/ui';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';

const categories: Record<string, { label: string; icon: string }> = {
  FOOTWEAR: { label: 'Boots & Studs', icon: 'footsteps-outline' },
  GOALKEEPER: { label: 'GK Gloves', icon: 'hand-left-outline' },
  TEAMWEAR: { label: 'Teamwear', icon: 'shirt-outline' },
  PROTECTION: { label: 'Protection', icon: 'fitness-outline' },
  GUARD: { label: 'Shin Guards', icon: 'shield-outline' },
  EQUIPMENT: { label: 'Balls', icon: 'football-outline' },
  ESSENTIALS: { label: 'Essentials', icon: 'bag-handle-outline' },
};
const categoryLabel = (id: string) =>
  categories[id]?.label ?? id.charAt(0) + id.slice(1).toLowerCase();
const sorts = [
  { id: 'featured', label: 'Featured', detail: 'Our recommended order' },
  { id: 'popular', label: 'Most popular', detail: 'Highest rated first' },
  { id: 'low', label: 'Price: low to high' },
  { id: 'high', label: 'Price: high to low' },
];

export default function Store() {
  const query = useQuery({ queryKey: ['products'], queryFn: gateway.products });
  const cart = useApp((s) => s.cart);
  const sizes = useApp((s) => s.cartSizes);
  const add = useApp((s) => s.addCart);
  const setSize = useApp((s) => s.setCartSize);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('featured');
  const [sorting, setSorting] = useState(false);
  const products = query.data ?? [];
  const count = products.reduce((sum, item) => sum + (cart[item.id] ?? 0), 0);
  const total = products.reduce((sum, item) => sum + (cart[item.id] ?? 0) * item.price, 0);
  const term = search.trim().toLowerCase();
  const rows = products
    .filter(
      (item) =>
        (category === 'ALL' || item.category === category) &&
        (!term ||
          item.name.toLowerCase().includes(term) ||
          categoryLabel(item.category).toLowerCase().includes(term)),
    )
    .sort((a, b) =>
      sort === 'low'
        ? a.price - b.price
        : sort === 'high'
          ? b.price - a.price
          : sort === 'popular'
            ? (b.rating ?? 0) - (a.rating ?? 0)
            : 0,
    );
  const chips = ['ALL', ...new Set(products.map((item) => item.category))];
  const buy = (id: string) => {
    if (!cart[id]) add(id);
    router.push('/cart');
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView
        testID="kheldim-store"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.brand}>
            <View style={styles.brandMark}>
              <Svg width={24} height={24} viewBox="0 0 40 40">
                <Path
                  d="M9 7V33M31 7L9 25M19 17L32 33"
                  fill="none"
                  stroke={p.lime}
                  strokeWidth={4.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <Text weight="bold" style={styles.brandName}>
              Kheldim
            </Text>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View cart, ${count} items`}
              onPress={() => router.push('/cart')}
              style={styles.headerButton}
            >
              <Icon name="cart-outline" size={20} color={p.ink} />
              {count > 0 && (
                <View style={styles.badge}>
                  <Text weight="bold" style={styles.badgeText}>
                    {count}
                  </Text>
                </View>
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              onPress={() => router.push('/account/notifications')}
              style={styles.headerButton}
            >
              <Icon name="notifications-outline" size={20} color={p.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="My profile"
              onPress={() => router.push('/profile')}
              style={styles.headerButton}
            >
              <Icon name="person-outline" size={20} color={p.ink} />
            </Pressable>
          </View>
        </View>

        <View style={styles.searchRow}>
          <View style={styles.search}>
            <Icon name="search-outline" size={20} color={c.muted} />
            <TextInput
              {...fontScaling}
              accessibilityLabel="Search gear"
              placeholder="Search boots, jerseys, grip socks..."
              placeholderTextColor={c.muted}
              value={search}
              onChangeText={setSearch}
              style={styles.searchInput}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sort gear"
            onPress={() => setSorting(true)}
            style={styles.filter}
          >
            <Icon name="options-outline" size={22} color={c.white} />
          </Pressable>
        </View>

        <View style={styles.cartStrip}>
          <View style={styles.cartIcon}>
            <Icon name="bag-handle" size={20} color={p.ink} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.cartHint}>
              {count === 0
                ? 'Your cart is empty'
                : `${count} gear ${count === 1 ? 'item' : 'items'} ready in cart`}
            </Text>
            <Text weight="bold" style={styles.cartTotal}>
              {money(total)}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View cart"
            onPress={() => router.push('/cart')}
            style={styles.cartButton}
          >
            <Text weight="bold" style={styles.cartButtonText}>
              View Cart
            </Text>
            <Icon name="arrow-forward" size={14} color={c.white} />
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipScroller}
          contentContainerStyle={styles.chipList}
        >
          {chips.map((id) => {
            const selected = category === id;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={`Filter ${id === 'ALL' ? 'all gear' : categoryLabel(id)}`}
                accessibilityState={{ selected }}
                onPress={() => setCategory(id)}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Icon
                  name={
                    id === 'ALL' ? 'grid-outline' : (categories[id]?.icon ?? 'pricetag-outline')
                  }
                  size={15}
                  color={p.ink}
                />
                <Text weight={selected ? 'bold' : 'medium'} style={styles.chipText}>
                  {id === 'ALL' ? 'All Gear' : categoryLabel(id)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={styles.sectionHeading}>
          <View style={{ flex: 1 }}>
            <Text weight="bold" style={styles.sectionTitle}>
              Turf Gear Catalog
            </Text>
            <Text style={styles.sectionHint}>Tested on Kathmandu astro-turfs</Text>
          </View>
          <View style={styles.countPill}>
            <Text weight="bold" style={styles.countText}>
              {rows.length} Essentials
            </Text>
          </View>
        </View>

        {query.isPending || query.error ? (
          <State
            loading={query.isPending}
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : !rows.length ? (
          <State empty="No gear matches your search. Try another category." />
        ) : (
          <View style={styles.grid}>
            {rows.map((item) => (
              <ProductCard
                key={item.id}
                item={item}
                quantity={cart[item.id] ?? 0}
                size={sizes[item.id]}
                onSize={(size) => setSize(item.id, size)}
                onAdd={() => add(item.id)}
                onBuy={() => buy(item.id)}
              />
            ))}
          </View>
        )}
      </ScrollView>
      <ChoiceSheet
        title="Sort gear"
        visible={sorting}
        options={sorts}
        selected={sort}
        onSelect={(id) => {
          setSort(id);
          setSorting(false);
        }}
        onClose={() => setSorting(false)}
      />
    </SafeAreaView>
  );
}

function ProductCard({
  item,
  quantity,
  size,
  onSize,
  onAdd,
  onBuy,
}: {
  item: Product;
  quantity: number;
  size?: string;
  onSize: (size: string) => void;
  onAdd: () => void;
  onBuy: () => void;
}) {
  const showSizes = !item.highlight && item.sizes.length > 1;
  return (
    <View testID={`product-${item.id}`} style={styles.card}>
      <View style={styles.photo}>
        {item.image ? (
          <Image
            loading="eager"
            source={{ uri: item.image }}
            contentFit="cover"
            accessible={false}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <>
            <View style={styles.photoGlow} />
            <Icon
              name={item.icon}
              size={64}
              color={item.category === 'TEAMWEAR' ? '#C2283F' : '#1F3A2A'}
            />
          </>
        )}
        {!!item.tag && (
          <View style={styles.tag}>
            <Text weight="bold" style={styles.tagText}>
              {item.tag}
            </Text>
          </View>
        )}
        {item.rating != null && (
          <View style={styles.rating}>
            <Icon name="star" size={10} color="#F5A400" />
            <Text weight="bold" style={styles.ratingText}>
              {item.rating.toFixed(1)}
            </Text>
          </View>
        )}
      </View>
      <View style={styles.cardBody}>
        <Text weight="bold" style={styles.category}>
          {item.category}
        </Text>
        <Text weight="bold" numberOfLines={2} style={styles.name}>
          {item.name}
        </Text>
        <View style={styles.priceRow}>
          <Text weight="bold" style={styles.price}>
            {money(item.price)}
          </Text>
          {!!item.compareAtPrice && item.compareAtPrice > item.price && (
            <Text style={styles.compare}>{money(item.compareAtPrice).replace('NPR ', '')}</Text>
          )}
        </View>
        {showSizes ? (
          <View style={styles.sizes}>
            {item.sizes.map((value) => {
              const selected = size === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={`Size ${value}`}
                  accessibilityState={{ selected }}
                  onPress={() => onSize(value)}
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
          <Text weight="medium" numberOfLines={1} style={styles.highlight}>
            {item.highlight ?? item.sizes.join(' · ')}
          </Text>
        )}
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Add ${item.name} to cart`}
            onPress={onAdd}
            style={styles.addButton}
          >
            <Icon name={quantity ? 'checkmark' : 'add'} size={14} color={p.ink} />
            <Text weight="bold" style={styles.actionText}>
              {quantity ? `Added ${quantity}` : 'Add'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Buy ${item.name} now`}
            onPress={onBuy}
            style={styles.buyButton}
          >
            <Text weight="bold" style={styles.actionText}>
              Buy Now
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: p.white },
  content: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 36, gap: 14 },
  header: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#0E3B24',
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: { fontSize: 21, lineHeight: 27, letterSpacing: -0.7, color: p.ink },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: p.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 1,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 9, lineHeight: 12, color: p.ink },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  search: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: p.line,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    color: p.ink,
  },
  filter: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: p.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: p.pale,
  },
  cartIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cartHint: { fontSize: 11, lineHeight: 15, color: c.muted },
  cartTotal: { fontSize: 17, lineHeight: 22, color: p.ink },
  cartButton: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: p.ink,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cartButtonText: { fontSize: 12, lineHeight: 16, color: c.white },
  chipScroller: { marginHorizontal: -14 },
  chipList: { paddingHorizontal: 14, gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: c.white,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chipSelected: { backgroundColor: p.lime, borderColor: p.lime },
  chipText: { fontSize: 12, lineHeight: 16, color: p.ink },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 19, lineHeight: 25, letterSpacing: -0.5, color: p.ink },
  sectionHint: { fontSize: 11, lineHeight: 16, color: c.muted },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: p.surface,
    borderWidth: 1,
    borderColor: p.line,
  },
  countText: { fontSize: 10, lineHeight: 14, color: p.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  card: {
    width: '48.5%',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: p.line,
    backgroundColor: c.white,
    padding: 6,
    overflow: 'hidden',
  },
  photo: {
    aspectRatio: 1,
    borderRadius: 12,
    backgroundColor: '#F1F3EE',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photoGlow: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: '#E3EBD3',
    bottom: -30,
    right: -24,
  },
  tag: {
    position: 'absolute',
    top: 7,
    left: 7,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(11,12,19,0.82)',
  },
  tagText: { fontSize: 9, lineHeight: 12, color: c.white },
  rating: {
    position: 'absolute',
    top: 7,
    right: 7,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: c.white,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: { fontSize: 9, lineHeight: 12, color: p.ink },
  cardBody: { paddingHorizontal: 4, paddingTop: 8, paddingBottom: 2, gap: 3 },
  category: { fontSize: 9, lineHeight: 12, letterSpacing: 0.8, color: c.muted },
  name: { fontSize: 13, lineHeight: 17, minHeight: 34, color: p.ink },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 2 },
  price: { fontSize: 15, lineHeight: 20, color: p.ink },
  compare: {
    fontSize: 11,
    lineHeight: 15,
    color: c.muted,
    textDecorationLine: 'line-through',
  },
  highlight: { fontSize: 10, lineHeight: 15, minHeight: 22, paddingTop: 2, color: c.green },
  sizes: { flexDirection: 'row', gap: 4, minHeight: 22 },
  size: {
    minWidth: 24,
    height: 22,
    paddingHorizontal: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: p.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sizeSelected: { backgroundColor: p.lime, borderColor: p.lime },
  sizeText: { fontSize: 9, lineHeight: 12, color: p.ink },
  actions: { flexDirection: 'row', gap: 6, marginTop: 6 },
  addButton: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: p.line,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  buyButton: {
    flex: 1.15,
    minHeight: 36,
    borderRadius: 10,
    backgroundColor: p.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 11, lineHeight: 15, color: p.ink },
});
