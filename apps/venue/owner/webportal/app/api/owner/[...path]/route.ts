import type { NextRequest } from 'next/server';
import {
  callApi,
  csrfProblem,
  failure,
  readTokens,
  refreshOnce,
  writeTokens,
  clearTokens,
} from '@/lib/server';

const PASS = ['content-type', 'content-disposition', 'retry-after'];

/** Same-origin proxy to /api/v1/owner/*, refreshing the session transparently when it expires. */
async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(joined)) return failure(404, 'Not found');
  const csrf = csrfProblem(req);
  if (csrf) return failure(403, csrf);
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await req.arrayBuffer();
  let { access, refresh } = await readTokens();
  const send = (token: string | null) => {
    const headers = new Headers();
    const type = req.headers.get('content-type');
    if (type) headers.set('Content-Type', type);
    const key = req.headers.get('idempotency-key');
    if (key) headers.set('Idempotency-Key', key);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return callApi(`/owner/${joined}${req.nextUrl.search}`, { method: req.method, headers, body });
  };
  if (!access && refresh) {
    const fresh = await refreshOnce(refresh);
    if (fresh) {
      await writeTokens(fresh);
      ({ accessToken: access, refreshToken: refresh } = fresh);
    }
  }
  let upstream = await send(access);
  if (upstream?.status === 401 && refresh) {
    const fresh = await refreshOnce(refresh);
    if (fresh) {
      await writeTokens(fresh);
      upstream = await send(fresh.accessToken);
    } else await clearTokens();
  }
  if (!upstream) return failure(503, 'The Kheldim API is unreachable. Try again shortly.');
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of PASS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
