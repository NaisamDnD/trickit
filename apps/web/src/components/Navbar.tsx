'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Compass,
  Menu,
  Settings,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useGame } from '@/lib/game-store';
import { HowToPlayModal } from './HowToPlayModal';

export function Navbar() {
  const pathname = usePathname();
  const { preferences, updatePreferences, gameState } = useGame();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);

  const navLinks = [
    { href: '/', label: 'Play', icon: Sparkles },
    { href: '/rooms', label: 'Public Rooms', icon: Compass },
    { href: '/account', label: 'Account', icon: User },
    { href: '/settings', label: 'Settings', icon: Settings },
  ];

  const toggleMute = () => {
    updatePreferences({ muted: !preferences.muted });
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-sand bg-canvas/92 backdrop-blur-md pt-safe">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          {/* Brand Logo */}
          <Link
            href="/"
            className="flex items-center gap-2 focus-visible:rounded-lg"
            aria-label="LICK IT Home"
          >
            <img
              src="/brand/logo-primary.svg"
              alt="LICK IT"
              className="h-9 sm:h-10 w-auto"
            />
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-surface text-coral border border-sand'
                      : 'text-plum hover:bg-surface/70 hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setHowToOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold text-plum hover:bg-surface/70 hover:text-ink transition-colors cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              How to Play
            </button>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2">
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-teal/15 border border-teal/30 px-3 py-1.5 text-xs font-bold text-teal hover:bg-teal/20 transition"
              >
                <span className="h-2 w-2 rounded-full bg-teal animate-pulse" />
                Return to {gameState.roomCode}
              </Link>
            )}

            <button
              type="button"
              onClick={toggleMute}
              aria-label={preferences.muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={preferences.muted ? 'Sound Muted' : 'Sound On'}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-sand bg-surface text-ink hover:bg-sand/50 transition-colors cursor-pointer"
            >
              {preferences.muted ? (
                <VolumeX className="h-4 w-4 text-plum/60" />
              ) : (
                <Volume2 className="h-4 w-4 text-coral" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              aria-expanded={mobileOpen}
              className="flex md:hidden h-10 w-10 items-center justify-center rounded-full border border-sand bg-surface text-ink hover:bg-sand/50 transition-colors cursor-pointer"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="md:hidden border-t border-sand bg-canvas px-4 py-3 space-y-1 shadow-lg">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-semibold ${
                    active ? 'bg-surface text-coral' : 'text-ink hover:bg-surface/60'
                  }`}
                >
                  <Icon className="h-4 w-4" />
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
              className="flex w-full items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-semibold text-ink hover:bg-surface/60 cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              How to Play
            </button>
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                onClick={() => setMobileOpen(false)}
                className="flex items-center justify-center gap-2 rounded-2xl bg-teal/15 border border-teal/30 px-4 py-2.5 text-sm font-bold text-teal"
              >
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
