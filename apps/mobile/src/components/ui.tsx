import React, { type PropsWithChildren, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as NativeText,
  TextInput,
  View,
  type TextProps,
  type ViewStyle,
  type StyleProp,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { colors as c } from '@kheldim/design-tokens';
import { DEMO } from '../lib/gateway';
import { useApp } from '../lib/state';
import Svg, { Path } from 'react-native-svg';
import { SportIcon, sportGlyphs } from './SportIcon';
export type IconName = React.ComponentProps<typeof Ionicons>['name'];
export function Icon({
  name,
  size = 22,
  color = c.ink,
}: {
  name: string;
  size?: number;
  color?: React.ComponentProps<typeof Ionicons>['color'];
}) {
  const sportId = sportGlyphs[name];
  if (sportId) return <SportIcon sportId={sportId} size={size} />;
  return <Ionicons name={name as IconName} size={size} color={color} />;
}
/**
 * Largest system font scale the app follows. Screens are laid out to fixed designs, so larger
 * Android/iOS font-size settings would truncate labels and break layouts. Raise this to allow
 * accessibility scaling once layouts are verified at larger sizes.
 */
export const MAX_FONT_SCALE = 1;
/**
 * Props for every Text/TextInput. At 1 scaling is switched off outright: on Android the
 * multiplier caps font size but not line height, so a large system font still stretched layouts.
 */
export const fontScaling = {
  allowFontScaling: MAX_FONT_SCALE > 1,
  maxFontSizeMultiplier: MAX_FONT_SCALE,
} as const;
export function Text({
  style,
  weight = 'regular',
  ...props
}: TextProps & { weight?: 'regular' | 'medium' | 'bold' }) {
  return (
    <NativeText
      {...fontScaling}
      {...props}
      style={[
        {
          color: c.ink,
          fontSize: 14,
          lineHeight: 21,
          fontFamily:
            weight === 'bold'
              ? 'Inter_700Bold'
              : weight === 'medium'
                ? 'Inter_500Medium'
                : 'Inter_400Regular',
        },
        style,
      ]}
    />
  );
}
export function Row({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[s.row, style]}>{children}</View>;
}
export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[s.card, style]}>{children}</View>;
}
export function Badge({
  children,
  tone = 'green',
}: PropsWithChildren<{ tone?: 'green' | 'lime' | 'blue' | 'red' }>) {
  return (
    <View
      style={{
        backgroundColor:
          tone === 'lime'
            ? c.limePale
            : tone === 'red'
              ? c.dangerPale
              : tone === 'blue'
                ? c.bluePale
                : c.successPale,
        borderRadius: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        alignSelf: 'flex-start',
      }}
    >
      <Text
        weight="medium"
        style={{
          fontSize: 11,
          lineHeight: 16,
          color: tone === 'red' ? c.danger : tone === 'blue' ? '#315481' : c.greenDark,
        }}
      >
        {children}
      </Text>
    </View>
  );
}
export function Button({
  title,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  icon,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'green' | 'outline' | 'ghost' | 'danger';
  disabled?: boolean;
  loading?: boolean;
  icon?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const light = variant === 'green' || variant === 'danger';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        {
          backgroundColor:
            variant === 'primary'
              ? c.lime
              : variant === 'green'
                ? c.green
                : variant === 'danger'
                  ? c.danger
                  : variant === 'outline'
                    ? c.white
                    : 'transparent',
          borderWidth: variant === 'outline' ? 1 : 0,
          borderColor: c.border,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={light ? c.white : c.ink} />
      ) : (
        <>
          <Text weight="bold" style={{ color: light ? c.white : c.ink, textAlign: 'center' }}>
            {title}
          </Text>
          {icon && <Icon name={icon} color={light ? c.white : c.ink} size={18} />}
        </>
      )}
    </Pressable>
  );
}
export function IconButton({
  icon,
  label,
  onPress,
  active = false,
}: {
  icon: string;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[s.iconButton, { backgroundColor: active ? c.limePale : c.bg }]}
    >
      <Icon name={icon} color={active ? c.greenDark : c.ink} size={20} />
    </Pressable>
  );
}
export function Input({
  label,
  error,
  containerStyle,
  ...props
}: TextInputProps & { label?: string; error?: string; containerStyle?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {label && (
        <Text weight="medium" style={{ fontSize: 12, color: c.muted }}>
          {label}
        </Text>
      )}
      <TextInput
        accessibilityLabel={label ?? props.placeholder}
        placeholderTextColor={c.muted}
        {...fontScaling}
        {...props}
        style={[s.input, error ? { borderColor: c.danger } : null, props.style]}
      />
      {error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
    </View>
  );
}
export function Heading({
  title,
  action,
  onPress,
}: {
  title: string;
  action?: string;
  onPress?: () => void;
}) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text weight="bold" style={{ fontSize: 17, lineHeight: 24 }}>
        {title}
      </Text>
      {action && (
        <Pressable
          accessibilityRole="button"
          onPress={onPress}
          style={{ minHeight: 44, justifyContent: 'center' }}
        >
          <Text weight="medium" style={{ color: c.green, fontSize: 12 }}>
            {action} ↗
          </Text>
        </Pressable>
      )}
    </Row>
  );
}
export function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.19,
        backgroundColor: c.lime,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size * 0.78} height={size * 0.78} viewBox="0 0 40 40">
        <Path
          d="M9 7V33M31 7L9 25M19 17L32 33"
          fill="none"
          stroke="#102013"
          strokeWidth={4.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    </View>
  );
}
export function Brand({ stacked = false }: { stacked?: boolean }) {
  return (
    <View
      style={{
        flexDirection: stacked ? 'column' : 'row',
        alignItems: 'center',
        gap: stacked ? 12 : 8,
      }}
    >
      <BrandMark size={stacked ? 64 : 34} />
      <View style={{ alignItems: stacked ? 'center' : 'flex-start' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Text
            weight="bold"
            style={{
              fontSize: stacked ? 24 : 17,
              lineHeight: stacked ? 30 : 22,
              letterSpacing: -0.6,
            }}
          >
            Kheldim
          </Text>
          {/* A lime tag rather than lime text, which would be unreadable on white. */}
          <View
            style={{
              backgroundColor: c.lime,
              borderRadius: 4,
              paddingHorizontal: 4,
              paddingVertical: 1,
            }}
          >
            <Text weight="bold" style={{ fontSize: 9, lineHeight: 12 }}>
              NP
            </Text>
          </View>
        </View>
        {stacked && (
          <Text style={{ fontSize: 11, lineHeight: 18, color: c.muted }}>
            Nepal's Indoor Sports Booking Platform
          </Text>
        )}
      </View>
    </View>
  );
}
export function Page({
  children,
  title,
  back = false,
  right,
  footer,
  scroll = true,
  headerShown = true,
  background = c.bg,
  contentStyle,
}: PropsWithChildren<{
  title?: string;
  back?: boolean;
  right?: ReactNode;
  footer?: ReactNode;
  scroll?: boolean;
  headerShown?: boolean;
  background?: string;
  contentStyle?: StyleProp<ViewStyle>;
}>) {
  const offline = useApp((state) => state.offline);
  const connectivity = offline ? (
    <View style={{ backgroundColor: '#FFF3D8', padding: 8 }}>
      <Text style={{ color: c.amber, fontSize: 11, textAlign: 'center' }}>
        Offline · showing saved catalog. Booking needs a connection.
      </Text>
    </View>
  ) : null;
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: background }}>
      {headerShown && (
        <View style={s.header}>
          <Row style={{ flex: 1 }}>
            {back && (
              <IconButton
                icon="chevron-back"
                label="Go back"
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              />
            )}
            {title ? (
              <Text weight="bold" style={{ fontSize: 17, flex: 1 }}>
                {title}
              </Text>
            ) : (
              <Brand />
            )}
          </Row>
          {right}
        </View>
      )}
      {DEMO && (
        <View style={s.demo}>
          <Text style={{ color: c.greenDark, fontSize: 9, lineHeight: 13 }}>
            DEMO · Sample venues · No real payments
          </Text>
        </View>
      )}
      {connectivity}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[s.content, contentStyle]}
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        children
      )}
      {footer && (
        <SafeAreaView edges={['bottom']} style={s.footer}>
          {footer}
        </SafeAreaView>
      )}
    </SafeAreaView>
  );
}
export function State({
  loading,
  error,
  empty,
  onRetry,
}: {
  loading?: boolean;
  error?: unknown;
  empty?: string;
  onRetry?: () => void;
}) {
  return (
    <Card style={{ alignItems: 'center', gap: 12, marginTop: 24 }}>
      {loading ? (
        <>
          <ActivityIndicator size="large" color={c.green} />
          <Text style={{ color: c.muted }}>Getting things ready…</Text>
        </>
      ) : (
        <>
          <Icon
            name={error ? 'cloud-offline-outline' : 'basket-outline'}
            color={c.green}
            size={36}
          />
          <Text style={{ textAlign: 'center', color: c.muted }}>
            {error instanceof Error
              ? error.message
              : error
                ? 'Something went wrong. Please try again.'
                : empty}
          </Text>
          {error && onRetry && <Button title="Try again" onPress={onRetry} variant="outline" />}
        </>
      )}
    </Card>
  );
}
export function ErrorText({ error }: { error: unknown }) {
  return error ? (
    <Text accessibilityRole="alert" style={s.error}>
      {error instanceof Error ? error.message : String(error)}
    </Text>
  ) : null;
}
export const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: {
    backgroundColor: c.white,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EDF0F3',
    gap: 12,
  },
  button: {
    minHeight: 50,
    borderRadius: 9,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 50,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.white,
    paddingHorizontal: 14,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: c.ink,
  },
  header: {
    minHeight: 64,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: c.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  logo: {
    backgroundColor: c.lime,
    width: 38,
    height: 38,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 4,
  },
  content: { padding: 16, paddingBottom: 28, gap: 20 },
  footer: {
    padding: 16,
    backgroundColor: c.white,
    borderTopWidth: 1,
    borderTopColor: c.border,
    gap: 10,
  },
  demo: { alignItems: 'center', padding: 3, backgroundColor: c.successPale },
  error: { color: c.danger, fontSize: 12, lineHeight: 18 },
  muted: { color: c.muted, fontSize: 12 },
  divider: { height: 1, backgroundColor: c.border },
  title: { fontSize: 28, lineHeight: 35, letterSpacing: -0.8 },
  section: { gap: 12 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  pill: {
    minHeight: 44,
    borderRadius: 24,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.white,
  },
});
