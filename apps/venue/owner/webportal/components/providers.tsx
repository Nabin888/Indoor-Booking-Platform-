'use client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, PosError } from '@/lib/client';
import { Button, Dialog, Field } from './ui';

export type Role = 'OWNER' | 'MANAGER' | 'CASHIER';
export type Workspace = {
  id: string;
  name: string;
  city: string;
  location: string;
  image: string;
  status: string;
  role: Role;
};
type Toast = { id: number; text: string; tone: 'ok' | 'error' };
type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  reason?: boolean;
};
type Ctx = {
  me: { name: string; phone: string };
  venues: Workspace[];
  venue: Workspace;
  setVenue: (id: string) => void;
  /** At least this role at the selected venue. The API enforces the same rule. */
  can: (min: Role) => boolean;
  toast: (text: string, tone?: Toast['tone']) => void;
  confirm: (o: ConfirmOptions) => Promise<{ reason: string } | null>;
  /** True while live updates are connected. */
  live: boolean;
};
const Context = createContext<Ctx | null>(null);
export function usePos() {
  const value = useContext(Context);
  if (!value) throw new Error('usePos outside provider');
  return value;
}
const LEVEL: Record<Role, number> = { CASHIER: 1, MANAGER: 2, OWNER: 3 };

/** Runs a mutation with a toast and refreshes every cached view. */
export function useAction() {
  const { toast } = usePos();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T,>(work: () => Promise<T>, success?: string | ((r: T) => string)) => {
      setBusy(true);
      try {
        const result = await work();
        if (success) toast(typeof success === 'function' ? success(result) : success);
        await client.invalidateQueries();
        return result;
      } catch (error) {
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

/**
 * Refreshes this venue's views the moment a court hour changes anywhere: a player booking in the
 * app, another counter, or the phone POS. Polling stays on as the fallback.
 */
function useLiveVenue(venueId: string | undefined) {
  const client = useQueryClient();
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!venueId || typeof EventSource === 'undefined') return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let opened = false;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(
        () => void client.invalidateQueries({ predicate: (q) => q.queryKey.includes(venueId) }),
        250,
      );
    };
    const source = new EventSource(`/api/live?venue=${encodeURIComponent(venueId)}`);
    source.addEventListener('availability', refresh);
    source.onopen = () => {
      setLive(true);
      // Catch up on anything missed while reconnecting.
      if (opened) refresh();
      opened = true;
    };
    source.onerror = () => setLive(false);
    return () => {
      clearTimeout(timer);
      source.close();
      setLive(false);
    };
  }, [venueId, client]);
  return live;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15000,
            retry: (n, e) => n < 1 && !(e instanceof PosError && e.status < 500),
          },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export function Workspace({ children }: { children: ReactNode }) {
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ name: string; phone: string }>('me'),
  });
  const venues = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api<Workspace[]>('workspaces'),
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<
    (ConfirmOptions & { resolve: (r: { reason: string } | null) => void }) | null
  >(null);
  useEffect(() => {
    try {
      setSelected(localStorage.getItem('kheldim.pos.venue'));
    } catch {
      /* Preference only. */
    }
  }, []);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(
      () => setToasts((t) => t.filter((x) => x.id !== id)),
      tone === 'error' ? 7000 : 3500,
    );
  }, []);
  const confirm = useCallback(
    (o: ConfirmOptions) =>
      new Promise<{ reason: string } | null>((resolve) => setPending({ ...o, resolve })),
    [],
  );
  const list = venues.data ?? [];
  const venue =
    list.find((v) => v.id === selected) ?? list.find((v) => v.status === 'APPROVED') ?? list[0];
  const live = useLiveVenue(venue?.id);
  const value = useMemo(
    () =>
      venue && me.data
        ? {
            me: me.data,
            venues: list,
            venue,
            setVenue: (id: string) => {
              setSelected(id);
              try {
                localStorage.setItem('kheldim.pos.venue', id);
              } catch {
                /* Preference only. */
              }
            },
            can: (min: Role) => LEVEL[venue.role] >= LEVEL[min],
            toast,
            confirm,
            live,
          }
        : null,
    [venue, me.data, list, toast, confirm, live],
  );
  if (venues.error || me.error)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>Cannot open the POS</h1>
          <p className="muted">
            {(venues.error ?? me.error) instanceof Error
              ? (venues.error ?? me.error)!.message
              : 'Try again.'}
          </p>
        </div>
      </main>
    );
  if (!value)
    return (
      <main className="auth">
        <div className="skeleton" style={{ width: 280, height: 18 }} />
      </main>
    );
  return (
    <Context.Provider value={value}>
      {children}
      {pending && (
        <ConfirmDialog
          options={pending}
          onDone={(r) => {
            pending.resolve(r);
            setPending(null);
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
            {t.text}
          </div>
        ))}
      </div>
    </Context.Provider>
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
            disabled={options.reason && reason.trim().length < 3}
            onClick={() => onDone({ reason: reason.trim() })}
          >
            {options.confirmLabel ?? 'Confirm'}
          </Button>
        </>
      }
    >
      {options.reason && (
        <Field label="Reason">
          <textarea
            className="textarea"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
          />
        </Field>
      )}
    </Dialog>
  );
}
