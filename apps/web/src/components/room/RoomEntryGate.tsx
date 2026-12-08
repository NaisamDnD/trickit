'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Eye } from 'lucide-react';
import { DEFAULT_AVATAR_ID, DISPLAY_NAME_MAX_LENGTH } from '@trickit/shared';
import { useGame } from '@/lib/game-store';
import { useServerReachability } from '@/lib/server-reachability';
import {
  resolveRoomGoneFromError,
  type RoomTerminalState,
} from '@/lib/room-terminal';
import { AmbientFireflies, RealmBackdrop } from '@/components/FantasyAtmosphere';
import { LoadingScreen } from '@/components/LoadingScreen';
import { ParchmentSheet, WaxSealBadge } from '@/components/StorybookOrnaments';
import { WakingRealmNotice } from '@/components/WakingRealmNotice';
import {
  AvatarPicker,
  Button,
  buttonClasses,
  Field,
  Input,
  RoomCodeBadge,
} from '@/components/ui';
import { ActiveRoom } from './ActiveRoom';

export interface RoomEntryGateProps {
  routeCode: string;
}

export function RoomEntryGate({ routeCode }: RoomEntryGateProps) {
  const { isSlowConnecting } = useServerReachability();
  const {
    connectionStatus,
    gameState,
    identity,
    identityLoaded,
    roomTerminalState,
    clearRoomTerminalState,
    takeOverRoom,
    updateIdentity,
    joinRoom,
  } = useGame();

  const [guestName, setGuestName] = useState('');
  const [guestAvatar, setGuestAvatar] = useState<string>(DEFAULT_AVATAR_ID);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [notFoundForCode, setNotFoundForCode] = useState<string | null>(null);
  const autoJoinAttemptedRef = useRef(false);

  useEffect(() => {
    autoJoinAttemptedRef.current = false;
    setJoinError(null);
    setNotFoundForCode(null);
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [routeCode]);

  const activeTerminal: RoomTerminalState | null = useMemo(() => {
    if (
      roomTerminalState &&
      (!roomTerminalState.roomCode || roomTerminalState.roomCode === routeCode)
    ) {
      return roomTerminalState;
    }
    if (notFoundForCode === routeCode) {
      return resolveRoomGoneFromError('ROOM_NOT_FOUND', joinError || undefined, routeCode)!.terminal;
    }
    return null;
  }, [roomTerminalState, routeCode, notFoundForCode, joinError]);

  useEffect(() => {
    if (identityLoaded) {
      if (identity.displayName) setGuestName(identity.displayName);
      if (identity.avatarId) setGuestAvatar(identity.avatarId);
    }
  }, [identityLoaded, identity.displayName, identity.avatarId]);

  useEffect(() => {
    if (!identityLoaded || connectionStatus !== 'connected') return;
    if (gameState && gameState.roomCode === routeCode) return;
    if (activeTerminal) return;
    if (!identity.displayName.trim()) return;
    if (autoJoinAttemptedRef.current) return;

    let cancelled = false;
    autoJoinAttemptedRef.current = true;
    setJoining(true);
    void joinRoom(routeCode)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setJoinError(res.error);
          if (res.code === 'ROOM_NOT_FOUND') {
            setNotFoundForCode(routeCode);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setJoining(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    identityLoaded,
    connectionStatus,
    gameState,
    routeCode,
    identity.displayName,
    joinRoom,
    activeTerminal,
  ]);

  const submitGuestJoin = async (asSpectator: boolean) => {
    setJoinError(null);
    const trimmed = guestName.trim();
    if (!trimmed) {
      setJoinError('Please enter a nickname to enter the table.');
      return;
    }
    autoJoinAttemptedRef.current = true;
    setJoining(true);
    try {
      await updateIdentity({ displayName: trimmed, avatarId: guestAvatar });
      const res = await joinRoom(routeCode, {
        playerName: trimmed,
        avatar: guestAvatar,
        asSpectator,
      });
      if (!res.ok) {
        setJoinError(res.error);
        if (res.code === 'ROOM_NOT_FOUND') {
          setNotFoundForCode(routeCode);
        }
      }
    } finally {
      setJoining(false);
    }
  };

  const handleGuestJoin = (e: React.FormEvent) => {
    e.preventDefault();
    void submitGuestJoin(false);
  };

  const handleTakeOverTab = async () => {
    if (joining) return;
    setJoining(true);
    try {
      await takeOverRoom(routeCode);
    } finally {
      setJoining(false);
    }
  };

  // Dedicated terminal state (kicked, room gone/expired/not found, server restart, session superseded).
  // Rendered BEFORE slow-connecting / loading screens so waking/reconnecting banners stay suppressed.
  if (activeTerminal) {
    const isNotFound = activeTerminal.kind === 'room_not_found';
    const clearAll = () => {
      setNotFoundForCode(null);
      clearRoomTerminalState();
    };

    return (
      <div className="relative flex-1 flex items-center justify-center overflow-x-hidden px-4 py-16">
        <RealmBackdrop environment="clearing" fixed />
        <AmbientFireflies count={8} />
        <div className="relative z-10 mx-auto w-full max-w-md text-center">
          <ParchmentSheet ornate className="p-7 sm:p-8">
            <img
              src="/assets/characters/vesper-thinking.webp"
              alt="Vesper the Lantern-Keeper"
              className="mx-auto mb-3 h-28 w-auto drop-shadow-md"
              draggable={false}
            />
            {isNotFound && routeCode && (
              <div className="mb-3 flex justify-center">
                <RoomCodeBadge code={routeCode} tone="midnight" />
              </div>
            )}
            <h1 className="font-fantasy text-2xl font-bold text-ink">{activeTerminal.title}</h1>
            <p className="mt-2 font-display text-base text-ink-muted">{activeTerminal.message}</p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {activeTerminal.canTakeOver ? (
                <>
                  <Button
                    variant="wax"
                    disabled={joining}
                    onClick={() => void handleTakeOverTab()}
                  >
                    {joining ? 'Reconnecting...' : 'Use this tab instead'}
                  </Button>
                  <Link
                    href="/"
                    onClick={() => clearRoomTerminalState()}
                    className={buttonClasses({ variant: 'parchment', className: 'px-5' })}
                  >
                    Return to Realm
                  </Link>
                </>
              ) : isNotFound ? (
                <>
                  <Link href="/" onClick={clearAll} className={buttonClasses({ variant: 'wax' })}>
                    Create table
                  </Link>
                  <Link
                    href="/rooms"
                    onClick={clearAll}
                    className={buttonClasses({ variant: 'parchment', className: 'px-5' })}
                  >
                    Browse tables
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    href="/"
                    onClick={() => clearRoomTerminalState()}
                    className={buttonClasses({ variant: 'wax' })}
                  >
                    Return to Realm
                  </Link>
                  <Link
                    href="/rooms"
                    onClick={() => clearRoomTerminalState()}
                    className={buttonClasses({ variant: 'parchment', className: 'px-5' })}
                  >
                    Browse tables
                  </Link>
                </>
              )}
            </div>
          </ParchmentSheet>
        </div>
      </div>
    );
  }

  const hasJoinedRoom = Boolean(gameState && gameState.roomCode === routeCode);

  if (isSlowConnecting && !hasJoinedRoom) {
    return (
      <WakingRealmNotice
        variant="fullscreen"
        actionLabel={`Preparing room ${routeCode} once the server wakes`}
      />
    );
  }

  if (!identityLoaded || (joining && !hasJoinedRoom)) {
    return (
      <LoadingScreen
        title={`Entering room ${routeCode}...`}
        subtitle="Vesper is preparing your seat around the enchanted table"
      />
    );
  }

  if (!gameState || gameState.roomCode !== routeCode) {
    return (
      <div className="relative flex-1 flex items-center justify-center overflow-x-hidden px-4 py-12 sm:py-16">
        <RealmBackdrop environment="clearing" fixed />
        <AmbientFireflies count={10} />
        <div className="relative z-10 w-full max-w-md">
          <ParchmentSheet ornate className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <WaxSealBadge tone="burgundy">You&apos;re Invited</WaxSealBadge>
              <RoomCodeBadge code={routeCode} tone="midnight" className="shadow-xs" />
            </div>

            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <h1 className="font-fantasy text-2xl sm:text-3xl font-bold text-forest">
                  Join this Trick It table
                </h1>
                <p className="mt-1.5 font-display text-base text-ink-muted">
                  Inscribe your name and choose a storybook portrait to take your seat.
                </p>
              </div>
              <img
                src="/assets/characters/vesper-thinking.webp"
                alt="Vesper welcoming you"
                className="hidden sm:block h-24 w-auto shrink-0 drop-shadow-md select-none"
                draggable={false}
              />
            </div>

            {joinError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-burgundy/45 bg-burgundy/10 px-4 py-2.5 text-sm font-medium text-burgundy-deep"
              >
                {joinError}
              </div>
            )}

            <form onSubmit={handleGuestJoin} className="mt-5 space-y-5">
              <Field id="invite-nickname" label="Display Name">
                <Input
                  id="invite-nickname"
                  type="text"
                  maxLength={DISPLAY_NAME_MAX_LENGTH}
                  required
                  autoFocus
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Enter your nickname..."
                  className="mt-1.5"
                />
              </Field>

              <Field label="Choose Portrait" labelClassName="mb-2.5">
                <AvatarPicker value={guestAvatar} onChange={setGuestAvatar} size="sm" />
              </Field>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  type="submit"
                  variant="wax"
                  disabled={joining || connectionStatus !== 'connected'}
                  className="w-full min-h-[48px] py-3.5 text-base"
                >
                  {joining ? 'Joining...' : 'Join Table'}
                  <ArrowRight className="h-4 w-4 text-gold-bright" />
                </Button>
                <Button
                  type="button"
                  variant="parchment"
                  disabled={joining || connectionStatus !== 'connected'}
                  onClick={() => void submitGuestJoin(true)}
                  className="w-full min-h-[48px] py-3.5 text-base"
                >
                  <Eye className="h-4 w-4" />
                  Watch
                </Button>
              </div>
            </form>

            <div className="mt-5 text-center">
              <Link
                href="/rooms"
                className="text-xs font-bold text-ink-muted hover:text-burgundy underline decoration-gold/55 underline-offset-4 transition"
              >
                Or browse other public tables
              </Link>
            </div>
          </ParchmentSheet>
        </div>
      </div>
    );
  }

  return <ActiveRoom gameState={gameState} routeCode={routeCode} />;
}
