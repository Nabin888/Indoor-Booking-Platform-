import { type NextRequest } from 'next/server';
import { API_URL, failure, readTokens } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * Relays the API's live availability stream for one venue to the signed-in POS (same origin, so
 * the strict CSP holds). Events carry only the venue id; the page refetches its own data.
 */
export async function GET(req: NextRequest) {
  const { refresh } = await readTokens();
  if (!refresh) return failure(401, 'Sign in again.');
  const venue = req.nextUrl.searchParams.get('venue') ?? '';
  if (!/^[^,\s/?#]{1,120}$/.test(venue)) return failure(400, 'Choose a venue.');
  let upstream: Response;
  try {
    upstream = await fetch(`${API_URL}/availability/stream?venueIds=${encodeURIComponent(venue)}`, {
      headers: { Accept: 'text/event-stream' },
      cache: 'no-store',
      signal: req.signal,
    });
  } catch {
    return failure(503, 'Live updates are unavailable right now.');
  }
  if (!upstream.ok || !upstream.body)
    return failure(502, 'Live updates are unavailable right now.');
  return new Response(upstream.body, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
