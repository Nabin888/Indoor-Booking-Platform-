'use client';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Permission } from '@kheldim/domain';
import { AdminApiError, api, registerStepUp } from '@/lib/client';
import { Button, Dialog, Field } from './ui';
import { Icon } from './icons';

export type Admin = {
  id: string;
  email: string;
  name: string;
  role: 'SUPER_ADMIN' | 'PLATFORM_MANAGER' | 'SPECIALIST_ADMIN';
  permissions: Permission[];
  /** Server setting: when false, sign-in and confirmations use the password only. */
  mfaRequired: boolean;
  mfaEnabled: boolean;
  recoveryCodesLeft: number;
  lastLoginAt: string | null;
};
type Toast = { id: number; text: string; tone: 'ok' | 'error' };
type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  /** 'required' asks for a written reason that is stored in the audit log. */
  reason?: 'required' | 'optional';
  reasonLabel?: string;
};
type Context = {
  admin: Admin;
  can: (permission: Permission) => boolean;
  toast: (text: string, tone?: Toast['tone']) => void;
  confirm: (options: ConfirmOptions) => Promise<{ reason: string } | null>;
};
const PortalContext = createContext<Context | null>(null);
export function usePortal() {
  const value = useContext(PortalContext);
  if (!value) throw new Error('usePortal outside provider');
  return value;
}
/** Runs a mutation with consistent success/error toasts and refreshes cached data. */
export function useAction() {
  const { toast } = usePortal();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(work: () => Promise<T>, success?: string | ((result: T) => string)) => {
      setBusy(true);
      try {
        const result = await work();
        if (success) toast(typeof success === 'function' ? success(result) : success);
        await client.invalidateQueries();
        return result;
      } catch (error) {
        if (!(error instanceof AdminApiError && error.code === 'STEP_UP_CANCELLED'))
          toast(error instanceof Error ? error.message : 'Something went wrong.', 'error');
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [client, toast],
  );
  return { run, busy };
}

export function PublicProviders({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function PortalProviders({ admin, children }: { admin: Admin; children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15000,
            retry: (n, e) => n < 1 && !(e instanceof AdminApiError && e.status < 500),
          },
        },
      }),
  );
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<
    (ConfirmOptions & { resolve: (r: { reason: string } | null) => void }) | null
  >(null);
  const [pendingStepUp, setPendingStepUp] = useState<((ok: boolean) => void) | null>(null);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(
      () => setToasts((t) => t.filter((x) => x.id !== id)),
      tone === 'error' ? 7000 : 4000,
    );
  }, []);
  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<{ reason: string } | null>((resolve) =>
        setPendingConfirm({ ...options, resolve }),
      ),
    [],
  );
  useEffect(() => {
    registerStepUp(() => new Promise<boolean>((resolve) => setPendingStepUp(() => resolve)));
    return () => registerStepUp(null);
  }, []);
  const value = useMemo(
    () => ({ admin, can: (p: Permission) => admin.permissions.includes(p), toast, confirm }),
    [admin, toast, confirm],
  );
  return (
    <QueryClientProvider client={client}>
      <PortalContext.Provider value={value}>
        {children}
        {pendingConfirm && (
          <ConfirmDialog
            options={pendingConfirm}
            onDone={(result) => {
              pendingConfirm.resolve(result);
              setPendingConfirm(null);
            }}
          />
        )}
        {pendingStepUp && (
          <StepUpDialog
            mfa={admin.mfaRequired}
            onDone={(ok) => {
              pendingStepUp(ok);
              setPendingStepUp(null);
            }}
          />
        )}
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={['toast', t.tone === 'error' && 'error'].filter(Boolean).join(' ')}
              role={t.tone === 'error' ? 'alert' : 'status'}
            >
              <Icon name={t.tone === 'error' ? 'alert' : 'check'} size={16} />
              <span>{t.text}</span>
            </div>
          ))}
        </div>
      </PortalContext.Provider>
    </QueryClientProvider>
  );
}

function ConfirmDialog({
  options,
  onDone,
}: {
  options: ConfirmOptions;
  onDone: (r: { reason: string } | null) => void;
}) {
  const [reason, setReason] = useState('');
  const short = options.reason === 'required' && reason.trim().length < 3;
  return (
    <Dialog
      title={options.title}
      description={options.description}
      onClose={() => onDone(null)}
      footer={
        <>
          <Button data-close onClick={() => onDone(null)}>
            Cancel
          </Button>
          <Button
            variant={options.danger ? 'danger' : 'primary'}
            disabled={short}
            onClick={() => onDone({ reason: reason.trim() })}
          >
            {options.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      {options.reason && (
        <Field
          label={
            options.reasonLabel ??
            (options.reason === 'required' ? 'Reason (kept in the audit log)' : 'Note (optional)')
          }
        >
          <textarea
            className="textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        </Field>
      )}
    </Dialog>
  );
}

/** Re-confirms identity for sensitive actions: password, or authenticator code when required. */
function StepUpDialog({ mfa, onDone }: { mfa: boolean; onDone: (ok: boolean) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = mfa ? /^\d{6}$/.test(value) : value.length > 0;
  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api('auth/step-up', {
        body: mfa ? { code: value } : { password: value },
        public: true,
      });
      onDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work. Try again.');
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Confirm it’s you"
      description={
        mfa
          ? 'This action is sensitive. Enter the current 6-digit code from your authenticator app.'
          : 'This action is sensitive. Enter your password to continue.'
      }
      onClose={() => onDone(false)}
      footer={
        <>
          <Button data-close onClick={() => onDone(false)}>
            Cancel
          </Button>
          <Button variant="primary" busy={busy} disabled={!ready} onClick={submit}>
            Confirm
          </Button>
        </>
      }
    >
      <Field label={mfa ? 'Authenticator code' : 'Password'} error={error}>
        {mfa ? (
          <input
            className="input num"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && ready && submit()}
          />
        ) : (
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ready && submit()}
          />
        )}
      </Field>
    </Dialog>
  );
}
