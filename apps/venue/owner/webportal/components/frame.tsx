'use client';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '@/lib/client';
import { nepalToday } from '@/lib/format';
import type { Dashboard } from '@/lib/types';
import { usePos, Workspace } from './providers';
import { Shell } from './shell';

/** Today's dashboard query, shared with the overview, drives the notification dot. */
export function useDashboard(date: string) {
  const { venue } = usePos();
  return useQuery({
    queryKey: ['dashboard', venue.id, date],
    queryFn: () => api<Dashboard>(`venues/${encodeURIComponent(venue.id)}/dashboard?date=${date}`),
    refetchInterval: 60000,
    placeholderData: (p) => p,
  });
}
function Framed({ children }: { children: ReactNode }) {
  const today = useDashboard(nepalToday());
  const a = today.data?.attention;
  return (
    <Shell attention={a ? a.balances.count + a.awaiting.count + a.maintenance.length : 0}>
      {children}
    </Shell>
  );
}
export function PosFrame({ children }: { children: ReactNode }) {
  return (
    <Workspace>
      <Framed>{children}</Framed>
    </Workspace>
  );
}
