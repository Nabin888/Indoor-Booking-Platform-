'use client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import {
  assignablePermissions,
  PERMISSION_PRESETS,
  PERMISSIONS,
  type AdminRole,
  type Permission,
  type PermissionPreset,
} from '@kheldim/domain';
import { api } from '@/lib/client';
import { ago, when } from '@/lib/format';
import { useAction, usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { Button, Dialog, Field, PageHeader, StatusBadge } from '@/components/ui';

type Staff = {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  status: string;
  permissions: Permission[];
  grantedPermissions: string[];
  mfaEnabled: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  activeSessions?: number;
};
const ROLE_LABEL: Record<AdminRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  PLATFORM_MANAGER: 'Platform Manager',
  SPECIALIST_ADMIN: 'Specialist',
};
const PRESET_LABEL: Record<PermissionPreset, string> = {
  PLATFORM_MANAGER: 'Platform manager defaults',
  VENUE_VERIFICATION: 'Venue verification',
  MARKETING: 'Marketing',
  FINANCE: 'Finance',
  SUPPORT: 'Customer support',
};
const GROUPS = [...new Set(Object.values(PERMISSIONS).map((p) => p.group))];

function StaffPage() {
  const { admin, can, confirm } = usePortal();
  const { run, busy } = useAction();
  const params = useSearchParams();
  const [inviting, setInviting] = useState(!!params.get('invite'));
  const [editing, setEditing] = useState<Staff | null>(null);
  const [link, setLink] = useState<{ title: string; url: string; expiresAt: string } | null>(null);
  const list = useQuery({ queryKey: ['staff'], queryFn: () => api<Staff[]>('staff') });
  const manage = can('admin.users.manage');
  async function status(s: Staff, suspend: boolean) {
    const answer = await confirm({
      title: `${suspend ? 'Suspend' : 'Reactivate'} ${s.name}?`,
      description: suspend
        ? 'They are signed out immediately and cannot sign in.'
        : 'They can sign in again with their existing sign-in details.',
      confirmLabel: suspend ? 'Suspend' : 'Reactivate',
      danger: suspend,
      reason: 'required',
    });
    if (answer)
      await run(
        () =>
          api(`staff/${s.id}/${suspend ? 'suspend' : 'reactivate'}`, {
            body: { reason: answer.reason },
          }),
        suspend ? 'Staff member suspended' : 'Staff member reactivated',
      );
  }
  async function reset(s: Staff) {
    const answer = await confirm({
      title: `Send a reset link to ${s.name}?`,
      description: `The link lets them set a new password${admin.mfaRequired ? ' and authenticator' : ''}. Their current sign-in keeps working until they use it. Share it privately; it works once and expires in 24 hours.`,
      confirmLabel: 'Create reset link',
      reason: 'required',
    });
    if (!answer) return;
    const result = await run(() =>
      api<{ setupUrl: string; expiresAt: string }>(`staff/${s.id}/reset`, {
        body: { reason: answer.reason },
      }),
    );
    if (result)
      setLink({
        title: `Reset link for ${s.name}`,
        url: result.setupUrl,
        expiresAt: result.expiresAt,
      });
  }
  async function revoke(s: Staff) {
    const answer = await confirm({
      title: `Sign ${s.name} out everywhere?`,
      confirmLabel: 'Revoke sessions',
      danger: true,
      reason: 'required',
    });
    if (answer)
      await run(
        () => api(`staff/${s.id}/sessions`, { method: 'DELETE', body: { reason: answer.reason } }),
        'Sessions revoked',
      );
  }
  return (
    <>
      <PageHeader
        title="Staff & permissions"
        description={`Every staff account signs in with a password${admin.mfaRequired ? ' and an authenticator app' : ''}. Nobody can change their own access, and the last Super Admin cannot be removed.`}
        actions={
          manage && (
            <Button variant="primary" icon="plus" onClick={() => setInviting(true)}>
              Invite staff
            </Button>
          )
        }
      />
      <DataTable
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        retry={() => list.refetch()}
        rowKey={(r) => r.id}
        empty={{ title: 'No staff yet' }}
        columns={[
          {
            key: 'name',
            header: 'Name',
            sort: (r) => r.name,
            render: (r) => (
              <div>
                <strong>{r.name}</strong>
                {r.id === admin.id && (
                  <span className="badge info" style={{ marginLeft: 6 }}>
                    You
                  </span>
                )}
                <div className="small muted">{r.email}</div>
              </div>
            ),
          },
          { key: 'role', header: 'Role', sort: (r) => r.role, render: (r) => ROLE_LABEL[r.role] },
          {
            key: 'status',
            header: 'Status',
            sort: (r) => r.status,
            render: (r) => (
              <span className="row" style={{ gap: 4 }}>
                <StatusBadge status={r.status} />
                {r.lockedUntil && new Date(r.lockedUntil) > new Date() && (
                  <span className="badge warn">Locked</span>
                )}
              </span>
            ),
          },
          {
            key: 'access',
            header: 'Access',
            render: (r) => (
              <span className="small">
                {r.role === 'SUPER_ADMIN' ? 'Everything' : `${r.permissions.length} permissions`}
              </span>
            ),
          },
          ...(admin.mfaRequired
            ? [
                {
                  key: 'mfa',
                  header: '2-step',
                  optional: true,
                  render: (r: Staff) =>
                    r.mfaEnabled ? 'On' : <span className="muted">Not set up</span>,
                },
              ]
            : []),
          {
            key: 'login',
            header: 'Last sign-in',
            sort: (r) => r.lastLoginAt,
            render: (r) => (
              <span className="muted" title={when(r.lastLoginAt)}>
                {ago(r.lastLoginAt)}
              </span>
            ),
          },
          {
            key: 'sessions',
            header: 'Sessions',
            align: 'right',
            optional: true,
            render: (r) => <span className="num">{r.activeSessions ?? 0}</span>,
          },
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (r) =>
              !manage || r.id === admin.id ? null : (
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button size="sm" onClick={() => setEditing(r)}>
                    Access
                  </Button>
                  <Button size="sm" busy={busy} onClick={() => reset(r)}>
                    {r.status === 'INVITED' ? 'New invite link' : 'Reset sign-in'}
                  </Button>
                  {r.status === 'ACTIVE' && (
                    <Button size="sm" busy={busy} onClick={() => revoke(r)}>
                      Sign out
                    </Button>
                  )}
                  {r.status === 'ACTIVE' && (
                    <Button size="sm" variant="danger" busy={busy} onClick={() => status(r, true)}>
                      Suspend
                    </Button>
                  )}
                  {r.status === 'SUSPENDED' && (
                    <Button size="sm" busy={busy} onClick={() => status(r, false)}>
                      Reactivate
                    </Button>
                  )}
                </div>
              ),
          },
        ]}
      />
      {inviting && <AccessDialog onClose={() => setInviting(false)} onLink={setLink} />}
      {editing && (
        <AccessDialog staff={editing} onClose={() => setEditing(null)} onLink={setLink} />
      )}
      {link && (
        <Dialog
          title={link.title}
          description={`Send this privately (for example by phone or a secure chat). It works once and expires ${when(link.expiresAt)}. It will not be shown again.`}
          onClose={() => setLink(null)}
          footer={
            <>
              <Button onClick={() => navigator.clipboard.writeText(link.url)}>Copy link</Button>
              <Button variant="primary" data-close onClick={() => setLink(null)}>
                Done
              </Button>
            </>
          }
        >
          <div className="code" style={{ padding: 10, overflowWrap: 'anywhere' }}>
            {link.url}
          </div>
        </Dialog>
      )}
    </>
  );
}

function AccessDialog({
  staff,
  onClose,
  onLink,
}: {
  staff?: Staff;
  onClose: () => void;
  onLink: (l: { title: string; url: string; expiresAt: string }) => void;
}) {
  const { admin, can } = usePortal();
  const { run, busy } = useAction();
  const superAdmin = can('admin.roles.manage');
  const roles: AdminRole[] = superAdmin
    ? ['SUPER_ADMIN', 'PLATFORM_MANAGER', 'SPECIALIST_ADMIN']
    : ['SPECIALIST_ADMIN'];
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<AdminRole>(staff?.role ?? 'SPECIALIST_ADMIN');
  const [granted, setGranted] = useState<Set<string>>(
    new Set(staff?.grantedPermissions ?? PERMISSION_PRESETS.VENUE_VERIFICATION),
  );
  const [reason, setReason] = useState('');
  const allowed = assignablePermissions(role).filter((p) => admin.permissions.includes(p));
  async function save() {
    const permissions =
      role === 'SUPER_ADMIN' ? [] : [...granted].filter((p) => allowed.includes(p as Permission));
    if (staff) {
      const result = await run(
        () =>
          api(`staff/${staff.id}`, {
            method: 'PATCH',
            body: { ...(role !== staff.role ? { role } : {}), permissions, reason },
          }),
        'Access updated',
      );
      if (result) onClose();
      return;
    }
    const result = await run(
      () =>
        api<{ setupUrl: string; expiresAt: string }>('staff', {
          body: { email, name, role, permissions },
        }),
      'Invitation created',
    );
    if (result) {
      onClose();
      onLink({
        title: `Invitation for ${name}`,
        url: result.setupUrl,
        expiresAt: result.expiresAt,
      });
    }
  }
  return (
    <Dialog
      wide
      title={staff ? `Access for ${staff.name}` : 'Invite a staff member'}
      description={
        staff
          ? 'Role changes sign the person out so the new access applies immediately.'
          : `You will get a one-time setup link to send them. They choose their own password${admin.mfaRequired ? ' and set up an authenticator' : ''}.`
      }
      onClose={onClose}
      footer={
        <>
          <Button data-close onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            busy={busy}
            disabled={
              staff ? reason.trim().length < 3 : !email.includes('@') || name.trim().length < 2
            }
            onClick={save}
          >
            {staff ? 'Save access' : 'Create invitation'}
          </Button>
        </>
      }
    >
      {!staff && (
        <div className="grid-2">
          <Field label="Full name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Work email">
            <input
              className="input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        </div>
      )}
      <div className="grid-2">
        <Field
          label="Role"
          hint={
            superAdmin ? undefined : 'Only a Super Admin can assign manager or Super Admin roles.'
          }
        >
          <select
            className="select"
            value={role}
            disabled={!superAdmin && !!staff}
            onChange={(e) => setRole(e.target.value as AdminRole)}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
            {staff && !roles.includes(staff.role) && (
              <option value={staff.role}>{ROLE_LABEL[staff.role]}</option>
            )}
          </select>
        </Field>
        {role !== 'SUPER_ADMIN' && (
          <Field label="Start from a preset">
            <select
              className="select"
              defaultValue=""
              onChange={(e) =>
                e.target.value &&
                setGranted(new Set(PERMISSION_PRESETS[e.target.value as PermissionPreset]))
              }
            >
              <option value="">Choose…</option>
              {(Object.keys(PERMISSION_PRESETS) as PermissionPreset[]).map((p) => (
                <option key={p} value={p}>
                  {PRESET_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      {role === 'SUPER_ADMIN' ? (
        <div className="alert warn">
          Super Admins have every permission, including managing other Super Admins, platform
          settings and finance. Keep this role to two or three trusted people.
        </div>
      ) : (
        <div className="grid-2" style={{ gap: 12 }}>
          {GROUPS.map((group) => {
            const items = (
              Object.entries(PERMISSIONS) as [Permission, { label: string; group: string }][]
            ).filter(([, p]) => p.group === group);
            return (
              <fieldset
                key={group}
                className="card card-pad"
                style={{ border: '1px solid var(--border)' }}
              >
                <legend className="small" style={{ fontWeight: 600, padding: '0 4px' }}>
                  {group}
                </legend>
                {items.map(([key, p]) => {
                  const grantable = allowed.includes(key);
                  return (
                    <label
                      key={key}
                      className="check"
                      style={{ padding: '3px 0', opacity: grantable ? 1 : 0.5 }}
                      title={grantable ? key : 'You cannot grant this permission'}
                    >
                      <input
                        type="checkbox"
                        disabled={!grantable}
                        checked={granted.has(key) && grantable}
                        onChange={() =>
                          setGranted((g) => {
                            const next = new Set(g);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          })
                        }
                      />
                      <span>{p.label}</span>
                    </label>
                  );
                })}
              </fieldset>
            );
          })}
        </div>
      )}
      {staff && (
        <Field label="Reason (kept in the audit log)">
          <textarea
            className="textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
    </Dialog>
  );
}
export default function Page() {
  return (
    <Suspense>
      <StaffPage />
    </Suspense>
  );
}
