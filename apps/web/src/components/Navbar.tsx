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
          <div className="flex items-center gap-2.5">
            {gameState && !pathname.startsWith('/room/') && (
              <Link
                href={`/room/${gameState.roomCode}`}
                className="wax-seal-btn hidden sm:inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4BA82]"
              >
                <span className="h-2 w-2 rounded-full bg-[#D4BA82] animate-pulse" />
                Return to {gameState.roomCode}
              </Link>
            )}

            <button
              type="button"
              onClick={toggleMute}
              aria-label={preferences.muted ? 'Unmute sound effects' : 'Mute sound effects'}
              title={preferences.muted ? 'Sound Muted' : 'Sound On'}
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
