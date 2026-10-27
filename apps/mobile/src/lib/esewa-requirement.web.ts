/** Web uses the hosted checkout rather than a native SDK. */
export function esewaCheckoutRequirement(): { title: string; message: string } | null {
  return null;
}
