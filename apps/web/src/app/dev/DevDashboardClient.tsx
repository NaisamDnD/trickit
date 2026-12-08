'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Eye, Globe, Lock, RefreshCw, Trash2, Users, X } from 'lucide-react';
import type { DevRoomSummary } from '@trickit/shared';
import { useToast } from '@/lib/app-providers';
import {
  closeDevRoom,
  DEV_PHASE_LABELS,
  fetchDevRooms,
  isDevAccessDeniedError,
} from '@/lib/dev';
import { useGame } from '@/lib/game-store';
import { TEST_IDS } from '@/lib/test-ids';
import { EmptyState } from '@/components/EmptyState';
import { RealmBackdrop } from '@/components/FantasyAtmosphere';
import { MidnightPanel, ParchmentSheet, WaxSealBadge } from '@/components/StorybookOrnaments';
import { Button, buttonClasses, Modal, RoomCodeBadge } from '@/components/ui';

type ViewStatus = 'checking' | 'unavailable' | 'ready';

export function DevDashboardClient() {
  const { identity, identityLoaded } = useGame();
  const pushToast = useToast();
  const confirmTitleId = useId();
  const requestIdRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const [status, setStatus] = useState<ViewStatus>('checking');
  const [rooms, setRooms] = useState<DevRoomSummary[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [closingRoomId, setClosingRoomId] = useState<string | null>(null);
  const [pendingCloseRoom, setPendingCloseRoom] = useState<DevRoomSummary | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    const reqId = ++requestIdRef.current;
    setRefreshing(true);
    setActionError(null);
    try {
      const data = await fetchDevRooms();
      if (reqId !== requestIdRef.current) return;
      hasLoadedOnceRef.current = true;
      setRooms(data);
      setStatus('ready');
    } catch (err) {
      if (reqId !== requestIdRef.current) return;
      if (isDevAccessDeniedError(err) || !hasLoadedOnceRef.current) {
        hasLoadedOnceRef.current = false;
        setRooms([]);
        setStatus('unavailable');
      } else {
        const message = err instanceof Error ? err.message : 'Could not load rooms.';
        setActionError(message);
        pushToast(message, 'error');
      }
    } finally {
      if (reqId === requestIdRef.current) {
        setRefreshing(false);
      }
    }
  }, [pushToast]);

  useEffect(() => {
    if (!identityLoaded) return;
    if (!identity.supabaseUserId) {
      requestIdRef.current += 1;
      hasLoadedOnceRef.current = false;
      setRooms([]);
      setStatus('unavailable');
      return;
    }
    void loadRooms();
  }, [identityLoaded, identity.supabaseUserId, loadRooms]);

  const handleConfirmClose = async () => {
    if (!pendingCloseRoom) return;
    const target = pendingCloseRoom;
    setPendingCloseRoom(null);
    setClosingRoomId(target.roomId);
    setActionError(null);
    try {
      await closeDevRoom(target.roomId);
      pushToast(`Closed room ${target.roomCode}.`, 'info');
      await loadRooms();
    } catch (err) {
      if (isDevAccessDeniedError(err)) {
        hasLoadedOnceRef.current = false;
        setRooms([]);
        setStatus('unavailable');
      } else {
        const message = err instanceof Error ? err.message : 'Could not close room.';
        setActionError(message);
        pushToast(message, 'error');
      }
    } finally {
      setClosingRoomId(null);
    }
  };

  if (status === 'checking') {
    return <div className="flex-1" />;
  }

  if (status === 'unavailable') {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-16">
        <p className="text-sm text-moonlight">Not available</p>
      </div>
    );
  }

  return (
    <div className="relative min-h-[calc(100dvh-4rem)] overflow-x-hidden">
      <RealmBackdrop environment="clearing" fixed />

      <section className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-10 pb-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-fantasy text-3xl sm:text-4xl font-bold text-cream text-shadow-realm">
                Live Rooms
              </h1>
              <p className="mt-1 text-sm text-moonlight">
                {rooms.length} {rooms.length === 1 ? 'room' : 'rooms'} active (public and private)
              </p>
            </div>

            <Button
              variant="pill"
              onClick={() => void loadRooms()}
              disabled={refreshing}
              data-testid={TEST_IDS.devRefreshBtn}
              className="px-4 self-start sm:self-auto"
            >
              <RefreshCw
                className={`h-4 w-4 text-gold-bright ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>
        </MidnightPanel>
      </section>

      <section className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pb-16">
        {actionError && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-gold-light/65 bg-parchment-light px-4 py-3 text-sm font-semibold text-burgundy-deep shadow-panel"
          >
            {actionError}
          </div>
        )}

        {rooms.length === 0 ? (
          <EmptyState
            title="No live rooms"
            description="There are no active rooms right now."
          />
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => {
              const isClosing = closingRoomId === room.roomId;
              return (
                <ParchmentSheet
                  key={room.roomId}
                  ornate
                  className="flex flex-col justify-between p-5 sm:p-6"
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <WaxSealBadge tone={room.visibility === 'private' ? 'burgundy' : 'forest'}>
                          {room.visibility === 'private' ? (
                            <Lock className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Globe className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span className="capitalize">{room.visibility}</span>
                        </WaxSealBadge>
                        <WaxSealBadge tone={room.inProgress ? 'gold' : 'midnight'}>
                          {DEV_PHASE_LABELS[room.phase]}
                        </WaxSealBadge>
                      </div>
                      <RoomCodeBadge code={room.roomCode} tone="parchment" />
                    </div>

                    <h2 className="mt-4 font-display text-xl font-bold text-forest truncate">
                      {room.roomName}
                    </h2>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-ink-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-forest" aria-hidden="true" />
                        {room.playerCount}/{room.maxPlayers} players
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Eye className="h-3.5 w-3.5 text-burgundy" aria-hidden="true" />
                        {room.watcherCount} watching
                      </span>
                    </div>

                    <div className="mt-3 rounded-xl border border-gold-border/60 bg-paper/85 px-3 py-2">
                      <p className="font-fantasy text-[10px] font-bold uppercase tracking-[0.16em] text-ink-muted">
                        Players
                      </p>
                      {room.playerNames.length === 0 ? (
                        <p className="mt-1 text-xs text-ink-muted">None</p>
                      ) : (
                        <p className="mt-1 text-sm font-medium text-ink break-words">
                          {room.playerNames.join(', ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 flex items-center gap-2">
                    <Link
                      href={`/room/${room.roomCode}`}
                      data-testid={TEST_IDS.devWatchLink(room.roomCode)}
                      className={buttonClasses({
                        variant: 'parchment',
                        size: 'sm',
                        className: 'flex-1',
                      })}
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                      Watch
                    </Link>
                    <Button
                      variant="wax"
                      size="sm"
                      disabled={isClosing}
                      data-testid={TEST_IDS.devCloseRoomBtn(room.roomId)}
                      onClick={() => setPendingCloseRoom(room)}
                      className="flex-1"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-gold-bright" aria-hidden="true" />
                      {isClosing ? 'Closing...' : 'Close room'}
                    </Button>
                  </div>
                </ParchmentSheet>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={Boolean(pendingCloseRoom)}
        onClose={() => setPendingCloseRoom(null)}
        ariaLabelledBy={confirmTitleId}
        panelClassName="w-full max-w-sm"
      >
        {pendingCloseRoom && (
          <ParchmentSheet ornate className="p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 id={confirmTitleId} className="font-display text-xl font-bold text-forest">
                Close {pendingCloseRoom.roomName}?
              </h2>
              <button
                type="button"
                onClick={() => setPendingCloseRoom(null)}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-aged-paper bg-paper text-ink-muted hover:text-forest cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-2 font-display text-sm text-ink-muted">
              Room <span className="font-code font-bold text-ink">{pendingCloseRoom.roomCode}</span>{' '}
              will be closed immediately and all participants will be disconnected.
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <Button variant="parchment" size="sm" onClick={() => setPendingCloseRoom(null)}>
                Cancel
              </Button>
              <Button
                variant="wax"
                size="sm"
                disabled={closingRoomId === pendingCloseRoom.roomId}
                data-testid={TEST_IDS.devConfirmBtn}
                onClick={() => void handleConfirmClose()}
              >
                Close room
              </Button>
            </div>
          </ParchmentSheet>
        )}
      </Modal>
    </div>
  );
}
