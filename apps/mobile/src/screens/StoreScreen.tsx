import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { money } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import {
  Page,
  Text,
  Card,
  Row,
  Badge,
  Button,
  Icon,
  IconButton,
  Heading,
  Input,
  State,
  s,
} from '../components/ui';
import { gateway } from '../lib/gateway';
import { useApp } from '../lib/state';
export default function Store() {
  const query = useQuery({ queryKey: ['products'], queryFn: gateway.products });
  const cart = useApp((s) => s.cart);
  const add = useApp((s) => s.addCart);
  const remove = useApp((s) => s.removeCart);
  const [viewCart, setViewCart] = useState(false);
  const [category, setCategory] = useState('ALL');
  const [search, setSearch] = useState('');
  const total = query.data?.reduce((sum, p) => sum + (cart[p.id] ?? 0) * p.price, 0) ?? 0;
  const rows =
    query.data?.filter(
      (p) =>
        (!viewCart || cart[p.id]) &&
        (category === 'ALL' || p.category === category) &&
        p.name.toLowerCase().includes(search.toLowerCase()),
    ) ?? [];
  const count = Object.values(cart).reduce((sum, n) => sum + n, 0);
  return (
    <Page
      right={
        <Row style={{ gap: 2 }}>
          <View>
            <IconButton
              icon="bag-handle-outline"
              label="View saved kit"
              onPress={() => setViewCart((v) => !v)}
              active={viewCart}
            />
            {count > 0 && (
              <View
                style={{
                  position: 'absolute',
                  right: 2,
                  top: 1,
                  backgroundColor: c.lime,
                  borderRadius: 8,
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ fontSize: 9, lineHeight: 14 }}>{count}</Text>
              </View>
            )}
          </View>
          <IconButton
            icon="notifications-outline"
            label="Notifications"
            onPress={() => router.push('/account/notifications')}
          />
        </Row>
      }
    >
      <Input
        accessibilityLabel="Search gear"
        placeholder="Court boots, jerseys, grip socks…"
        value={search}
        onChangeText={setSearch}
      />
      <Card style={{ padding: 12, backgroundColor: c.limePale, borderWidth: 0 }}>
        <Row>
          <Icon name="ticket-outline" color={c.green} />
          <View style={{ flex: 1 }}>
            <Text weight="medium" style={{ fontSize: 12 }}>
              Gear up for your next game
            </Text>
            <Text style={{ color: c.muted, fontSize: 10 }}>
              Rental equipment is available with your court.
            </Text>
          </View>
          <Button
            title="Book a Court"
            variant="green"
            style={{ minHeight: 40, paddingHorizontal: 10 }}
            onPress={() => router.push('/explore')}
          />
        </Row>
      </Card>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8 }}
      >
        {['ALL', ...new Set(query.data?.map((p) => p.category) ?? [])].map((item) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityLabel={`Filter ${item.toLowerCase()}`}
            accessibilityState={{ selected: category === item }}
            onPress={() => setCategory(item)}
            style={[
              s.pill,
              {
                minHeight: 36,
                paddingHorizontal: 12,
                backgroundColor: item === category ? c.navy : c.white,
              },
            ]}
          >
            <Text style={{ color: item === category ? c.white : c.muted, fontSize: 10 }}>
              {item === 'ALL' ? 'All Gear' : item.charAt(0) + item.slice(1).toLowerCase()}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <Heading
        title={viewCart ? 'Your Saved Kit' : 'Turf Gear Catalog'}
        action={viewCart ? 'Browse all' : `${count} saved`}
        onPress={() => setViewCart((v) => !v)}
      />
      {query.isPending || query.error ? (
        <State loading={query.isPending} error={query.error} onRetry={() => void query.refetch()} />
      ) : !rows.length ? (
        <State empty="No gear matches your search. Try another category." />
      ) : (
        <View style={s.grid}>
          {rows.map((p) => (
            <Card key={p.id} style={{ width: '47%', flexGrow: 1, padding: 10, gap: 8 }}>
              <View
                style={{
                  height: 145,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 9,
                  backgroundColor: '#F1F3F2',
                  overflow: 'hidden',
                }}
              >
                <View
                  style={{
                    position: 'absolute',
                    width: 100,
                    height: 100,
                    borderRadius: 50,
                    backgroundColor: '#E4EAD9',
                    bottom: -24,
                    right: -15,
                  }}
                />
                <Icon
                  name={p.icon}
                  size={76}
                  color={p.category === 'TEAMWEAR' ? '#AD2940' : '#21382B'}
                />
                <View style={{ position: 'absolute', top: 7, left: 7 }}>
                  <Badge tone="lime">MATCHDAY KIT</Badge>
                </View>
              </View>
              <Text
                weight="medium"
                style={{ color: c.muted, fontSize: 9, lineHeight: 14, letterSpacing: 0.6 }}
              >
                {p.category}
              </Text>
              <Text weight="bold" style={{ fontSize: 13, lineHeight: 18, minHeight: 36 }}>
                {p.name}
              </Text>
              <Text weight="bold" style={{ fontSize: 15 }}>
                {money(p.price)}
              </Text>
              <Text style={{ color: c.muted, fontSize: 10 }}>{p.sizes.join(' · ')}</Text>
              <Button
                title={cart[p.id] ? `Saved · ${cart[p.id]} +` : 'Save to Kit'}
                icon="add"
                onPress={() => add(p.id)}
                style={{ minHeight: 40, paddingHorizontal: 8, paddingVertical: 7 }}
              />
              {!!cart[p.id] && (
                <Button
                  title="Remove one"
                  variant="ghost"
                  style={{ minHeight: 36, paddingVertical: 4 }}
                  onPress={() => remove(p.id)}
                />
              )}
            </Card>
          ))}
        </View>
      )}
      {viewCart && (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text weight="bold">Estimated kit total</Text>
            <Text weight="bold">{money(total)}</Text>
          </Row>
        </Card>
      )}
      <Card style={{ backgroundColor: c.successPale, borderWidth: 0 }}>
        <Row>
          <Icon name="heart-outline" color={c.green} />
          <View style={{ flex: 1 }}>
            <Text weight="bold" style={{ fontSize: 12 }}>
              Need a court to put your gear to work?
            </Text>
            <Text style={s.muted}>Your next game is waiting.</Text>
          </View>
          <IconButton
            icon="arrow-forward"
            label="Find a court"
            onPress={() => router.push('/explore')}
          />
        </Row>
      </Card>
      <Text style={{ color: c.muted, fontSize: 10 }}>
        Kit lists are saved on this device. Store ordering is not open yet.
      </Text>
    </Page>
  );
}
