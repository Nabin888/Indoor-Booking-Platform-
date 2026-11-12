import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { readTokens } from '@/lib/server';
import { PosFrame } from '@/components/frame';

export const dynamic = 'force-dynamic';

/** Signed-out visitors go to /login. Each API call is still authorized by the Kheldim API. */
export default async function PosLayout({ children }: { children: ReactNode }) {
  const { refresh } = await readTokens();
  if (!refresh) redirect('/login');
  return <PosFrame>{children}</PosFrame>;
}
