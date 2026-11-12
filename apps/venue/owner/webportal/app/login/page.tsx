'use client';
import { Suspense, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { PASSWORD_RULES, passwordProblems } from '@kheldim/domain';
import { session } from '@/lib/client';
import { Logo } from '@/components/icons';
import { Button } from '@/components/ui';

const SPORTS = ['Futsal', 'Cricsal', 'Basketball', 'Badminton', 'Swimming', 'Table tennis'];
const BOARD = [
  ['LIVE', 'App and counter bookings sync instantly'],
  ['POS', 'Walk-in sales in seconds'],
  ['PAY', 'Cash · eSewa QR · Card · Bank'],
  ['CAL', 'Every court, hour by hour'],
];
const still = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Night-match backdrop: floodlit pitch, rolling ball, rotating sport. Purely decorative. */
function Arena() {
  const [sport, setSport] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (still()) return;
    const t = setInterval(() => setSport((i) => (i + 1) % SPORTS.length), 2200);
    return () => clearInterval(t);
  }, []);
  return (
    <section
      ref={ref}
      className="arena"
      aria-hidden
      onPointerMove={(e) => {
        if (still() || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        ref.current.style.setProperty('--tx', String((e.clientX - r.left) / r.width - 0.5));
        ref.current.style.setProperty('--ty', String((e.clientY - r.top) / r.height - 0.5));
      }}
    >
      <div className="arena-lights">
        <span />
        <span />
      </div>
      <div className="arena-copy">
        <div className="arena-brand">
          <span className="arena-logo">
            <Logo size={26} />
          </span>
          Kheldim <em>Owner</em>
        </div>
        <h2>
          Run your
          <span className="arena-sport" key={sport}>
            {SPORTS[sport]}
          </span>
          arena.
        </h2>
        <p>
          Bookings, walk-ins and payments for every court, live on the counter and in your pocket.
        </p>
      </div>
      <div className="pitch-wrap">
        <svg className="pitch" viewBox="0 0 400 240">
          <rect x="6" y="6" width="388" height="228" rx="10" />
          <line x1="200" y1="6" x2="200" y2="234" />
          <circle cx="200" cy="120" r="34" />
          <circle cx="200" cy="120" r="2.5" className="spot" />
          <path d="M6 70h46a10 10 0 0 1 10 10v80a10 10 0 0 1-10 10H6" />
          <path d="M394 70h-46a10 10 0 0 0-10 10v80a10 10 0 0 0 10 10h46" />
          <rect x="0" y="98" width="6" height="44" className="goal" />
          <rect x="394" y="98" width="6" height="44" className="goal" />
        </svg>
        <span className="ball" />
        <span className="ball-shadow" />
      </div>
      <ul className="board">
        {BOARD.map(([tag, text], i) => (
          <li key={tag} style={{ '--i': i } as CSSProperties}>
            <b>{tag}</b>
            {text}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Login() {
  const params = useSearchParams();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [goal, setGoal] = useState(false);
  const next = params.get('next');
  const target = next && /^\/(?!\/)[\w\-/?=&%.]*$/.test(next) ? next : '/';
  const reset = mode === 'reset';
  const weak = reset ? passwordProblems(password) : [];
  const ready = sent
    ? code.length === 6
    : phone.length === 10 && (reset ? !weak.length && password === confirm : password.length > 0);
  function switchMode(m: 'login' | 'reset') {
    setMode(m);
    setSent(false);
    setCode('');
    setPassword('');
    setConfirm('');
    setError(null);
  }
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (!sent) {
        await session(reset ? 'reset-start' : 'start', reset ? { phone } : { phone, password });
        setSent(true);
      } else {
        await session(
          reset ? 'reset-verify' : 'verify',
          reset ? { phone, code, password } : { phone, code },
        );
        setGoal(true);
        setTimeout(() => window.location.assign(target), still() ? 0 : 900);
        return;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    }
    setBusy(false);
  }
  return (
    <main className="auth-arena">
      <Arena />
      <div className="auth-side">
        <form
          className={`auth-panel ${error ? 'shake' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <ol className="kickoff" aria-label="Sign-in steps">
            <li className={!sent ? 'on' : 'done'}>
              {reset ? 'New password' : 'Number & password'}
            </li>
            <li className={sent ? 'on' : ''}>SMS code</li>
            <li className={goal ? 'done' : ''}>Workspace</li>
          </ol>
          <div>
            <h1>
              {sent ? 'Check your phone' : reset ? 'Reset your password' : 'Welcome back, coach'}
            </h1>
            <p className="muted" style={{ marginTop: 6 }}>
              {sent
                ? `Enter the 6-digit code we texted to +977 ${phone}.`
                : reset
                  ? 'Choose a new password. We will text a code to confirm it is you.'
                  : 'Log in with your mobile number and password. Then we text you a code.'}
            </p>
          </div>
          {error && (
            <div className="alert danger" role="alert">
              {error}
            </div>
          )}
          {!sent ? (
            <>
              <label className="field">
                <span>Mobile number</span>
                <span className="phone-input">
                  <span className="cc">+977</span>
                  <input
                    className="input num"
                    inputMode="tel"
                    autoComplete="tel-national"
                    placeholder="98XXXXXXXX"
                    aria-label="Mobile number"
                    required
                    autoFocus
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                  />
                </span>
              </label>
              <label className="field">
                <span>{reset ? 'New password' : 'Password'}</span>
                <input
                  className="input"
                  type={show ? 'text' : 'password'}
                  autoComplete={reset ? 'new-password' : 'current-password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              {reset && (
                <>
                  <ul className="pw-rules" aria-label="Password requirements">
                    {PASSWORD_RULES.map((r) => (
                      <li key={r.id} className={r.test(password) ? 'met' : ''}>
                        {r.label}
                      </li>
                    ))}
                  </ul>
                  <label className="field">
                    <span>Confirm new password</span>
                    <input
                      className="input"
                      type={show ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                    {confirm && (
                      <small className={confirm === password ? 'ok-text' : 'bad-text'}>
                        {confirm === password ? '✓ Passwords match' : 'Passwords do not match yet'}
                      </small>
                    )}
                  </label>
                </>
              )}
              <div className="spread small">
                <label className="row" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={show}
                    onChange={(e) => setShow(e.target.checked)}
                  />
                  Show password
                </label>
                {!reset && (
                  <button type="button" className="link-btn" onClick={() => switchMode('reset')}>
                    Forgot password?
                  </button>
                )}
              </div>
            </>
          ) : (
            <label className="field">
              <span>Verification code</span>
              <span className="otp">
                <input
                  aria-label="Verification code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                {Array.from({ length: 6 }, (_, i) => (
                  <span
                    key={i}
                    aria-hidden
                    className={`digit ${code[i] ? 'filled' : ''} ${i === code.length ? 'cursor' : ''}`}
                  >
                    {code[i] ?? ''}
                  </span>
                ))}
              </span>
            </label>
          )}
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="kick"
            busy={busy || goal}
            disabled={!ready}
          >
            {sent
              ? reset
                ? 'Verify and save password'
                : 'Verify and open workspace'
              : reset
                ? 'Send code'
                : 'Continue'}
          </Button>
          {sent && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSent(false);
                setCode('');
                setError(null);
              }}
            >
              Back
            </button>
          )}
          {reset && !sent && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => switchMode('login')}
            >
              Back to log in
            </button>
          )}
          <p className="small muted">
            New owner or staff? First create your account in the Kheldim app (Create Account) with
            the number your venue registered, then log in here.
          </p>
        </form>
      </div>
      {goal && (
        <div className="goal" role="status">
          <span className="goal-ball" aria-hidden />
          <strong>Kick-off!</strong>
          <span>Opening your workspace…</span>
        </div>
      )}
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
