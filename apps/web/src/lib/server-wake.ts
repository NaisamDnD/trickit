'use client';

export const SLOW_CONNECT_THRESHOLD_MS = 3000;

/**
 * Returns the configured game server base URL with any trailing slash removed.
 */
export function getServerUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';
  return raw.replace(/\/+$/, '');
}

let wakeRequested = false;

/**
 * Fires an early, best-effort GET /health request to start waking a sleeping
 * Render free-tier server before or alongside the Socket.IO handshake.
 */
export function wakeServer(force = false): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (wakeRequested && !force) return;
  wakeRequested = true;

  const url = `${getServerUrl()}/health`;
  void fetch(url, {
    method: 'GET',
    mode: 'cors',
    cache: 'no-store',
  }).catch(() => {
    // Ignore transient network errors while the server wakes; Socket.IO retries automatically.
  });
}
