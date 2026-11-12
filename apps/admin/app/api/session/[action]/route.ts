import { NextResponse, type NextRequest } from 'next/server';
import {
  callApi,
  clearSession,
  csrfProblem,
  failure,
  forwardHeaders,
  sessionToken,
  setSession,
} from '@/lib/server';

/** Sign-in steps. The API's session token is turned into an httpOnly cookie here and never returned. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  const csrf = csrfProblem(req);
  if (csrf) return failure(403, csrf);
  if (action === 'logout') {
    const token = await sessionToken();
    if (token)
      await callApi('/admin/auth/logout', { method: 'POST', headers: forwardHeaders(req, token) });
    await clearSession();
    return NextResponse.json({ success: true, data: null });
  }
  if (action !== 'login' && action !== 'mfa') return failure(404, 'Not found');
  const upstream = await callApi(`/admin/auth/${action}`, {
    method: 'POST',
    headers: forwardHeaders(req, null),
    body: await req.text(),
  });
  if (!upstream) return failure(503, 'The Kheldim API is unreachable. Try again shortly.');
  const body = (await upstream.json().catch(() => null)) as
    | {
        success: true;
        data: { token?: string; expiresAt?: string; admin?: unknown; challenge?: string };
      }
    | { success: false; error: unknown }
    | null;
  if (!body) return failure(502, 'Unexpected response from the API.');
  // Password-only sign-in returns the session from `login`; two-step sign-in from `mfa`.
  if (body.success && body.data.token && body.data.expiresAt) {
    await setSession(body.data.token, body.data.expiresAt);
    return NextResponse.json(
      { success: true, data: { admin: body.data.admin } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const retry = upstream.headers.get('retry-after');
  if (retry) headers.set('Retry-After', retry);
  return NextResponse.json(body, { status: upstream.status, headers });
}
