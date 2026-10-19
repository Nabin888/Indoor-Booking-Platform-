import React from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors as c } from '@kheldim/design-tokens';
import { Icon, IconButton, Row, Text } from './ui';
export function ChoiceSheet({
  title,
  visible,
  options,
  selected,
  onSelect,
  onClose,
}: {
  title: string;
  visible: boolean;
  options: { id: string; label: string; detail?: string }[];
  selected?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#0F172A66' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss choices"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <SafeAreaView
          edges={['bottom']}
          style={{
            backgroundColor: c.white,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '70%',
            padding: 20,
            gap: 12,
          }}
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <Text weight="bold" style={{ fontSize: 20 }}>
              {title}
            </Text>
            <IconButton label="Close choices" icon="close" onPress={onClose} />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled">
            {options.length ? (
              options.map((option) => (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selected === option.id }}
                  onPress={() => {
                    onSelect(option.id);
                    onClose();
                  }}
                  style={{
                    minHeight: 60,
                    padding: 12,
                    borderRadius: 10,
                    backgroundColor: selected === option.id ? c.limePale : c.white,
                    flexDirection: 'row',
                    gap: 12,
                    alignItems: 'center',
                    borderBottomWidth: 1,
                    borderBottomColor: c.border,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text weight="medium">{option.label}</Text>
                    {option.detail && (
                      <Text style={{ fontSize: 12, color: c.muted }}>{option.detail}</Text>
                    )}
                  </View>
                  {selected === option.id && <Icon name="checkmark-circle" color={c.green} />}
                </Pressable>
              ))
            ) : (
              <Text style={{ padding: 20, color: c.muted }}>
                No available options. Choose another sport or date.
              </Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
