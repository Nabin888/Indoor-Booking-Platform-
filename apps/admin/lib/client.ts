'use client';

export class AdminApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}
type StepUp = () => Promise<boolean>;
let stepUp: StepUp | null = null;
/** The portal shell registers a dialog that asks for an authenticator code. */
export function registerStepUp(handler: StepUp | null) {
  stepUp = handler;
}
type Options = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  form?: FormData;
  /** Sign-in and setup screens handle 401s themselves. */
  public?: boolean;
};
async function send<T>(url: string, options: Options, retried: boolean): Promise<T> {
  const method = options.method ?? (options.body === undefined && !options.form ? 'GET' : 'POST');
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-kheldim-admin': '1',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.form ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    });
  } catch {
    throw new AdminApiError('Cannot reach the portal server. Check your connection.', 0);
  }
  const json = (await response.json().catch(() => null)) as
    | { success: true; data: T }
    | { success: false; error: { code?: string; message?: string } }
    | null;
  if (response.ok && json?.success) return json.data;
  const code = json && !json.success ? json.error.code : undefined;
  const message =
    (json && !json.success && json.error.message) || 'Something went wrong. Please try again.';
  if (response.status === 401 && !options.public) {
    window.location.assign(
      `/login?next=${encodeURIComponent(location.pathname + location.search)}`,
    );
  }
  if (code === 'STEP_UP_REQUIRED' && stepUp && !retried && (await stepUp()))
    return send(url, options, true);
  throw new AdminApiError(message, response.status, code);
}
/** Calls the Kheldim admin API through the portal's same-origin proxy. */
export const api = <T>(path: string, options: Options = {}) =>
  send<T>(`/api/admin/${path}`, options, false);
export const session = <T>(action: 'login' | 'mfa' | 'logout', body?: unknown) =>
  send<T>(`/api/session/${action}`, { method: 'POST', body: body ?? {}, public: true }, true);
export const query = (params: Record<string, string | number | undefined | null | false>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== null && value !== '' && value !== false)
      search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
};
/** Triggers a browser download for file responses (CSV exports, documents). */
export async function download(path: string) {
  const response = await fetch(`/api/admin/${path}`, {
    credentials: 'same-origin',
    headers: { 'x-kheldim-admin': '1' },
  });
  if (!response.ok) {
    const json = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new AdminApiError(json?.error?.message ?? 'Download failed.', response.status);
  }
  const name =
    response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1] ?? 'download';
  const url = URL.createObjectURL(await response.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
