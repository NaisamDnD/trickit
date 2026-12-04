'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Compass,
  Menu,
  Music,
  Settings,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useGame } from '@/lib/game-store';
import { SOUNDTRACK_TITLE } from '@/lib/music';
import { HowToPlayModal } from './HowToPlayModal';

export function Navbar() {
  const pathname = usePathname();
  const { preferences, updatePreferences, gameState } = useGame();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const musicMenuRef = useRef<HTMLDivElement | null>(null);

  const navLinks = [
    { href: '/', label: 'Play', icon: Sparkles },
    { href: '/rooms', label: 'Public Rooms', icon: Compass },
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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMusicOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [musicOpen]);

  const toggleMute = () => {
    updatePreferences({ muted: !preferences.muted });
  };

  const toggleMusic = () => {
    updatePreferences({ musicEnabled: !preferences.musicEnabled });
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#D4BA82]/35 bg-[#0E1824]/88 backdrop-blur-md pt-safe shadow-[0_8px_28px_rgba(4,10,16,0.55)]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Fantasy Gilded Emblem & Wordmark */}
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            aria-label="LICK IT Home"
          >
            <img
              src="/assets/branding/lick-it-wordmark.svg"
              alt="LICK IT"
              className="h-10 sm:h-11 w-auto drop-shadow-[0_2px_10px_rgba(235,209,145,0.22)]"
            />
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191] ${
                    active
                      ? 'bg-gradient-to-b from-[#202A46] to-[#172B27] text-[#F8F0DF] border border-[#D4BA82]/65 shadow-[0_0_14px_rgba(235,209,145,0.18)]'
                      : 'text-[#D8C5A5] border border-transparent hover:bg-[#202A46]/65 hover:border-[#B69A62]/35 hover:text-[#F8F0DF]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 ${active ? 'text-[#EBD191]' : 'text-current'}`}
                    strokeWidth={1.6}
                  />
                  {label}
                </Link>
              );
            })}

            <span aria-hidden="true" className="mx-1.5 h-4 w-px bg-[#B69A62]/35" />

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-[#EBD191] border border-[#B69A62]/35 bg-[#172B27]/55 hover:bg-[#202A46]/75 hover:border-[#EBD191]/70 transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              <BookOpen className="h-4 w-4 text-[#EBD191]" strokeWidth={1.6} />
              How to Play
            </button>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                className="wax-seal-btn hidden sm:inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
              >
                <span className="h-2 w-2 rounded-full bg-[#EBD191] animate-pulse" />
                Return to {gameState.roomCode}
              </Link>
            )}

            {/* Background Music Popover */}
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
                className={`relative flex h-10 w-10 items-center justify-center rounded-full border transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191] ${
                  preferences.musicEnabled
                    ? 'border-[#D4BA82]/60 bg-[#202A46]/85 text-[#F8F0DF] hover:border-[#EBD191]'
                    : 'border-[#B69A62]/35 bg-[#131A2F]/80 text-[#D8C5A5]/60 hover:border-[#D4BA82]/70 hover:text-[#F8F0DF]'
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
                  role="dialog"
                  aria-label="Background music"
                  className="surface-midnight absolute right-0 mt-2 w-64 rounded-2xl p-4 text-[#F8F0DF]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-sans text-[13px] font-semibold text-[#F8F0DF]">
                        Background music
                      </p>
                      <p className="truncate font-display italic text-xs text-[#D8C5A5]/85">
                        {SOUNDTRACK_TITLE}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Toggle background music"
                      aria-checked={preferences.musicEnabled}
                      onClick={toggleMusic}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191] ${
                        preferences.musicEnabled
                          ? 'border-[#EBD191] bg-[#243D32]'
                          : 'border-[#B69A62]/40 bg-[#0D1B18]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                          preferences.musicEnabled
                            ? 'translate-x-6 bg-[#EBD191]'
                            : 'translate-x-1 bg-[#D8C5A5]/50'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="navbar-music-volume"
                        className="font-sans text-xs font-medium text-[#D8C5A5]"
                      >
                        Music volume
                      </label>
                      <span className="font-sans text-xs font-medium tabular-nums text-[#F8F0DF]">
                        {Math.round(preferences.musicVolume * 100)}%
                      </span>
                    </div>
                    <input
                      id="navbar-music-volume"
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      disabled={!preferences.musicEnabled}
                      value={preferences.musicVolume}
                      onChange={(e) =>
                        updatePreferences({ musicVolume: Number(e.target.value) })
                      }
                      className="mt-2 w-full accent-[#EBD191] disabled:opacity-40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Sound Effects Quick Mute */}
            <button
              type="button"
              onClick={toggleMute}
              aria-label={preferences.muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={preferences.muted ? 'Sound Effects Muted' : 'Sound Effects On'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#B69A62]/40 bg-[#131A2F]/80 text-[#F8F0DF] hover:border-[#EBD191]/75 hover:bg-[#202A46] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              {preferences.muted ? (
                <VolumeX className="h-4 w-4 text-current opacity-60" strokeWidth={1.6} />
              ) : (
                <Volume2 className="h-4 w-4 text-current" strokeWidth={1.6} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              className="flex md:hidden h-10 w-10 items-center justify-center rounded-full border border-[#B69A62]/45 bg-[#131A2F]/85 text-[#F8F0DF] hover:border-[#EBD191] hover:bg-[#202A46] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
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

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="md:hidden border-t border-[#B69A62]/30 bg-[#0E1824]/98 px-4 py-3.5 space-y-1.5">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191] ${
                    active
                      ? 'bg-[#202A46] text-[#F8F0DF] border border-[#D4BA82]/55'
                      : 'text-[#D8C5A5] hover:bg-[#202A46]/65 hover:text-[#F8F0DF]'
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
              className="flex w-full items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-[#EBD191] hover:bg-[#202A46]/65 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
            >
              <BookOpen className="h-4 w-4 text-current" strokeWidth={1.6} />
              How to Play
            </button>
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                onClick={() => setMobileOpen(false)}
                className="wax-seal-btn mt-2 flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EBD191]"
              >
                <span className="h-2 w-2 rounded-full bg-[#EBD191] animate-pulse" />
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
