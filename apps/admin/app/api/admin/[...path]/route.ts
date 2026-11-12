import type { NextRequest } from 'next/server';
import { callApi, csrfProblem, failure, forwardHeaders, sessionToken } from '@/lib/server';

// Responses that carry a session token are handled only by /api/session/*, so the token
// can never reach browser JavaScript.
const BLOCKED = new Set(['auth/login', 'auth/mfa', 'auth/logout']);
const PASS_HEADERS = ['content-type', 'content-disposition', 'retry-after', 'cache-control'];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const joined = path.join('/');
  if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(joined) || BLOCKED.has(joined))
    return failure(404, 'Not found');
  const csrf = csrfProblem(req);
  if (csrf) return failure(403, csrf);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const upstream = await callApi(`/admin/${joined}${req.nextUrl.search}`, {
    method: req.method,
    headers: forwardHeaders(req, await sessionToken()),
    body: hasBody ? await req.arrayBuffer() : undefined,
  });
  if (!upstream) return failure(503, 'The Kheldim API is unreachable. Try again shortly.');
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  for (const name of PASS_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
