'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Compass,
  Crown,
  Menu,
  Music,
  Settings,
  Sparkles,
  Trophy,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { usePreferences } from '@/lib/app-providers';
import { useGame, type ConnectionStatus } from '@/lib/game-store';
import { useDialogFocus } from '@/lib/use-dialog-focus';
import { AudioControls } from './AudioControls';
import { HowToPlayModal } from './HowToPlayModal';

const CONNECTION_STATUS_META: Record<
  ConnectionStatus,
  {
    dotClass: string;
    badgeClass: string;
    label: string | null;
    showLabelOnMobile?: boolean;
    ariaLabel: string;
  }
> = {
  connected: {
    dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]',
    badgeClass: 'border-emerald-400/35 bg-midnight-deep/80',
    label: null,
    ariaLabel: 'Connected to server',
  },
  connecting: {
    dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)] animate-pulse',
    badgeClass: 'border-amber-400/45 bg-midnight-deep/85',
    label: 'Connecting...',
    ariaLabel: 'Connecting to server',
  },
  reconnecting: {
    dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.75)] animate-pulse',
    badgeClass: 'border-amber-400/55 bg-midnight-deep/85',
    label: 'Reconnecting...',
    ariaLabel: 'Reconnecting to server',
  },
  disconnected: {
    dotClass: 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.75)]',
    badgeClass: 'border-red-400/50 bg-midnight-deep/85',
    label: 'Offline',
    showLabelOnMobile: true,
    ariaLabel: 'Disconnected from server',
  },
};

export function Navbar() {
  const pathname = usePathname();
  const { preferences, updatePreferences } = usePreferences();
  const { gameState, connectionStatus } = useGame();
  const connectionMeta = CONNECTION_STATUS_META[connectionStatus];
  const [mobileOpen, setMobileOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const musicMenuRef = useRef<HTMLDivElement | null>(null);
  const musicDialogRef = useRef<HTMLDivElement | null>(null);
  const closeMusic = useCallback(() => setMusicOpen(false), []);

  useDialogFocus({
    open: musicOpen,
    onClose: closeMusic,
    containerRef: musicDialogRef,
  });

  const navLinks = [
    { href: '/', label: 'Play', icon: Sparkles },
    { href: '/rooms', label: 'Public Rooms', icon: Compass },
    { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    { href: '/premium', label: 'Premium', icon: Crown },
    { href: '/account', label: 'Account', icon: User },
    { href: '/settings', label: 'Settings', icon: Settings },
  ];

  useEffect(() => {
    if (!musicOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (musicMenuRef.current && !musicMenuRef.current.contains(event.target as Node)) {
        setMusicOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [musicOpen]);

  const toggleMute = () => {
    updatePreferences({ muted: !preferences.muted });
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-gold-light/35 bg-night/88 backdrop-blur-md pt-safe px-safe-inset shadow-[0_8px_28px_rgba(4,10,16,0.55)]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex min-h-[44px] min-w-0 items-center gap-2 rounded-lg py-1.5 transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            aria-label="Trick It Home"
          >
            <img
              src="/assets/branding/trickit-wordmark.svg"
              alt="Trick It"
              width={360}
              height={88}
              className="h-8 sm:h-11 w-auto max-w-full drop-shadow-[0_2px_10px_rgba(235,209,145,0.22)]"
            />
          </Link>

          <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright ${
                    active
                      ? 'bg-gradient-to-b from-midnight-blue to-forest text-parchment-light border border-gold-light/65 shadow-[0_0_14px_rgba(235,209,145,0.18)]'
                      : 'text-moonlight border border-transparent hover:bg-midnight-blue/65 hover:border-gold/35 hover:text-parchment-light'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-gold-bright' : 'text-current'}`}
                    strokeWidth={1.6}
                  />
                  {label}
                </Link>
              );
            })}

            <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-gold/35" />

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-gold-bright border border-gold/35 bg-forest/55 hover:bg-midnight-blue/75 hover:border-gold-bright/70 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            >
              <BookOpen className="h-4 w-4 text-gold-bright" strokeWidth={1.6} />
              How to Play
            </button>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                className="wax-seal-btn hidden sm:inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
              >
                <span className="h-2 w-2 rounded-full bg-gold-bright animate-pulse" />
                Return to {gameState.roomCode}
              </Link>
            )}

            <div
              role="status"
              aria-live="polite"
              aria-label={connectionMeta.ariaLabel}
              title={connectionMeta.ariaLabel}
              className={`inline-flex h-8 sm:h-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                connectionMeta.label
                  ? connectionMeta.showLabelOnMobile
                    ? 'gap-1.5 px-2 sm:gap-2 sm:px-3'
                    : 'w-8 sm:w-auto sm:gap-2 sm:px-3'
                  : 'w-8 sm:w-9'
              } ${connectionMeta.badgeClass}`}
            >
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ${connectionMeta.dotClass}`}
              />
              {connectionMeta.label && (
                <span
                  aria-hidden="true"
                  className={`${
                    connectionMeta.showLabelOnMobile ? 'inline' : 'hidden sm:inline'
                  } whitespace-nowrap font-sans text-xs font-medium text-parchment-light`}
                >
                  {connectionMeta.label}
                </span>
              )}
              <span className="sr-only">{connectionMeta.ariaLabel}</span>
            </div>

            <div ref={musicMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setMusicOpen((open) => !open)}
                aria-label="Background music controls"
                aria-expanded={musicOpen}
                aria-haspopup="dialog"
                title={
                  preferences.musicEnabled
                    ? `Music On (${Math.round(preferences.musicVolume * 100)}%)`
                    : 'Music Off'
                }
                className={`relative flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright ${
                  preferences.musicEnabled
                    ? 'border-gold-light/60 bg-midnight-blue/85 text-parchment-light hover:border-gold-bright'
                    : 'border-gold/45 bg-midnight-deep/85 text-moonlight hover:border-gold-light/70 hover:text-parchment-light'
                }`}
              >
                <Music className="h-4 w-4 text-current" strokeWidth={1.6} />
                {!preferences.musicEnabled && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute h-[1.5px] w-5 -rotate-45 rounded-full bg-current"
                  />
                )}
              </button>

              {musicOpen && (
                <div
                  ref={musicDialogRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Background music"
                  tabIndex={-1}
                  className="surface-midnight absolute right-0 mt-2 w-64 rounded-2xl p-4 text-parchment-light focus:outline-none"
                >
                  <AudioControls variant="popover" />
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={toggleMute}
              aria-label={preferences.muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={preferences.muted ? 'Sound Effects Muted' : 'Sound Effects On'}
              className="flex h-11 w-11 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-gold/40 bg-midnight-deep/80 text-parchment-light hover:border-gold-bright/75 hover:bg-midnight-blue transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            >
              {preferences.muted ? (
                <VolumeX className="h-4 w-4 text-moonlight" strokeWidth={1.6} />
              ) : (
                <Volume2 className="h-4 w-4 text-current" strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              className="flex md:hidden h-11 w-11 items-center justify-center rounded-full border border-gold/45 bg-midnight-deep/85 text-parchment-light hover:border-gold-bright hover:bg-midnight-blue transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            >
              {mobileOpen ? (
                <X className="h-5 w-5 text-current" strokeWidth={1.6} />
              ) : (
                <Menu className="h-5 w-5 text-current" strokeWidth={1.6} />
              )}
            </button>
          </div>
        </div>

        <div aria-hidden="true" className="gold-hairline opacity-55" />

        {mobileOpen && (
          <div className="md:hidden border-t border-gold/30 bg-night/98 px-4 py-3.5 space-y-1.5">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright ${
                    active
                      ? 'bg-midnight-blue text-parchment-light border border-gold-light/55'
                      : 'text-moonlight hover:bg-midnight-blue/65 hover:text-parchment-light'
                  }`}
                >
                  <Icon className="h-4 w-4 text-current" strokeWidth={1.6} />
                  {label}
                </Link>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setHowToOpen(true);
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-gold-bright hover:bg-midnight-blue/65 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
            >
              <BookOpen className="h-4 w-4 text-current" strokeWidth={1.6} />
              How to Play
            </button>
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                onClick={() => setMobileOpen(false)}
                className="wax-seal-btn mt-2 flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
              >
                <span className="h-2 w-2 rounded-full bg-gold-bright animate-pulse" />
                Return to Room {gameState.roomCode}
              </Link>
            )}
          </div>
        )}
      </header>

      <HowToPlayModal open={howToOpen} onClose={() => setHowToOpen(false)} />
    </>
  );
}
