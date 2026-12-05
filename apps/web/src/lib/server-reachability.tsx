'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { SOCKET_URL } from './env';
import { useGame } from './game-store';

const SLOW_CONNECT_THRESHOLD_MS = 3000;

let wakeRequested = false;

/**
 * Fires an early, best-effort GET /health request to start waking a sleeping
 * Render free-tier server before or alongside the Socket.IO handshake.
 */
export function wakeServer(force = false): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  if (wakeRequested && !force) return;
  wakeRequested = true;

  void fetch(`${SOCKET_URL}/health`, {
    method: 'GET',
    mode: 'cors',
    cache: 'no-store',
  }).catch(() => {
    // Ignore transient network errors while the server wakes; Socket.IO retries automatically.
  });
}

const SlowConnectingContext = createContext(false);

/**
 * Flags slow connections (e.g. Render free-tier cold start) once connecting exceeds ~3s.
 * Suppressed while a terminal room state is active (e.g. SESSION_SUPERSEDED after server disconnect).
 */
export function ServerReachabilityProvider({ children }: { children: React.ReactNode }) {
  const { connectionStatus, roomTerminalState } = useGame();
  const [isSlowConnecting, setIsSlowConnecting] = useState(false);
  const isConnected = connectionStatus === 'connected';
  const hasTerminalRoomState = roomTerminalState !== null;

  useEffect(() => {
    if (isConnected || hasTerminalRoomState) {
      setIsSlowConnecting(false);
      return;
    }
    const timer = window.setTimeout(() => setIsSlowConnecting(true), SLOW_CONNECT_THRESHOLD_MS);
    return () => window.clearTimeout(timer);
  }, [isConnected, hasTerminalRoomState]);

  return (
    <SlowConnectingContext.Provider value={isSlowConnecting}>{children}</SlowConnectingContext.Provider>
  );
}

export function useServerReachability(): { isSlowConnecting: boolean } {
  return { isSlowConnecting: useContext(SlowConnectingContext) };
}
