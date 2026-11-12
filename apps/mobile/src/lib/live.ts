import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { DEMO, apiBase } from './gateway';

/** Refetch everything showing this venue: player slot pickers and the owner POS. */
function refreshVenue(client: QueryClient, venueId: string) {
  void client.invalidateQueries({
    predicate: (q) =>
      (q.queryKey[0] === 'slots' || q.queryKey[0] === 'owner') && q.queryKey.includes(venueId),
  });
}

/**
 * Keeps court availability live. The API pushes the id of any venue whose hours change (a
 * counter booking, an app hold, a cancellation, a block) over Server-Sent Events, read here with
 * XMLHttpRequest because React Native has no EventSource. Connected only while the app is in
 * the foreground; screens keep polling as the fallback.
 */
export function useLiveAvailability() {
  const client = useQueryClient();
  useEffect(() => {
    if (DEMO) return;
    let xhr: XMLHttpRequest | null = null;
    let seen = 0;
    let retry = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let flush: ReturnType<typeof setTimeout> | undefined;
    const pending = new Set<string>();
    const queue = (venueId: string) => {
      pending.add(venueId);
      clearTimeout(flush);
      flush = setTimeout(() => {
        for (const id of pending) refreshVenue(client, id);
        pending.clear();
      }, 250);
    };
    const stop = () => {
      clearTimeout(timer);
      if (!xhr) return;
      xhr.onprogress = null;
      xhr.onloadend = null;
      xhr.abort();
      xhr = null;
    };
    const connect = () => {
      stop();
      if (AppState.currentState !== 'active') return;
      const request = new XMLHttpRequest();
      xhr = request;
      seen = 0;
      request.open('GET', `${apiBase()}/availability/stream`);
      request.setRequestHeader('Accept', 'text/event-stream');
      request.onprogress = () => {
        const text = request.responseText;
        const end = text.lastIndexOf('\n\n');
        if (end < seen) return;
        for (const block of text.slice(seen, end).split('\n\n')) {
          const lines = block.split('\n');
          const event = lines
            .find((l) => l.startsWith('event:'))
            ?.slice(6)
            .trim();
          const data = lines
            .filter((l) => l.startsWith('data:'))
            .map((l) => l.slice(5).trim())
            .join('');
          if (event === 'availability' && data) queue(data);
        }
        seen = end + 2;
        retry = 1000;
        // A long-lived response keeps growing in memory; start a fresh one now and then.
        if (text.length > 256_000) connect();
      };
      request.onloadend = () => {
        if (xhr !== request) return;
        xhr = null;
        timer = setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30000);
      };
      request.send();
    };
    connect();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return stop();
      // Catch up on anything missed while in the background, then listen again.
      void client.invalidateQueries({ queryKey: ['slots'] });
      connect();
    });
    return () => {
      subscription.remove();
      stop();
      clearTimeout(flush);
    };
  }, [client]);
}

/** Mount once inside the QueryClientProvider. */
export function LiveAvailability() {
  useLiveAvailability();
  return null;
}
