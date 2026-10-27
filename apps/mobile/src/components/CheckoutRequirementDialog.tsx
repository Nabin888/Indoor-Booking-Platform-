import React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as c } from '@kheldim/design-tokens';
import { Button, Card, Icon, Row, Text } from './ui';
import { formatNpr } from '../lib/court-prototype';

export function CheckoutRequirementDialog({
  visible,
  onClose,
  requirement,
  details,
  court,
  gear,
  total,
  advance,
  remaining,
  advancePercent = 8,
}: {
  visible: boolean;
  onClose: () => void;
  requirement: { title: string; message: string };
  details: string[];
  court: number;
  gear: number;
  total: number;
  advance: number;
  remaining: number;
  advancePercent?: number;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView
        testID="checkout-requirement-dialog"
        accessibilityViewIsModal
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          padding: 20,
          backgroundColor: '#0F172A66',
        }}
      >
        <Card style={{ width: '100%', maxWidth: 420, maxHeight: '90%', padding: 16, gap: 12 }}>
          <Row style={{ justifyContent: 'space-between', gap: 8 }}>
            <Text weight="bold" style={{ fontSize: 19, flex: 1 }}>
              Review your booking
            </Text>
            <Button title="Close" variant="ghost" onPress={onClose} />
          </Row>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            <Text style={{ color: c.muted }}>Selection preview · No reservation made</Text>
            <View style={{ gap: 4 }}>
              {details.map((detail, i) => (
                <Text key={i} weight={i === 0 ? 'bold' : 'regular'}>
                  {detail}
                </Text>
              ))}
            </View>
            {[
              ['Court subtotal', court],
              ['Gear subtotal', gear],
              ['Booking total', total],
              [`Pay now · ${advancePercent}%`, advance],
              [`At venue · ${100 - advancePercent}%`, remaining],
            ].map(([label, amount]) => (
              <Row key={label} style={{ justifyContent: 'space-between', gap: 12 }}>
                <Text>{label}</Text>
                <Text weight="bold">{formatNpr(Number(amount))}</Text>
              </Row>
            ))}
            <View
              accessibilityRole="alert"
              style={{
                borderWidth: 1,
                borderColor: c.border,
                borderRadius: 12,
                padding: 12,
                gap: 8,
                backgroundColor: '#F8FCF4',
              }}
            >
              <Row style={{ gap: 8 }}>
                <Icon name="information-circle-outline" size={22} />
                <Text weight="bold" style={{ flex: 1 }}>
                  {requirement.title}
                </Text>
              </Row>
              <Text>{requirement.message}</Text>
            </View>
            <Text style={{ color: c.muted }}>
              No payment has been started and this court is not reserved.
            </Text>
            <Button title="Back to booking" onPress={onClose} />
          </ScrollView>
        </Card>
      </SafeAreaView>
    </Modal>
  );
}
