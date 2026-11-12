import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { PortalProviders, type Admin } from '@/components/providers';
import { Shell } from '@/components/shell';
import { API_URL, sessionToken } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Every portal page is checked on the server against a live API session before rendering. */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const token = await sessionToken();
  if (!token) redirect('/login');
  let response: Response | null = null;
  try {
    response = await fetch(`${API_URL}/admin/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    response = null;
  }
  if (!response)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>API unavailable</h1>
          <p className="muted">
            The portal cannot reach the Kheldim API right now. Check that the API server is running,
            then reload.
          </p>
        </div>
      </main>
    );
  if (response.status === 401 || response.status === 403) redirect('/login?next=%2F');
  const body = (await response.json()) as { success: boolean; data: Admin };
  if (!body.success)
    return (
      <main className="auth">
        <div className="card auth-card">
          <h1>Admin portal not configured</h1>
          <p className="muted">
            The API rejected the portal ({response.status}). Ask engineering to set
            ADMIN_ENCRYPTION_KEY on the API server.
          </p>
        </div>
      </main>
    );
  return (
    <PortalProviders admin={body.data}>
      <Shell>{children}</Shell>
    </PortalProviders>
  );
}
