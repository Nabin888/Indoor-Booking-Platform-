'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { session } from '@/lib/client';
import { Button, Field } from '@/components/ui';

function Login() {
  const params = useSearchParams();
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only same-site relative paths are honoured after sign-in.
  const next = params.get('next');
  const target = next && /^\/(?!\/)[\w\-/?=&%.]*$/.test(next) ? next : '/';

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (step === 'password') {
        const result = await session<{ challenge?: string; admin?: unknown }>('login', {
          email,
          password,
        });
        // Without two-step sign-in the session cookie is already set.
        if (!result.challenge) {
          window.location.assign(target);
          return;
        }
        setChallenge(result.challenge);
        setPassword('');
        setStep('code');
      } else {
        await session('mfa', recovery ? { challenge, recoveryCode: code } : { challenge, code });
        window.location.assign(target);
        return;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
      if (step === 'code' && /expired/i.test(String((e as Error).message))) setStep('password');
    }
    setBusy(false);
  }
  return (
    <main className="auth">
      <form
        className="card auth-card"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="row" style={{ gap: 10 }}>
          <span className="brand-mark">K</span>
          <strong>Kheldim Admin</strong>
        </div>
        <div>
          <h1>{step === 'password' ? 'Sign in' : 'Two-step verification'}</h1>
          <p className="muted" style={{ marginTop: 4 }}>
            {step === 'password'
              ? 'Staff access only. Every action is recorded.'
              : recovery
                ? 'Enter one of your unused recovery codes.'
                : 'Enter the 6-digit code from your authenticator app.'}
          </p>
        </div>
        {params.get('next') && step === 'password' && !error && (
          <div className="alert">Your session ended. Sign in to continue.</div>
        )}
        {error && (
          <div className="alert danger" role="alert">
            {error}
          </div>
        )}
        {step === 'password' ? (
          <>
            <Field label="Work email">
              <input
                className="input"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field label="Password">
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </>
        ) : (
          <Field label={recovery ? 'Recovery code' : 'Authenticator code'}>
            <input
              className="input num"
              autoFocus
              required
              autoComplete="one-time-code"
              inputMode={recovery ? 'text' : 'numeric'}
              maxLength={recovery ? 12 : 6}
              value={code}
              onChange={(e) =>
                setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ''))
              }
            />
          </Field>
        )}
        <Button type="submit" variant="primary" busy={busy}>
          {step === 'password' ? 'Sign in' : 'Verify and sign in'}
        </Button>
        {step === 'code' && (
          <div className="spread small">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setRecovery((v) => !v);
                setCode('');
              }}
            >
              {recovery ? 'Use authenticator code' : 'Use a recovery code'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setStep('password');
                setCode('');
                setError(null);
              }}
            >
              Start over
            </button>
          </div>
        )}
        <p className="small muted">Forgot your password? Ask a Super Admin for a reset link.</p>
      </form>
    </main>
  );
}
export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
