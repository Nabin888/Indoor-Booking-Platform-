import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Crypto from 'expo-crypto';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  dateAfter,
  dateLabel,
  money,
  phoneSchema,
  timeLabel,
  type Booking,
  type CreateBooking,
  type Venue,
} from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import { gateway } from '../lib/gateway';
import { Badge, Button, ErrorText, Icon, IconButton, Input, Row, State, Text, s } from './ui';
export function WalkInDrawer({
  venue,
  initialDate,
  initialCourt,
  preferredHour,
  onClose,
  onSuccess,
}: {
  venue: Venue;
  initialDate: string;
  initialCourt?: string;
  preferredHour?: number;
  onClose: () => void;
  onSuccess: (booking: Booking) => void;
}) {
  const { width } = useWindowDimensions();
  const client = useQueryClient();
  const [courtId, setCourt] = useState(initialCourt ?? venue.courts[0]?.id ?? '');
  const [date, setDate] = useState(initialDate);
  const [slotId, setSlot] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [equipment, setEquipment] = useState<CreateBooking['equipment']>([]);
  const [key] = useState(() => Crypto.randomUUID());
  const slots = useQuery({
    queryKey: ['slots', venue.id, courtId, date],
    queryFn: () => gateway.slots(venue.id, courtId, date),
    enabled: !!courtId,
    staleTime: 0,
  });
  const available = slots.data?.filter((s) => s.available) ?? [];
  const slot =
    available.find((s) => s.id === slotId) ??
    available.find(
      (s) =>
        Number(
          new Intl.DateTimeFormat('en', {
            timeZone: 'Asia/Kathmandu',
            hour: '2-digit',
            hour12: false,
          }).format(new Date(s.startsAt)),
        ) === preferredHour,
    ) ??
    available[0];
  const extras = equipment.reduce(
    (sum, e) =>
      sum + (venue.equipment.find((i) => i.id === e.equipmentId)?.price ?? 0) * e.quantity,
    0,
  );
  const total = (slot?.price ?? 0) + extras;
  const fullPhone = phone.startsWith('+977') ? phone : `+977${phone.replace(/\D/g, '')}`;
  const create = useMutation({
    mutationFn: () =>
      gateway.walkIn({ slotId: slot!.id, name: name.trim(), phone: fullPhone, equipment }, key),
    onSuccess: (booking) => {
      void client.invalidateQueries({ queryKey: ['owner-bookings'] });
      void client.invalidateQueries({ queryKey: ['slots'] });
      void client.invalidateQueries({ queryKey: ['bookings'] });
      onSuccess(booking);
    },
  });
  const close = () => {
    if (!create.isPending) onClose();
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: '#0F172A4D' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close walk-in drawer"
          style={{ flex: 1 }}
          onPress={close}
        />
        <SafeAreaView
          testID="walk-in-drawer"
          edges={['top', 'bottom']}
          style={{ width: Math.min(width, 420), backgroundColor: c.white }}
        >
          <Row
            style={{
              padding: 16,
              justifyContent: 'space-between',
              borderBottomWidth: 1,
              borderBottomColor: c.border,
            }}
          >
            <Text weight="bold" style={{ fontSize: 18 }}>
              New walk-in booking
            </Text>
            <IconButton icon="close" label="Close new booking" onPress={close} />
          </Row>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 18, gap: 20 }}
          >
            <Row style={{ justifyContent: 'space-around' }}>
              {['Slot', 'Customer', 'Payment'].map((label, i) => (
                <View key={label} style={{ alignItems: 'center', gap: 4 }}>
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 15,
                      backgroundColor: i === 0 ? c.lime : c.bg,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text weight="bold" style={{ fontSize: 11 }}>
                      {i + 1}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 10, color: c.muted }}>{label}</Text>
                </View>
              ))}
            </Row>
            <View style={{ gap: 10 }}>
              <Text weight="bold">Court</Text>
              <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                {venue.courts.map((court) => (
                  <Button
                    key={court.id}
                    title={court.name}
                    variant={courtId === court.id ? 'primary' : 'outline'}
                    style={{ minHeight: 40, paddingVertical: 6 }}
                    onPress={() => {
                      setCourt(court.id);
                      setSlot('');
                    }}
                  />
                ))}
              </Row>
              <Text weight="bold">Date</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}
              >
                {Array.from({ length: 14 }, (_, i) => dateAfter(i)).map((day) => (
                  <Button
                    key={day}
                    title={dateLabel(day)}
                    variant={date === day ? 'primary' : 'outline'}
                    style={{ minHeight: 40, paddingVertical: 6 }}
                    onPress={() => {
                      setDate(day);
                      setSlot('');
                    }}
                  />
                ))}
              </ScrollView>
              <Text weight="bold">Start time · 1 hour</Text>
              {slots.isPending || slots.error ? (
                <State
                  loading={slots.isPending}
                  error={slots.error}
                  onRetry={() => void slots.refetch()}
                />
              ) : available.length ? (
                <Row style={{ flexWrap: 'wrap', gap: 6 }}>
                  {available.map((s) => (
                    <Button
                      key={s.id}
                      title={timeLabel(s.startsAt)}
                      variant={s.id === slot?.id ? 'primary' : 'outline'}
                      style={{ minHeight: 38, paddingVertical: 6 }}
                      onPress={() => setSlot(s.id)}
                    />
                  ))}
                </Row>
              ) : (
                <Text style={s.muted}>No available slots on this date.</Text>
              )}
            </View>
            <View style={s.divider} />
            <View style={{ gap: 12 }}>
              <Text weight="bold">Customer details</Text>
              <Input
                label="Customer name"
                placeholder="Full name"
                value={name}
                onChangeText={setName}
                maxLength={80}
              />
              <Input
                label="Phone number"
                placeholder="98XXXXXXXX"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />
            </View>
            <View style={{ gap: 10 }}>
              <Text weight="bold">
                Extras <Text style={s.muted}>(optional)</Text>
              </Text>
              {venue.equipment.map((item) => {
                const selected = equipment.find((e) => e.equipmentId === item.id);
                return (
                  <View key={item.id} style={{ gap: 8 }}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: !!selected }}
                      accessibilityLabel={`Add ${item.name}`}
                      onPress={() =>
                        setEquipment((prev) =>
                          selected
                            ? prev.filter((e) => e.equipmentId !== item.id)
                            : [
                                ...prev,
                                {
                                  equipmentId: item.id,
                                  quantity: 1,
                                  ...(item.sizes[0] ? { size: item.sizes[0] } : {}),
                                },
                              ],
                        )
                      }
                      style={{
                        minHeight: 44,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 8,
                        backgroundColor: c.bg,
                        borderRadius: 8,
                        paddingHorizontal: 10,
                      }}
                    >
                      <Icon
                        name={selected ? 'checkbox' : 'square-outline'}
                        color={c.green}
                        size={18}
                      />
                      <Text style={{ flex: 1, fontSize: 12 }}>{item.name}</Text>
                      <Text style={{ fontSize: 12 }}>{money(item.price)}</Text>
                    </Pressable>
                    {selected && item.sizes.length > 0 && (
                      <Row style={{ flexWrap: 'wrap', gap: 5 }}>
                        {item.sizes.map((size) => (
                          <Button
                            key={size}
                            title={size}
                            variant={selected.size === size ? 'primary' : 'outline'}
                            style={{ minHeight: 36, paddingHorizontal: 10, paddingVertical: 4 }}
                            onPress={() =>
                              setEquipment((prev) =>
                                prev.map((e) => (e.equipmentId === item.id ? { ...e, size } : e)),
                              )
                            }
                          />
                        ))}
                      </Row>
                    )}
                  </View>
                );
              })}
            </View>
            <View style={s.divider} />
            <View style={{ gap: 9 }}>
              <Text weight="bold">Order summary</Text>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.muted}>
                  Court · {venue.courts.find((c) => c.id === courtId)?.name}
                </Text>
                <Text>{money(slot?.price ?? 0)}</Text>
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.muted}>Equipment rentals</Text>
                <Text>{money(extras)}</Text>
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text weight="bold">Total</Text>
                <Text weight="bold">{money(total)}</Text>
              </Row>
            </View>
            <View style={{ gap: 10 }}>
              <Text weight="bold">Payment method</Text>
              <Badge>◉ Cash · collected at venue</Badge>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={s.muted}>Amount received</Text>
                <Text weight="bold">{money(total)}</Text>
              </Row>
              <Text style={{ fontSize: 11, color: c.muted }}>
                Confirm only after collecting the full amount. This records a cash payment; no
                online charge is made.
              </Text>
            </View>
            <ErrorText error={create.error} />
            <Button
              title="Confirm & Record Cash Booking"
              variant="green"
              icon="checkmark"
              loading={create.isPending}
              disabled={
                !slot || name.trim().length < 2 || !phoneSchema.safeParse(fullPhone).success
              }
              onPress={() => create.mutate()}
            />
            <Text style={{ color: c.muted, fontSize: 10, textAlign: 'center' }}>
              The booking will appear in your calendar with the full cash payment recorded.
            </Text>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
