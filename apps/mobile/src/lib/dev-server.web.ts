export function devServerUrl(): string | undefined {
  return typeof window !== 'undefined' ? window.location.origin : undefined;
}
