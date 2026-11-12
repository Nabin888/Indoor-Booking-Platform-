'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/client';
import { ago, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { Button, Card, Dialog, Field, LoadingRows, PageHeader } from '@/components/ui';

type Session = {
  id: string;
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  userAgent: string | null;
};
const ROLE = {
  SUPER_ADMIN: 'Super Admin',
  PLATFORM_MANAGER: 'Platform Manager',
  SPECIALIST_ADMIN: 'Specialist',
} as const;

export default function AccountPage() {
  const { admin, toast } = usePortal();
  const { run, busy } = useAction();
  const sessions = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () => api<Session[]>('auth/sessions'),
  });
  const [password, setPassword] = useState({ current: '', next: '', code: '' });
  const [codes, setCodes] = useState<string[] | null>(null);
  const [regenCode, setRegenCode] = useState('');
  return (
    <>
      <PageHeader
        title="My account"
        description={`${admin.name} · ${admin.email} · ${ROLE[admin.role]}`}
      />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <Card title="Change password">
            <form
              className="stack"
              style={{ gap: 12 }}
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await run(
                  () =>
                    api('auth/password', {
                      body: {
                        currentPassword: password.current,
                        newPassword: password.next,
                        ...(admin.mfaRequired ? { code: password.code } : {}),
                      },
                    }),
                  'Password changed. Other sessions were signed out.',
                );
                if (ok !== undefined) setPassword({ current: '', next: '', code: '' });
              }}
            >
              <Field label="Current password">
                <input
                  className="input"
                  type="password"
                  autoComplete="current-password"
                  value={password.current}
                  onChange={(e) => setPassword({ ...password, current: e.target.value })}
                />
              </Field>
              <Field label="New password" hint="At least 12 characters">
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={password.next}
                  onChange={(e) => setPassword({ ...password, next: e.target.value })}
                />
              </Field>
              {admin.mfaRequired && (
                <Field label="Authenticator code">
                  <input
                    className="input num"
                    inputMode="numeric"
                    maxLength={6}
                    value={password.code}
                    onChange={(e) =>
                      setPassword({ ...password, code: e.target.value.replace(/\D/g, '') })
                    }
                  />
                </Field>
              )}
              <div>
                <Button
                  type="submit"
                  variant="primary"
                  busy={busy}
                  disabled={
                    !password.current ||
                    password.next.length < 12 ||
                    (admin.mfaRequired && password.code.length !== 6)
                  }
                >
                  Change password
                </Button>
              </div>
            </form>
          </Card>
          {admin.mfaRequired && (
            <Card title="Recovery codes">
              <div className="stack" style={{ gap: 12 }}>
                <p className="muted">
                  You have <strong>{admin.recoveryCodesLeft}</strong> unused recovery codes.
                  Generating new ones invalidates the old set.
                </p>
                <div className="row">
                  <input
                    className="input num"
                    style={{ width: 160 }}
                    placeholder="Authenticator code"
                    inputMode="numeric"
                    maxLength={6}
                    value={regenCode}
                    onChange={(e) => setRegenCode(e.target.value.replace(/\D/g, ''))}
                    aria-label="Authenticator code"
                  />
                  <Button
                    busy={busy}
                    disabled={regenCode.length !== 6}
                    onClick={async () => {
                      const r = await run(() =>
                        api<{ recoveryCodes: string[] }>('auth/recovery-codes', {
                          body: { code: regenCode },
                        }),
                      );
                      setRegenCode('');
                      if (r) setCodes(r.recoveryCodes);
                    }}
                  >
                    Generate new codes
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
        <Card title="Signed-in sessions" pad={false}>
          {!sessions.data ? (
            <LoadingRows rows={3} />
          ) : (
            <table className="data">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Last active</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sessions.data.map((s) => (
                  <tr key={s.id}>
                    <td className="small" style={{ maxWidth: 240 }}>
                      {s.current && (
                        <span className="badge info" style={{ marginRight: 6 }}>
                          This device
                        </span>
                      )}
                      {s.userAgent?.slice(0, 80) ?? 'Unknown device'}
                    </td>
                    <td className="small">{ago(s.lastSeenAt)}</td>
                    <td className="small">{when(s.expiresAt)}</td>
                    <td className="right">
                      {!s.current && (
                        <Button
                          size="sm"
                          busy={busy}
                          onClick={() =>
                            run(
                              () => api(`auth/sessions/${s.id}`, { method: 'DELETE' }),
                              'Session signed out',
                            )
                          }
                        >
                          Sign out
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small muted card-pad">
            Sessions end after 30 minutes without activity and after 12 hours at most.
          </p>
        </Card>
      </div>
      {codes && (
        <Dialog
          title="New recovery codes"
          description="Store these somewhere safe. They are shown only now."
          onClose={() => setCodes(null)}
          footer={
            <>
              <Button
                onClick={() => {
                  void navigator.clipboard.writeText(codes.join('\n'));
                  toast('Copied');
                }}
              >
                Copy
              </Button>
              <Button variant="primary" data-close onClick={() => setCodes(null)}>
                Done
              </Button>
            </>
          }
        >
          <div className="codes num">
            {codes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
        </Dialog>
      )}
    </>
  );
}
