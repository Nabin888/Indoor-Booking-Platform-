import 'server-only';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

/** Server-only API base; never sent to the browser. */
export const API_URL = (process.env.KHELDIM_API_URL ?? 'http://127.0.0.1:3001/api/v1').replace(
  /\/+$/,
  '',
);
const secure =
  process.env.NODE_ENV === 'production' && process.env.OWNER_COOKIE_INSECURE !== 'true';
const prefix = secure ? '__Host-' : '';
export const ACCESS = `${prefix}kheldim_pos_at`;
export const REFRESH = `${prefix}kheldim_pos_rt`;
type Tokens = { accessToken: string; refreshToken: string };

export async function readTokens() {
  const store = await cookies();
  return { access: store.get(ACCESS)?.value ?? null, refresh: store.get(REFRESH)?.value ?? null };
}
export async function writeTokens(tokens: Tokens) {
  const store = await cookies();
  const base = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
  // The access token lives 15 minutes in the API; the refresh token rotates on every use.
  store.set(ACCESS, tokens.accessToken, { ...base, maxAge: 14 * 60 });
  store.set(REFRESH, tokens.refreshToken, { ...base, maxAge: 30 * 86400 });
}
export async function clearTokens() {
  const store = await cookies();
  store.delete(ACCESS);
  store.delete(REFRESH);
}

/** Same-origin writes only: custom header (needs CORS to send cross-site) + Origin check. */
export function csrfProblem(req: NextRequest) {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  if (req.headers.get('x-kheldim-pos') !== '1') return 'Missing request header';
  const origin = req.headers.get('origin');
  if (origin && origin !== req.nextUrl.origin) return 'Cross-site request refused';
  return null;
}
export const failure = (status: number, message: string) =>
  NextResponse.json(
    { success: false, error: { code: String(status), message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );

export async function callApi(path: string, init: RequestInit) {
  try {
    return await fetch(`${API_URL}${path}`, { ...init, cache: 'no-store', redirect: 'manual' });
  } catch {
    return null;
  }
}

// Refresh tokens rotate once. Parallel requests that find an expired access token share one
// refresh, so the second request does not burn the already-rotated token.
const inflight = new Map<string, Promise<Tokens | null>>();
export function refreshOnce(refreshToken: string) {
  let pending = inflight.get(refreshToken);
  if (!pending) {
    pending = (async () => {
      const res = await callApi('/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      const body = (await res?.json().catch(() => null)) as {
        success: boolean;
        data: Tokens;
      } | null;
      return res?.ok && body?.success
        ? { accessToken: body.data.accessToken, refreshToken: body.data.refreshToken }
        : null;
    })();
    inflight.set(refreshToken, pending);
    setTimeout(() => inflight.delete(refreshToken), 30000);
  }
  return pending;
}
