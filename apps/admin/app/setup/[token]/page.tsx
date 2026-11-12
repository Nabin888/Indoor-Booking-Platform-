'use client';
import { use, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '@/lib/client';
import { Button, Field } from '@/components/ui';

type Invite = { email: string; name: string; purpose: 'INVITE' | 'RESET'; mfa: boolean };
type Enrollment = { secret: string; otpauthUri: string; enrollment: string };

export default function SetupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [qr, setQr] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const described = await api<Invite>(`auth/setup/${token}`, { public: true });
        setInvite(described);
        // The authenticator step exists only when the server requires two-step sign-in.
        if (!described.mfa) return;
        const started = await api<Enrollment>(`auth/setup/${token}/mfa`, {
          method: 'POST',
          public: true,
        });
        setEnrollment(started);
        setQr(
          await QRCode.toDataURL(started.otpauthUri, {
            margin: 1,
            width: 360,
            errorCorrectionLevel: 'M',
          }),
        );
      } catch (e) {
        setFatal(e instanceof Error ? e.message : 'This link cannot be used.');
      }
    })();
  }, [token]);

  const mfa = !!invite?.mfa;
  async function submit() {
    if (!invite || (mfa && !enrollment)) return;
    if (password !== confirm) return setError('The two passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ recoveryCodes: string[] }>(`auth/setup/${token}`, {
        body: mfa ? { password, enrollment: enrollment!.enrollment, code } : { password },
        public: true,
      });
      setCodes(result.recoveryCodes);
      setPassword('');
      setConfirm('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Setup failed.');
    }
    setBusy(false);
  }

  if (fatal)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>Link unavailable</h1>
          <div className="alert danger">{fatal}</div>
          <p className="muted">
            Invite and reset links work once and expire. Ask a Super Admin to send a new one.
          </p>
        </div>
      </main>
    );
  if (codes && !codes.length)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>Password set</h1>
          <p className="muted">
            Your staff account is ready. Sign in with {invite?.email} and your new password.
          </p>
          <Button variant="primary" onClick={() => window.location.assign('/login')}>
            Continue to sign in
          </Button>
        </div>
      </main>
    );
  if (codes)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>Save your recovery codes</h1>
          <p className="muted">
            Each code signs you in once if you lose your authenticator. They are shown only now.
          </p>
          <div className="codes num">
            {codes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <div className="row">
            <Button size="sm" onClick={() => navigator.clipboard.writeText(codes.join('\n'))}>
              Copy
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob(
                    [`Kheldim Admin recovery codes for ${invite?.email}\n\n${codes.join('\n')}\n`],
                    { type: 'text/plain' },
                  ),
                );
                Object.assign(document.createElement('a'), {
                  href: url,
                  download: 'kheldim-admin-recovery-codes.txt',
                }).click();
                URL.revokeObjectURL(url);
              }}
            >
              Download
            </Button>
          </div>
          <label className="check">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I
            stored these codes somewhere safe
          </label>
          <Button
            variant="primary"
            disabled={!saved}
            onClick={() => window.location.assign('/login')}
          >
            Continue to sign in
          </Button>
        </div>
      </main>
    );
  return (
    <main className="auth">
      <form
        className="card auth-card"
        style={{ width: 'min(480px, 100%)' }}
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
          <h1>
            {invite?.purpose === 'RESET' ? 'Choose a new password' : 'Set up your staff account'}
          </h1>
          <p className="muted" style={{ marginTop: 4 }}>
            {invite ? `${invite.name} · ${invite.email}` : 'Checking your link…'}
          </p>
        </div>
        {error && (
          <div className="alert danger" role="alert">
            {error}
          </div>
        )}
        <Field label="New password" hint="At least 12 characters. A short sentence works well.">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            required
            minLength={12}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Field label="Repeat password">
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </Field>
        {mfa && (
          <>
            <div className="stack" style={{ gap: 8 }}>
              <strong>Two-step verification (required)</strong>
              <p className="small muted">
                Scan with Google Authenticator, Microsoft Authenticator, 1Password or similar.
              </p>
              <div
                className="row"
                style={{ alignItems: 'flex-start', gap: 16, flexWrap: 'nowrap' }}
              >
                {qr ? (
                  <img src={qr} alt="Authenticator setup QR code" className="qr" />
                ) : (
                  <div className="qr skeleton" />
                )}
                <div className="small" style={{ overflowWrap: 'anywhere' }}>
                  <span className="muted">Can’t scan? Enter this key:</span>
                  <div className="code" style={{ marginTop: 6, display: 'inline-block' }}>
                    {enrollment?.secret.match(/.{1,4}/g)?.join(' ')}
                  </div>
                </div>
              </div>
            </div>
            <Field label="Code from your authenticator">
              <input
                className="input num"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </Field>
          </>
        )}
        <Button
          type="submit"
          variant="primary"
          busy={busy}
          disabled={!invite || (mfa && (!enrollment || code.length !== 6))}
        >
          {mfa ? 'Finish setup' : 'Save password'}
        </Button>
      </form>
    </main>
  );
}
