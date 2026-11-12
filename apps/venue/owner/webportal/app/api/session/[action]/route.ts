import { NextResponse, type NextRequest } from 'next/server';
import { callApi, clearTokens, csrfProblem, failure, readTokens, writeTokens } from '@/lib/server';

type Envelope<T> = { success: true; data: T } | { success: false; error: { message: string } };
/** Step 1 checks the number and password (or starts a reset) and texts a code. */
const START: Record<string, string> = {
  start: '/auth/login/start',
  'reset-start': '/auth/password/reset/start',
};
/** Step 2 checks the code and returns a session. */
const VERIFY: Record<string, string> = {
  verify: '/auth/login/verify',
  'reset-verify': '/auth/password/reset/verify',
};

/**
 * Sign-in for owners and venue staff: number + password, then an SMS code.
 * Tokens become httpOnly cookies and never reach JS.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const { action } = await ctx.params;
  const csrf = csrfProblem(req);
  if (csrf) return failure(403, csrf);
  const forwarded = req.headers.get('x-forwarded-for');
  const headers = {
    'Content-Type': 'application/json',
    ...(forwarded ? { 'X-Forwarded-For': forwarded } : {}),
  };
  if (START[action]) {
    const res = await callApi(START[action], {
      method: 'POST',
      headers,
      body: await req.text(),
    });
    if (!res) return failure(503, 'The Kheldim API is unreachable. Try again shortly.');
    return NextResponse.json(await res.json(), { status: res.status });
  }
  if (VERIFY[action]) {
    const res = await callApi(VERIFY[action], {
      method: 'POST',
      headers,
      body: await req.text(),
    });
    if (!res) return failure(503, 'The Kheldim API is unreachable. Try again shortly.');
    const body = (await res.json()) as Envelope<{
      accessToken: string;
      refreshToken: string;
      user: { name: string };
    }>;
    if (!body.success) return NextResponse.json(body, { status: res.status });
    const ws = await callApi('/owner/workspaces', {
      headers: { Authorization: `Bearer ${body.data.accessToken}` },
    });
    const venues = (await ws?.json().catch(() => null)) as Envelope<unknown[]> | null;
    if (!venues?.success || !venues.data.length) {
      await callApi('/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${body.data.accessToken}` },
      });
      return failure(
        403,
        'This number is not linked to a venue. Ask your venue owner to add you as staff, or contact Kheldim.',
      );
    }
    await writeTokens(body.data);
    return NextResponse.json(
      { success: true, data: { user: body.data.user } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (action === 'logout') {
    const { access } = await readTokens();
    if (access)
      await callApi('/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}` },
      });
    await clearTokens();
    return NextResponse.json({ success: true, data: null });
  }
  return failure(404, 'Not found');
}
