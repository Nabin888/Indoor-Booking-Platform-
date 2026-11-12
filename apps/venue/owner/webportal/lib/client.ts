'use client';

export class PosError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  key?: string;
  public?: boolean;
};
async function send<T>(url: string, options: Options): Promise<T> {
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-kheldim-pos': '1',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.key ? { 'Idempotency-Key': options.key } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new PosError('Cannot reach the POS server. Check your internet connection.', 0);
  }
  const json = (await response.json().catch(() => null)) as
    { success: true; data: T } | { success: false; error: { message?: string } } | null;
  if (response.ok && json?.success) return json.data;
  if (response.status === 401 && !options.public)
    window.location.assign(
      `/login?next=${encodeURIComponent(location.pathname + location.search)}`,
    );
  throw new PosError(
    (json && !json.success && json.error.message) || 'Something went wrong. Please try again.',
    response.status,
  );
}
/** Calls the owner API through the POS server (same origin, cookie session). */
export const api = <T>(path: string, options: Options = {}) =>
  send<T>(`/api/owner/${path}`, options);
export const session = <T>(
  action: 'start' | 'verify' | 'reset-start' | 'reset-verify' | 'logout',
  body?: unknown,
) =>
  send<T>(`/api/session/${action}`, { method: 'POST', body: body ?? {}, public: true });
export const query = (params: Record<string, string | number | undefined | null | false>) => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== '' && v !== false) search.set(k, String(v));
  const text = search.toString();
  return text ? `?${text}` : '';
};
export async function download(path: string) {
  const response = await fetch(`/api/owner/${path}`, {
    credentials: 'same-origin',
    headers: { 'x-kheldim-pos': '1' },
  });
  if (!response.ok) throw new PosError('Download failed.', response.status);
  const name =
    response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'download.csv';
  const url = URL.createObjectURL(await response.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
