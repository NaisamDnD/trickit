'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Crown, FastForward, FlagOff, UserMinus, Wrench, X } from 'lucide-react';
import { isWatcher, type DevAction, type SanitizedGameState } from '@trickit/shared';
import { TEST_IDS } from '@/lib/test-ids';
import { ParchmentSheet } from '@/components/StorybookOrnaments';
import { Button, Modal } from '@/components/ui';

type PendingConfirm =
  | { kind: 'end_game' }
  | { kind: 'kick'; playerId: string; playerName: string }
  | null;

export interface DevRoomMenuProps {
  gameState: SanitizedGameState;
  busy: boolean;
  onAction: (action: DevAction) => void;
}

export function DevRoomMenu({ gameState, busy, onAction }: DevRoomMenuProps) {
  const menuId = useId();
  const confirmTitleId = useId();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenuOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const frameId = window.requestAnimationFrame(() => {
      const firstItem = menuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitem"]:not([disabled])',
      );
      firstItem?.focus();
    });

    const onPointerDown = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
      }
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  if (!gameState.isDev) return null;

  const otherPlayers = gameState.players.filter((p) => p.id !== gameState.myPlayerId);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') ??
        [],
    );
    if (items.length === 0) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const runDirectAction = (action: DevAction) => {
    closeMenu(false);
    onAction(action);
  };

  const handleConfirm = () => {
    if (!pendingConfirm) return;
    const action: DevAction =
      pendingConfirm.kind === 'end_game'
        ? { type: 'end_game' }
        : { type: 'kick', targetPlayerId: pendingConfirm.playerId };
    setPendingConfirm(null);
    onAction(action);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-label="Dev tools"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        data-testid={TEST_IDS.devMenuBtn}
        className="inline-flex min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] items-center justify-center rounded-full border border-gold/35 bg-forest-deep/85 text-moonlight hover:border-gold-bright hover:text-cream transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-bright"
      >
        <Wrench className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
      </button>

      {menuOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Dev tools"
          data-testid={TEST_IDS.devMenu}
          onKeyDown={handleMenuKeyDown}
          className="surface-midnight absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl border border-gold-light/45 p-2 shadow-[0_20px_48px_rgba(6,12,18,0.8)] text-cream"
        >
          <div className="space-y-1">
            <button
              type="button"
              role="menuitem"
              disabled={busy || gameState.isHost}
              data-testid={TEST_IDS.devTakeHostBtn}
              onClick={() => runDirectAction({ type: 'take_host' })}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-cream hover:bg-forest/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold-bright disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
            >
              <Crown className="h-3.5 w-3.5 text-gold-bright shrink-0" aria-hidden="true" />
              <span>{gameState.isHost ? 'Take host (host)' : 'Take host'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busy}
              data-testid={TEST_IDS.devSkipPhaseBtn}
              onClick={() => runDirectAction({ type: 'skip_phase' })}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-cream hover:bg-forest/80 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold-bright disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
            >
              <FastForward className="h-3.5 w-3.5 text-gold-bright shrink-0" aria-hidden="true" />
              <span>Skip phase</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={busy}
              data-testid={TEST_IDS.devEndGameBtn}
              onClick={() => {
                closeMenu(false);
                setPendingConfirm({ kind: 'end_game' });
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#F3A59E] hover:bg-burgundy/40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold-bright disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
            >
              <FlagOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>End game</span>
            </button>
          </div>

          <div className="my-2 border-t border-gold-light/20" role="separator" />

          <p className="px-3 pb-1 font-fantasy text-[10px] font-bold uppercase tracking-[0.16em] text-moonlight">
            Players
          </p>

          {otherPlayers.length === 0 ? (
            <p className="px-3 py-1.5 text-xs text-moonlight/75">No other players</p>
          ) : (
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {otherPlayers.map((player) => (
                <div
                  key={player.id}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs"
                >
                  <span className="min-w-0 truncate text-parchment-light">
                    {player.name}
                    {player.isBot && (
                      <span className="ml-1 text-[10px] text-moonlight">(Bot)</span>
                    )}
                    {isWatcher(player) && (
                      <span className="ml-1 text-[10px] text-moonlight">(Watching)</span>
                    )}
                  </span>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    aria-label={`Kick ${player.name}`}
                    data-testid={TEST_IDS.devKickBtn(player.id)}
                    onClick={() => {
                      closeMenu(false);
                      setPendingConfirm({
                        kind: 'kick',
                        playerId: player.id,
                        playerName: player.name,
                      });
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full border border-burgundy/60 bg-burgundy/25 px-2.5 py-1 text-[11px] font-semibold text-[#F3A59E] hover:bg-burgundy/55 hover:text-cream focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold-bright disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
                  >
                    <UserMinus className="h-3 w-3" aria-hidden="true" />
                    Kick
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <Modal
        open={Boolean(pendingConfirm)}
        onClose={() => setPendingConfirm(null)}
        ariaLabelledBy={confirmTitleId}
        panelClassName="w-full max-w-sm"
      >
        {pendingConfirm && (
          <ParchmentSheet ornate className="p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 id={confirmTitleId} className="font-display text-xl font-bold text-forest">
                {pendingConfirm.kind === 'end_game'
                  ? 'End this game?'
                  : `Kick ${pendingConfirm.playerName}?`}
              </h2>
              <button
                type="button"
                onClick={() => setPendingConfirm(null)}
                aria-label="Close modal"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-aged-paper bg-paper text-ink-muted hover:text-forest cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-burgundy"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-2 font-display text-sm text-ink-muted">
              {pendingConfirm.kind === 'end_game'
                ? 'This will end the active game immediately and move the table to final results.'
                : `${pendingConfirm.playerName} will be removed from this room immediately.`}
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <Button variant="parchment" size="sm" onClick={() => setPendingConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant="wax"
                size="sm"
                disabled={busy}
                data-testid={TEST_IDS.devConfirmBtn}
                onClick={handleConfirm}
              >
                {pendingConfirm.kind === 'end_game' ? 'End game' : 'Kick'}
              </Button>
            </div>
          </ParchmentSheet>
        )}
      </Modal>
    </div>
  );
}
