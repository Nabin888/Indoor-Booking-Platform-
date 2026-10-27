function localHost(hostname: string) {
  if (['localhost', '[::1]', '0.0.0.0'].includes(hostname) || hostname.endsWith('.local'))
    return true;
  const parts = hostname.split('.').map(Number);
  return (
    parts.length === 4 &&
    parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
    (parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 172 && parts[1]! >= 16 && parts[1]! <= 31))
  );
}

/** Explicit hosted APIs and production builds keep their configured endpoint. */
export function resolveApiBase(
  configured: string | undefined,
  development: boolean,
  devServer?: string,
): string {
  const base = (configured || 'http://localhost:3001/api/v1').replace(/\/$/, '');
  if (!development || !devServer) return base;
  try {
    const api = new URL(base);
    if (!localHost(api.hostname)) return base;
    const server = new URL(devServer);
    if (!['http:', 'https:'].includes(server.protocol)) return base;
    return `${server.origin}/api/v1`;
  } catch {
    return base;
  }
}
