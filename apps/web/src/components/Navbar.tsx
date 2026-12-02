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
      <header className="sticky top-0 z-30 border-b border-[#B69A62]/30 bg-[#172B27]/95 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Brand Logo */}
          <Link
            href="/"
            className="flex items-center gap-2 rounded-lg transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
            aria-label="LICK IT Home"
          >
            <img
              src="/brand/logo-primary-light.svg"
              alt="LICK IT"
              className="h-9 sm:h-10 w-auto"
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
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82] ${
                    active
                      ? 'bg-[#223C36] text-[#F7EFE0] border border-[#B69A62]/55'
                      : 'text-[#D8C5A5] border border-transparent hover:bg-[#223C36]/60 hover:text-[#F7EFE0]'
                  }`}
                >
                  <Icon className="h-4 w-4 text-current" strokeWidth={1.5} />
                  {label}
                </Link>
              );
            })}

            <span aria-hidden="true" className="mx-1 h-4 w-px bg-[#B69A62]/30" />

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-[#D8C5A5] border border-transparent hover:bg-[#223C36]/60 hover:text-[#F7EFE0] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
            >
              <BookOpen className="h-4 w-4 text-current" strokeWidth={1.5} />
              How to Play
            </button>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                className="wax-seal-btn hidden sm:inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
              >
                <span className="h-2 w-2 rounded-full bg-[#D4BA82] animate-pulse" />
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
                className={`relative flex h-10 w-10 items-center justify-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82] ${
                  preferences.musicEnabled
                    ? 'border-[#B69A62]/55 bg-[#223C36]/90 text-[#F0E5CF] hover:border-[#D4BA82]/80'
                    : 'border-[#B69A62]/35 bg-[#0F1F1C]/80 text-[#D8C5A5]/60 hover:border-[#D4BA82]/70 hover:text-[#F0E5CF]'
                }`}
              >
                <Music className="h-4 w-4 text-current" strokeWidth={1.5} />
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
                  className="absolute right-0 mt-2 w-64 rounded-2xl border border-[#B69A62]/45 bg-[#0F1F1C] p-4 text-[#F0E5CF] shadow-[0_14px_32px_-8px_rgba(7,15,13,0.75)]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-sans text-[13px] font-medium text-[#F7EFE0]">
                        Background music
                      </p>
                      <p className="truncate font-sans text-xs font-normal text-[#D8C5A5]/80">
                        {SOUNDTRACK_TITLE}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Toggle background music"
                      aria-checked={preferences.musicEnabled}
                      onClick={toggleMusic}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82] ${
                        preferences.musicEnabled
                          ? 'border-[#B69A62] bg-[#223C36]'
                          : 'border-[#B69A62]/40 bg-[#172B27]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full transition-transform ${
                          preferences.musicEnabled
                            ? 'translate-x-6 bg-[#D4BA82]'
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
                      <span className="font-sans text-xs font-medium tabular-nums text-[#F0E5CF]">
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
                      className="mt-2 w-full accent-[#B69A62] disabled:opacity-40 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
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
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#B69A62]/40 bg-[#0F1F1C]/80 text-[#F0E5CF] hover:border-[#D4BA82]/75 hover:bg-[#223C36] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
            >
              {preferences.muted ? (
                <VolumeX className="h-4 w-4 text-current opacity-60" strokeWidth={1.5} />
              ) : (
                <Volume2 className="h-4 w-4 text-current" strokeWidth={1.5} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              className="flex md:hidden h-10 w-10 items-center justify-center rounded-full border border-[#B69A62]/40 bg-[#0F1F1C]/80 text-[#F0E5CF] hover:border-[#D4BA82]/75 hover:bg-[#223C36] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
            >
              {mobileOpen ? (
                <X className="h-5 w-5 text-current" strokeWidth={1.5} />
              ) : (
                <Menu className="h-5 w-5 text-current" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="md:hidden border-t border-[#B69A62]/30 bg-[#0F1F1C] px-4 py-3.5 space-y-1.5">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82] ${
                    active
                      ? 'bg-[#223C36] text-[#F7EFE0] border border-[#B69A62]/50'
                      : 'text-[#D8C5A5] hover:bg-[#223C36]/60 hover:text-[#F7EFE0]'
                  }`}
                >
                  <Icon className="h-4 w-4 text-current" strokeWidth={1.5} />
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
              className="flex w-full items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium text-[#D8C5A5] hover:bg-[#223C36]/60 hover:text-[#F7EFE0] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
            >
              <BookOpen className="h-4 w-4 text-current" strokeWidth={1.5} />
              How to Play
            </button>
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                onClick={() => setMobileOpen(false)}
                className="wax-seal-btn mt-2 flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
              >
                <span className="h-2 w-2 rounded-full bg-[#D4BA82] animate-pulse" />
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
