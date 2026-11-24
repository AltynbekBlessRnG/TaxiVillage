import { useSyncExternalStore } from 'react';
import axios, { AxiosError } from 'axios';
import { BASE_URL } from './instance';

/**
 * Whether the backend answers at all. When it was suspended, every button in
 * the app quietly did nothing — a store reviewer took that for a broken app.
 * Any request that gets no answer (or a gateway page instead of our API)
 * marks the server down; the root banner then says so and keeps checking
 * /health until it answers, and any successful request clears it at once.
 */
let down = false;
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setTimeout> | null = null;

const POLL_MS = 8000;

function set(next: boolean) {
  if (down === next) return;
  down = next;
  listeners.forEach((l) => l());
  if (down) schedulePoll();
  else if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function schedulePoll() {
  if (pollTimer) return;
  pollTimer = setTimeout(async () => {
    pollTimer = null;
    if (!down) return;
    await checkServerNow();
    if (down) schedulePoll();
  }, POLL_MS);
}

/** Asks /health right away; true when the server answered. */
export async function checkServerNow(): Promise<boolean> {
  try {
    await axios.get(`${BASE_URL}/health`, { timeout: 8000 });
    set(false);
    return true;
  } catch {
    return false;
  }
}

export function reportServerReached() {
  set(false);
}

/** Called for every failed API request. */
export function reportRequestFailure(error: AxiosError) {
  if (axios.isCancel(error) || error.code === 'ERR_CANCELED') return;
  const status = error.response?.status;
  if (!error.response) {
    set(true);
    return;
  }
  // 502–504 and Render's own "service suspended / unavailable" pages are not
  // answers from our API. Our API always replies with JSON.
  const contentType = String(error.response.headers?.['content-type'] ?? '');
  if (status && status >= 502 && status <= 504) {
    set(true);
  } else if (status && status >= 500 && !contentType.includes('json')) {
    set(true);
  } else {
    set(false);
  }
}

export function isServerDown() {
  return down;
}

export function useServerDown() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => down,
  );
}
