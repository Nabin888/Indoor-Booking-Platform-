'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client';
import { ago, count, when } from '@/lib/format';
import { Card, ErrorState, LoadingRows, PageHeader } from '@/components/ui';

type Health = {
  checkedAt: string;
  uptimeSeconds: number;
  environment: string;
  services: Record<'database' | 'redis', { ok: boolean; ms: number }>;
  integrations: {
    payments: {
      mode: string;
      environment: string;
      merchantConfigured: boolean;
      nativeVerificationReady: boolean;
    };
    sms: { mode: string; configured: boolean; last24h: Record<string, number> };
    push: {
      enabled: boolean;
      projectConfigured: boolean;
      outbox: Record<string, number>;
      oldestPendingAt: string | null;
    };
    campaigns: { dispatcher: boolean; byStatus: Record<string, number> };
    slotPlanner: { enabled: boolean; latestSlot: string | null };
    documents: { storage: string };
  };
};
function Check({
  ok,
  label,
  detail,
  warn,
}: {
  ok: boolean;
  label: string;
  detail?: string;
  warn?: boolean;
}) {
  const tone = ok ? 'ok' : warn ? 'warn' : 'danger';
  return (
    <div className="spread" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
      <span>
        {label}
        {detail && <div className="small muted">{detail}</div>}
      </span>
      <span className={`badge ${tone}`}>{ok ? 'OK' : warn ? 'Attention' : 'Down'}</span>
    </div>
  );
}
const list = (r: Record<string, number>) =>
  Object.entries(r)
    .map(([k, v]) => `${k.toLowerCase()} ${count(v)}`)
    .join(' · ') || 'none';

export default function SystemPage() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => api<Health>('system/health'),
    refetchInterval: 30000,
  });
  const h = health.data;
  return (
    <>
      <PageHeader
        title="System health"
        description={
          h
            ? `Checked ${ago(h.checkedAt)} · ${h.environment} · API up for ${Math.round(h.uptimeSeconds / 3600)} h. Refreshes every 30 seconds.`
            : 'Live status of the API and its integrations.'
        }
      />
      {health.error ? (
        <Card>
          <ErrorState error={health.error} retry={() => health.refetch()} />
        </Card>
      ) : !h ? (
        <Card>
          <LoadingRows />
        </Card>
      ) : (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <Card title="Core services">
            <Check
              ok={h.services.database.ok}
              label="PostgreSQL"
              detail={`${h.services.database.ms} ms`}
            />
            <Check ok={h.services.redis.ok} label="Redis" detail={`${h.services.redis.ms} ms`} />
            <Check
              ok={h.integrations.slotPlanner.enabled}
              warn
              label="Slot planner"
              detail={`Latest slot ${when(h.integrations.slotPlanner.latestSlot)}`}
            />
            <Check
              ok={h.integrations.campaigns.dispatcher}
              warn
              label="Campaign dispatcher"
              detail={list(h.integrations.campaigns.byStatus)}
            />
          </Card>
          <Card title="Payments (eSewa)">
            <Check
              ok={h.integrations.payments.mode === 'esewa'}
              warn
              label="Payment mode"
              detail={
                h.integrations.payments.mode === 'esewa'
                  ? `eSewa ${h.integrations.payments.environment}`
                  : 'Development simulation — no real money'
              }
            />
            <Check
              ok={h.integrations.payments.merchantConfigured}
              warn
              label="Merchant credentials present"
            />
            <Check
              ok={h.integrations.payments.nativeVerificationReady}
              warn
              label="App (SDK) payment verification"
            />
          </Card>
          <Card title="SMS (NestSMS)">
            <Check
              ok={h.integrations.sms.mode === 'nestsms'}
              warn
              label="SMS mode"
              detail={h.integrations.sms.mode}
            />
            <Check ok={h.integrations.sms.configured} warn label="API key present" />
            <p className="small muted" style={{ marginTop: 8 }}>
              Last 24 hours: {list(h.integrations.sms.last24h)}
            </p>
          </Card>
          <Card title="Push (Firebase)">
            <Check ok={h.integrations.push.enabled} warn label="Delivery enabled" />
            <Check
              ok={h.integrations.push.projectConfigured}
              warn
              label="Firebase project configured"
            />
            <p className="small muted" style={{ marginTop: 8 }}>
              Outbox: {list(h.integrations.push.outbox)}
            </p>
            <p className="small muted">
              Oldest waiting:{' '}
              {h.integrations.push.oldestPendingAt
                ? ago(h.integrations.push.oldestPendingAt)
                : 'none'}
            </p>
          </Card>
          <p className="small muted">
            Only whether each integration is configured is shown here. Credentials are never sent to
            the portal.
          </p>
        </div>
      )}
    </>
  );
}
