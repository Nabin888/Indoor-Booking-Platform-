import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { phoneSchema } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import {
  Badge,
  Brand,
  Button,
  Card,
  ErrorText,
  Icon,
  Input,
  Page,
  Row,
  Text,
  s,
} from '../src/components/ui';
import { ApiError, DEMO, gateway } from '../src/lib/gateway';
import { useApp } from '../src/lib/state';
export default function Login() {
  const [register, setRegister] = useState(false);
  const [owner, setOwner] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [agreed, agree] = useState(false);
  const [formError, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const setSession = useApp((s) => s.setSession);
  const draft = useApp((s) => s.draft);
  const client = useQueryClient();
  const fullPhone = `+977${phone}`;
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expired = sent && expiresAt > 0 && expiresAt <= now;
  useEffect(() => {
    if (!sent && resendAt <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sent, resendAt]);
  const send = useMutation({
    mutationFn: () => gateway.sendOtp(fullPhone),
    onSuccess: (data) => {
      setSent(true);
      setCode('');
      setNow(Date.now());
      setResendAt(Date.now() + data.resendAfter * 1000);
      setExpiresAt(Date.now() + data.expiresIn * 1000);
      setError('');
      verify.reset();
    },
    onError: (error) => {
      if (error instanceof ApiError && [0, 429, 503].includes(error.status)) {
        setNow(Date.now());
        setResendAt(Date.now() + (error.retryAfterSeconds ?? 60) * 1000);
      }
    },
  });
  const verify = useMutation({
    mutationFn: () => gateway.verifyOtp(fullPhone, code, name, owner),
    onSuccess: async (session) => {
      await setSession(session);
      client.clear();
      router.replace(draft ? '/review' : session.user.role === 'VENUE_OWNER' ? '/owner' : '/');
    },
  });
  const submit = () => {
    setError('');
    if (!phoneSchema.safeParse(fullPhone).success) {
      setError('Enter a valid 10-digit Nepal mobile number.');
      return;
    }
    if (register && (name.trim().length < 2 || !agreed)) {
      setError('Enter your full name and accept the terms to continue.');
      return;
    }
    if (sent) {
      if (!/^\d{6}$/.test(code)) {
        setError('Enter the six-digit verification code.');
        return;
      }
      verify.mutate();
    } else send.mutate();
  };
  return (
    <Page headerShown={false} background={c.white}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ gap: 24, paddingHorizontal: 8, paddingTop: 10 }}
      >
        <Row style={{ justifyContent: 'space-between' }}>
          <Row
            style={{
              gap: 0,
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 8,
              overflow: 'hidden',
            }}
          >
            {[false, true].map((isOwner) => (
              <Pressable
                key={String(isOwner)}
                accessibilityRole="button"
                accessibilityLabel={isOwner ? 'Turf owner' : 'Player'}
                accessibilityState={{ selected: owner === isOwner }}
                onPress={() => setOwner(isOwner)}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 12,
                  backgroundColor: owner === isOwner ? c.limePale : c.white,
                }}
              >
                <Row style={{ gap: 6, flex: 1 }}>
                  <Icon
                    name={isOwner ? 'storefront-outline' : 'football-outline'}
                    color={owner === isOwner ? c.green : c.muted}
                    size={16}
                  />
                  <Text style={{ fontSize: 11, color: owner === isOwner ? c.green : c.ink }}>
                    {isOwner ? 'Turf Owner' : 'Player'}
                  </Text>
                </Row>
              </Pressable>
            ))}
          </Row>
          <View
            style={{
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 20,
              paddingHorizontal: 10,
              minHeight: 36,
              justifyContent: 'center',
            }}
          >
            <Row style={{ gap: 5 }}>
              <Icon name="language-outline" size={14} />
              <Text style={{ fontSize: 10 }}>EN</Text>
              <Icon name="chevron-down" size={10} />
            </Row>
          </View>
        </Row>
        <View style={{ alignItems: 'center', gap: 18, paddingTop: register ? 0 : 12 }}>
          <Brand stacked />
          <View style={{ gap: 4 }}>
            <Text
              weight="bold"
              style={{ fontSize: 28, lineHeight: 36, letterSpacing: -0.8, textAlign: 'center' }}
            >
              {sent ? 'Verify Your Number' : register ? 'Create Account' : 'Welcome Back!'}
            </Text>
            <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>
              {sent
                ? `Enter the verification code for ${fullPhone}`
                : register
                  ? 'Join Kheldim and get ready to play.'
                  : 'Sign in to play or manage your turf.'}
            </Text>
          </View>
        </View>
        <View style={{ gap: 16 }}>
          {register && !sent && (
            <Input
              label="Full Name"
              placeholder="Enter your full name"
              value={name}
              onChangeText={setName}
              autoComplete="name"
            />
          )}
          {!sent ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: c.muted, fontSize: 11 }}>Mobile Number</Text>
              <View
                style={{
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                }}
              >
                <View
                  style={{
                    paddingHorizontal: 12,
                    minHeight: 48,
                    justifyContent: 'center',
                    borderRightWidth: 1,
                    borderRightColor: c.border,
                  }}
                >
                  <Row style={{ gap: 5 }}>
                    <Text>🇳🇵</Text>
                    <Text style={{ fontSize: 12 }}>+977</Text>
                    <Icon name="chevron-down" size={11} />
                  </Row>
                </View>
                <Input
                  accessibilityLabel="Mobile number"
                  placeholder="98XXXXXXXX"
                  value={phone}
                  onChangeText={(text) => {
                    const digits = text.replace(/\D/g, '');
                    setPhone((digits.startsWith('977') ? digits.slice(3) : digits).slice(0, 10));
                    setResendAt(0);
                    setExpiresAt(0);
                    send.reset();
                    setError('');
                  }}
                  editable={!send.isPending}
                  keyboardType="phone-pad"
                  autoComplete="tel-national"
                  containerStyle={{ flex: 1 }}
                  style={{ borderWidth: 0, minHeight: 48, fontSize: 13 }}
                />
              </View>
            </View>
          ) : (
            <Input
              label="Verification code"
              placeholder="000000"
              value={code}
              onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              autoComplete="sms-otp"
              textContentType="oneTimeCode"
              maxLength={6}
              editable={!verify.isPending && !send.isPending}
              style={{ fontSize: 26, letterSpacing: 10, textAlign: 'center' }}
            />
          )}
          {register && !sent && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: agreed }}
              onPress={() => agree((v) => !v)}
              style={[s.row, { minHeight: 44, gap: 8 }]}
            >
              <Icon name={agreed ? 'checkbox' : 'square-outline'} size={19} color={c.green} />
              <Text style={{ fontSize: 11, color: c.muted, flex: 1 }}>
                I agree to the Terms of Service and Privacy Policy.
              </Text>
            </Pressable>
          )}
          {DEMO && sent && <Badge tone="blue">Demo only · use 123456. No SMS is sent.</Badge>}
          <ErrorText error={formError || send.error || verify.error} />
          <Button
            title={sent ? 'Verify & continue' : register ? 'Create Account' : 'Get OTP'}
            variant="green"
            icon="arrow-forward"
            onPress={submit}
            loading={send.isPending || verify.isPending}
            disabled={!sent && resendSeconds > 0}
          />
          <Text style={{ color: c.muted, fontSize: 10, textAlign: 'center', marginTop: -8 }}>
            {sent
              ? expired
                ? 'This code has expired. Request another code below.'
                : 'Codes expire after five minutes. Requesting another code replaces the previous one.'
              : "We'll send a verification code to your mobile number."}
          </Text>
          {!sent && resendSeconds > 0 && (
            <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>
              Request another code in {resendSeconds}s.
            </Text>
          )}
          {!sent && send.error instanceof ApiError && [0, 429, 503].includes(send.error.status) && (
            <Button
              title="Enter a code I received"
              variant="ghost"
              onPress={() => {
                setSent(true);
                setExpiresAt(0);
                send.reset();
              }}
            />
          )}
          {sent && (
            <>
              <Button
                title={
                  resendSeconds > 0
                    ? `Resend code in ${resendSeconds}s`
                    : 'Resend verification code'
                }
                variant="ghost"
                disabled={resendSeconds > 0 || verify.isPending}
                loading={send.isPending}
                onPress={() => send.mutate()}
              />
              <Button
                title="Change mobile number"
                variant="ghost"
                disabled={send.isPending || verify.isPending}
                onPress={() => {
                  setSent(false);
                  setCode('');
                  setError('');
                  send.reset();
                  verify.reset();
                }}
              />
            </>
          )}
        </View>
        {!sent && (
          <>
            <Row style={{ gap: 12 }}>
              <View style={{ height: 1, backgroundColor: c.border, flex: 1 }} />
              <Text style={{ fontSize: 10, color: c.muted }}>
                {register ? 'OR SIGN UP WITH' : 'OR CONTINUE WITH'}
              </Text>
              <View style={{ height: 1, backgroundColor: c.border, flex: 1 }} />
            </Row>
            <Row style={{ gap: 8 }}>
              {[
                { label: 'Google', icon: 'logo-google', color: '#4285F4' },
                { label: 'Apple', icon: 'logo-apple', color: '#101014' },
                { label: 'Facebook', icon: 'logo-facebook', color: '#1877F2' },
              ].map((provider) => (
                <Pressable
                  key={provider.label}
                  accessibilityRole="button"
                  accessibilityLabel={`${provider.label} sign-in`}
                  onPress={() =>
                    setError(
                      `${provider.label} sign-in is not available yet. Continue with your mobile number.`,
                    )
                  }
                  style={{
                    flex: 1,
                    minHeight: 64,
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 3,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 8,
                  }}
                >
                  <Icon name={provider.icon} size={23} color={provider.color} />
                  <Text style={{ fontSize: 10 }}>{provider.label}</Text>
                </Pressable>
              ))}
            </Row>
            <Card style={{ backgroundColor: '#F0F9F0', borderWidth: 0, padding: 12 }}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text weight="bold" style={{ fontSize: 12 }}>
                    {register ? 'Already have an account?' : 'New to Kheldim?'}
                  </Text>
                  <Text style={{ fontSize: 10, color: c.muted }}>
                    {register ? 'Welcome back to your game.' : 'Create an account in seconds.'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={register ? 'Log in' : 'Create account'}
                  onPress={() => {
                    setRegister((v) => !v);
                    setError('');
                  }}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }}
                >
                  <Text weight="medium" style={{ fontSize: 11, color: c.green }}>
                    {register ? 'Log In' : 'Create Account'} →
                  </Text>
                </Pressable>
              </Row>
            </Card>
          </>
        )}
        <Text style={{ color: c.muted, textAlign: 'center', fontSize: 10, lineHeight: 17 }}>
          By continuing, you agree to our Terms of Service,{'\n'}Privacy Policy and Cancellation
          Policy.
        </Text>
        {owner && !DEMO && (
          <Text style={s.muted}>Owner access requires an approved venue account.</Text>
        )}
        <Button title="Explore first" variant="ghost" onPress={() => router.replace('/')} />
      </KeyboardAvoidingView>
    </Page>
  );
}
