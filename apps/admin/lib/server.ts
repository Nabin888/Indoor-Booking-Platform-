import 'server-only';
import { randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';

/** Server-only API base. It is never exposed to the browser bundle. */
export const API_URL = (process.env.KHELDIM_API_URL ?? 'http://127.0.0.1:3001/api/v1').replace(
  /\/+$/,
  '',
);
const secure =
  process.env.NODE_ENV === 'production' && process.env.ADMIN_COOKIE_INSECURE !== 'true';
/** __Host- cookies must be Secure, host-only and Path=/: they cannot be planted by a subdomain. */
export const COOKIE = secure ? '__Host-kheldim_admin' : 'kheldim_admin';

export async function sessionToken() {
  return (await cookies()).get(COOKIE)?.value ?? null;
}
export async function setSession(token: string, expiresAt: string) {
  const maxAge = Math.max(60, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge,
  });
}
export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

/**
 * Same-origin writes only: the custom header cannot be sent cross-site without a CORS preflight
 * (which this server never grants), and Origin, when present, must be this host.
 */
export function csrfProblem(req: NextRequest) {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  if (req.headers.get('x-kheldim-admin') !== '1') return 'Missing request header';
  const origin = req.headers.get('origin');
  if (origin && origin !== req.nextUrl.origin) return 'Cross-site request refused';
  return null;
}
export const failure = (status: number, message: string, code = String(status)) =>
  NextResponse.json(
    { success: false, error: { code, message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );

export function forwardHeaders(req: NextRequest, token: string | null) {
  const headers = new Headers({ 'X-Request-Id': randomUUID() });
  const type = req.headers.get('content-type');
  if (type) headers.set('Content-Type', type);
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const ip = req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip');
  if (ip) headers.set('X-Forwarded-For', ip.split(',')[0]!.trim());
  const agent = req.headers.get('user-agent');
  if (agent) headers.set('User-Agent', agent.slice(0, 200));
  return headers;
}
export async function callApi(path: string, init: RequestInit) {
  try {
    return await fetch(`${API_URL}${path}`, { ...init, cache: 'no-store', redirect: 'manual' });
  } catch {
    return null;
  }
}
