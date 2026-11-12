import React, { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View, type TextInputProps } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PASSWORD_RULES, passwordProblems, phoneSchema } from '@kheldim/domain';
import { colors as c } from '@kheldim/design-tokens';
import {
  Badge,
  Brand,
  BrandMark,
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
import { ApiError, DEMO, gateway, type AuthFlow } from '../src/lib/gateway';
import { useApp } from '../src/lib/state';

const COPY: Record<
  AuthFlow,
  { title: string; lead: string; start: string; finish: string; hint: string }
> = {
  login: {
    title: 'Welcome Back!',
    lead: 'Log in with your mobile number and password.',
    start: 'Continue',
    finish: 'Verify & log in',
    hint: "After your password, we'll text you a 6-digit code.",
  },
  register: {
    title: 'Create Account',
    lead: 'Join Kheldim and get ready to play.',
    start: 'Create Account',
    finish: 'Verify & create account',
    hint: "Next, we'll text a code to confirm your number.",
  },
  reset: {
    title: 'Reset Password',
    lead: "Choose a new password. We'll text a code to confirm it's you.",
    start: 'Send code',
    finish: 'Verify & save password',
    hint: "We'll text a code to confirm it is your number.",
  },
};
const OK = '#15803D';
const BAD = '#C2281F';
/** A little shorter than the app default, so each step fits on one phone screen. */
const FIELD = { minHeight: 46 };

/** Live password rules as compact chips (green once met). */
function PasswordChecklist({ password }: { password: string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -4 }}>
      {PASSWORD_RULES.map((rule) => {
        const met = rule.test(password);
        return (
          <View
            key={rule.id}
            accessible
            accessibilityLabel={`${rule.label}: ${met ? 'done' : 'missing'}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: 999,
              backgroundColor: met ? '#DCFCE7' : c.bg,
            }}
          >
            <Icon
              name={met ? 'checkmark-circle' : 'ellipse-outline'}
              size={12}
              color={met ? OK : c.muted}
            />
            <Text style={{ fontSize: 10.5, color: met ? OK : c.muted }}>{rule.short}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** Password input with the show/hide eye inside the field and an optional note beside the label. */
function PasswordField({
  label,
  shown,
  onToggle,
  aside,
  ...props
}: TextInputProps & { label: string; shown: boolean; onToggle: () => void; aside?: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Row style={{ justifyContent: 'space-between', minHeight: 18 }}>
        <Text weight="medium" style={{ fontSize: 12, color: c.muted }}>
          {label}
        </Text>
        {aside}
      </Row>
      <View>
        <Input
          accessibilityLabel={label}
          {...props}
          secureTextEntry={!shown}
          autoCapitalize="none"
          autoCorrect={false}
          style={[FIELD, { paddingRight: 48 }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? 'Hide password' : 'Show password'}
          onPress={onToggle}
          style={{
            position: 'absolute',
            right: 0,
            top: 0,
            bottom: 0,
            width: 48,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name={shown ? 'eye-off-outline' : 'eye-outline'} size={18} color={c.muted} />
        </Pressable>
      </View>
    </View>
  );
}

export default function Login() {
  const [mode, setMode] = useState<AuthFlow>('login');
  const [owner, setOwner] = useState(false);
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [agreed, agree] = useState(false);
  const [formError, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const setSession = useApp((s) => s.setSession);
  const draft = useApp((s) => s.draft);
  const client = useQueryClient();
  const fullPhone = `+977${phone}`;
  const register = mode === 'register';
  const newPassword = mode !== 'login';
  // Create account and reset have more fields, so they use a slimmer header.
  const compact = mode !== 'login';
  const copy = COPY[mode];
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const expired = sent && expiresAt > 0 && expiresAt <= now;
  useEffect(() => {
    if (!sent && resendAt <= Date.now()) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sent, resendAt]);
  const send = useMutation({
    mutationFn: () => gateway.authStart(mode, { phone: fullPhone, name: name.trim(), password }),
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
    mutationFn: () =>
      gateway.authVerify(mode, { phone: fullPhone, code, password, name: name.trim(), owner }),
    onSuccess: async (session) => {
      // A new account is not signed in: it logs in with its number, password and a fresh code.
      if (!session) {
        switchMode('login');
        setNotice('Account created! Log in to continue.');
        return;
      }
      await setSession(session);
      client.clear();
      router.replace(
        draft
          ? '/review'
          : session.user.role === 'VENUE_OWNER' || session.user.workspace
            ? '/owner'
            : '/',
      );
    },
  });
  const switchMode = (next: AuthFlow) => {
    setMode(next);
    setSent(false);
    setCode('');
    setPassword('');
    setConfirm('');
    setError('');
    setNotice('');
    setResendAt(0);
    setExpiresAt(0);
    send.reset();
    verify.reset();
  };
  const submit = () => {
    setError('');
    if (!phoneSchema.safeParse(fullPhone).success)
      return setError('Enter a valid 10-digit Nepal mobile number.');
    if (sent) {
      if (!/^\d{6}$/.test(code)) return setError('Enter the six-digit verification code.');
      return verify.mutate();
    }
    if (register && name.trim().length < 2) return setError('Enter your full name.');
    if (!newPassword && !password) return setError('Enter your password.');
    if (newPassword) {
      const missing = passwordProblems(password);
      if (missing.length)
        return setError(`Your password needs: ${missing.join(', ').toLowerCase()}.`);
      if (password !== confirm) return setError('The two passwords do not match.');
    }
    if (register && !agreed) return setError('Accept the terms to continue.');
    send.mutate();
  };
  const title = sent ? 'Verify Your Number' : copy.title;
  const lead =
    notice && !sent ? (
      <View
        accessibilityRole="alert"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          alignSelf: compact ? 'flex-start' : 'center',
          backgroundColor: '#DCFCE7',
          borderRadius: 999,
          paddingHorizontal: 10,
          paddingVertical: 5,
        }}
      >
        <Icon name="checkmark-circle" size={14} color={OK} />
        <Text weight="medium" style={{ fontSize: 11, color: OK }}>
          {notice}
        </Text>
      </View>
    ) : (
      <Text style={{ color: c.muted, fontSize: 12, textAlign: compact ? 'left' : 'center' }}>
        {sent ? `Enter the 6-digit code we texted to ${fullPhone}` : copy.lead}
      </Text>
    );
  return (
    <Page headerShown={false} background={c.white}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ gap: 16, paddingHorizontal: 8, paddingTop: 4 }}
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
                  minHeight: 38,
                  paddingHorizontal: 12,
                  backgroundColor: owner === isOwner ? c.lime : c.white,
                }}
              >
                <Row style={{ gap: 6, flex: 1 }}>
                  <Icon
                    name={isOwner ? 'storefront-outline' : 'football-outline'}
                    color={owner === isOwner ? c.ink : c.muted}
                    size={16}
                  />
                  <Text weight={owner === isOwner ? 'bold' : 'regular'} style={{ fontSize: 11 }}>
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
        {compact ? (
          <Row style={{ gap: 12 }}>
            <BrandMark size={44} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text weight="bold" style={{ fontSize: 22, lineHeight: 28, letterSpacing: -0.6 }}>
                {title}
              </Text>
              {lead}
            </View>
          </Row>
        ) : (
          <View style={{ alignItems: 'center', gap: 10 }}>
            <Brand stacked />
            <View style={{ gap: 4, alignItems: 'center' }}>
              <Text
                weight="bold"
                style={{ fontSize: 26, lineHeight: 32, letterSpacing: -0.8, textAlign: 'center' }}
              >
                {title}
              </Text>
              {lead}
            </View>
          </View>
        )}
        <View style={{ gap: 12 }}>
          {register && !sent && (
            <Input
              label="Full Name"
              placeholder="Enter your full name"
              value={name}
              onChangeText={setName}
              autoComplete="name"
              style={FIELD}
            />
          )}
          {!sent ? (
            <>
              <View style={{ gap: 6 }}>
                <Text weight="medium" style={{ color: c.muted, fontSize: 12 }}>
                  Mobile Number
                </Text>
                <View
                  style={{
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                  }}
                >
                  <View
                    style={{
                      paddingHorizontal: 12,
                      minHeight: 46,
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
                    style={{ borderWidth: 0, minHeight: 46, fontSize: 13 }}
                  />
                </View>
              </View>
              <PasswordField
                label={mode === 'reset' ? 'New password' : 'Password'}
                placeholder={newPassword ? 'Create a strong password' : 'Enter your password'}
                value={password}
                onChangeText={setPassword}
                shown={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
                autoComplete={newPassword ? 'new-password' : 'current-password'}
                textContentType={newPassword ? 'newPassword' : 'password'}
                aside={
                  mode === 'login' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => switchMode('reset')}
                      hitSlop={12}
                    >
                      <Text weight="bold" style={{ fontSize: 11 }}>
                        Forgot password?
                      </Text>
                    </Pressable>
                  ) : undefined
                }
              />
              {newPassword && <PasswordChecklist password={password} />}
              {newPassword && (
                <PasswordField
                  label="Confirm password"
                  placeholder="Type the password again"
                  value={confirm}
                  onChangeText={setConfirm}
                  shown={showPassword}
                  onToggle={() => setShowPassword((v) => !v)}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  aside={
                    confirm.length > 0 ? (
                      <Text
                        weight="medium"
                        style={{ fontSize: 11, color: confirm === password ? OK : BAD }}
                      >
                        {confirm === password ? '✓ Passwords match' : 'Not matching yet'}
                      </Text>
                    ) : undefined
                  }
                />
              )}
            </>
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
              style={[s.row, { minHeight: 36, gap: 8 }]}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 5,
                  borderWidth: 1.5,
                  borderColor: agreed ? c.lime : '#9AA3AF',
                  backgroundColor: agreed ? c.lime : c.white,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {agreed && <Icon name="checkmark" size={14} color={c.ink} />}
              </View>
              <Text style={{ fontSize: 11, color: c.muted, flex: 1 }}>
                I agree to the Terms of Service and Privacy Policy.
              </Text>
            </Pressable>
          )}
          {DEMO && sent && <Badge tone="blue">Demo only · use 123456. No SMS is sent.</Badge>}
          <ErrorText error={formError || send.error || verify.error} />
          <Button
            title={sent ? copy.finish : copy.start}
            icon="arrow-forward"
            onPress={submit}
            loading={send.isPending || verify.isPending}
            disabled={!sent && resendSeconds > 0}
          />
          <Text style={{ color: c.muted, fontSize: 10, textAlign: 'center', marginTop: -4 }}>
            {sent
              ? expired
                ? 'This code has expired. Request another code below.'
                : 'Codes expire after five minutes. Requesting another code replaces the previous one.'
              : copy.hint}
          </Text>
          {!sent && resendSeconds > 0 && (
            <Text style={{ color: c.muted, fontSize: 12, textAlign: 'center' }}>
              Request another code in {resendSeconds}s.
            </Text>
          )}
          {!sent && send.error instanceof ApiError && [0, 503].includes(send.error.status) && (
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
                title="Back"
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
        {!sent && mode === 'reset' && (
          <Button title="Back to log in" variant="ghost" onPress={() => switchMode('login')} />
        )}
        {!sent && mode !== 'reset' && (
          <>
            <Card style={{ backgroundColor: c.limePale, borderWidth: 0, padding: 12 }}>
              <Row>
                <View style={{ flex: 1 }}>
                  <Text weight="bold" style={{ fontSize: 12 }}>
                    {register ? 'Already have an account?' : 'New to Kheldim?'}
                  </Text>
                  <Text style={{ fontSize: 10, color: c.muted }}>
                    {register
                      ? 'Log in with your number and password.'
                      : 'Create an account to book and play.'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={register ? 'Log in' : 'Create account'}
                  onPress={() => switchMode(register ? 'login' : 'register')}
                  hitSlop={6}
                  style={{
                    minHeight: 36,
                    justifyContent: 'center',
                    paddingHorizontal: 14,
                    borderRadius: 999,
                    backgroundColor: c.lime,
                  }}
                >
                  <Text weight="bold" style={{ fontSize: 11 }}>
                    {register ? 'Log In' : 'Create Account'} →
                  </Text>
                </Pressable>
              </Row>
            </Card>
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
                    minHeight: 56,
                    justifyContent: 'center',
                    alignItems: 'center',
                    gap: 3,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 8,
                  }}
                >
                  <Icon name={provider.icon} size={21} color={provider.color} />
                  <Text style={{ fontSize: 10 }}>{provider.label}</Text>
                </Pressable>
              ))}
            </Row>
          </>
        )}
        <Text style={{ color: c.muted, textAlign: 'center', fontSize: 10, lineHeight: 17 }}>
          By continuing, you agree to our Terms of Service,{'\n'}Privacy Policy and Cancellation
          Policy.
        </Text>
        {owner && !DEMO && (
          <Text style={s.muted}>
            Turf owners and staff: create your account with the number your venue registered.
          </Text>
        )}
        <Button title="Explore first" variant="ghost" onPress={() => router.replace('/')} />
      </KeyboardAvoidingView>
    </Page>
  );
}
