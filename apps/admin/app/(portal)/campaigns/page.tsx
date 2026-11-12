'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/client';
import { count, when } from '@/lib/format';
import { CampaignEditor } from '@/components/campaign-editor';
import { usePortal } from '@/components/providers';
import { DataTable } from '@/components/table';
import { Button, PageHeader, StatusBadge } from '@/components/ui';

type Campaign = {
  id: string;
  name: string;
  title: string;
  body: string;
  status: string;
  scheduledAt: string | null;
  audienceSize: number | null;
  audienceLabel: string;
  createdBy: string;
  approvedBy: string | null;
  createdAt: string;
};
function Campaigns() {
  const { can } = usePortal();
  const params = useSearchParams();
  const [creating, setCreating] = useState(!!params.get('new'));
  const list = useQuery({ queryKey: ['campaigns'], queryFn: () => api<Campaign[]>('campaigns') });
  return (
    <>
      <PageHeader
        title="Push campaigns"
        description="Draft, approve and schedule push notifications. Large audiences need a second approver, and each campaign can run only once."
        actions={
          can('campaigns.create') && (
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              New campaign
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
        href={(r) => `/campaigns/${r.id}`}
        empty={{ title: 'No campaigns yet' }}
        columns={[
          {
            key: 'name',
            header: 'Campaign',
            sort: (r) => r.name,
            render: (r) => (
              <div>
                <Link href={`/campaigns/${r.id}`}>
                  <strong>{r.name}</strong>
                </Link>
                <div className="small muted">{r.title}</div>
              </div>
            ),
          },
          {
            key: 'audience',
            header: 'Audience',
            render: (r) => (
              <div className="small">
                {r.audienceLabel}
                {r.audienceSize !== null && (
                  <div className="muted num">{count(r.audienceSize)} people</div>
                )}
              </div>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            sort: (r) => r.status,
            render: (r) => <StatusBadge status={r.status} />,
          },
          {
            key: 'scheduled',
            header: 'Send time',
            sort: (r) => r.scheduledAt,
            render: (r) => <span className="small">{when(r.scheduledAt)}</span>,
          },
          {
            key: 'people',
            header: 'Created / approved',
            optional: true,
            render: (r) => (
              <span className="small">
                {r.createdBy}
                {r.approvedBy && (
                  <>
                    <br />
                    <span className="muted">Approved by {r.approvedBy}</span>
                  </>
                )}
              </span>
            ),
          },
        ]}
      />
      {creating && <CampaignEditor onClose={() => setCreating(false)} />}
    </>
  );
}

export default function CampaignsPage() {
  return (
    <Suspense>
      <Campaigns />
    </Suspense>
  );
}
