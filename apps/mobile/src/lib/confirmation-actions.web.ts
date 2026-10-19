export async function shareBooking(
  message: string,
): Promise<'shared' | 'copied' | 'cancelled' | 'copy'> {
  if (navigator.share) {
    try {
      await navigator.share({ text: message });
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    return 'copied';
  } catch {
    return 'copy';
  }
}
export async function downloadPass(svg: string, fileName: string): Promise<'saved' | 'cancelled'> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'saved';
}
