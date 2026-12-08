'use client';

import React from 'react';
import { Armchair, BookOpen, Bot, Check, Copy, Eye, Play, Sparkles, UserMinus, X } from 'lucide-react';
import {
  canFormTeams,
  getTurnSeconds,
  isWatcher,
  MAX_SPECTATORS,
  MIN_PLAYERS,
  type PlayerPublicState,
  type RoomSettings,
  type SanitizedGameState,
} from '@trickit/shared';
import { TEST_IDS } from '@/lib/test-ids';
import { AvatarBadge } from '@/components/AvatarBadge';
import { describeModes } from '@/components/GameModeToggles';
import { ChapterDivider, MidnightPanel, ParchmentSheet } from '@/components/StorybookOrnaments';
import { BotPill, Button } from '@/components/ui';
import { HostSettingsForm } from './HostSettingsForm';

export interface LobbyPanelProps {
  gameState: SanitizedGameState;
  activePlayers: PlayerPublicState[];
  watchers: PlayerPublicState[];
  myPlayer: PlayerPublicState | null;
  actionBusy: boolean;
  seatBusy: boolean;
  onCopyInvite: () => void;
  onSetReady: (ready: boolean) => void;
  onSetWatcher: (watching: boolean) => void;
  onStartGame: () => void;
  onAddBot: () => void;
  onRemoveBot: (playerId: string) => void;
  onKickPlayer: (playerId: string) => void;
  onSaveSettings: (settings: Partial<RoomSettings>) => Promise<{ ok: boolean }>;
}

export function LobbyPanel({
  gameState,
  activePlayers,
  watchers,
  myPlayer,
  actionBusy,
  seatBusy,
  onCopyInvite,
  onSetReady,
  onSetWatcher,
  onStartGame,
  onAddBot,
  onRemoveBot,
  onKickPlayer,
  onSaveSettings,
}: LobbyPanelProps) {
  const teamsBlockStart = gameState.settings.teams && !canFormTeams(activePlayers.length);
  const canStart = activePlayers.length >= MIN_PLAYERS && !teamsBlockStart;
  const occupiedSeatCount = gameState.players.filter((p) => !isWatcher(p)).length;
  const isTableFull = occupiedSeatCount >= gameState.settings.maxPlayers;
  const isWatching = isWatcher(myPlayer);
  const watchersFull = watchers.length >= MAX_SPECTATORS;
  const canTransferHost = activePlayers.some((p) => !p.isBot && p.id !== myPlayer?.id);
  const canSwitchToWatch = Boolean(myPlayer && !isWatching && (!myPlayer.isHost || canTransferHost));

  return (
    <div className="space-y-5">
      <ChapterDivider label="The Moonlit Clearing · The Gathering" tone="dark" />

      <MidnightPanel ornate className="p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <span className="font-fantasy text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-bright">
              Magical Gathering Table
            </span>
            <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-cream leading-tight">
              {gameState.settings.roomName}
            </h2>
            <p className="mt-1 text-sm text-moonlight">
              Gather at least <strong className="text-cream">{MIN_PLAYERS} players</strong> to open
              the storybook (up to{' '}
              <strong className="text-cream">{gameState.settings.maxPlayers}</strong>).
            </p>
          </div>

          <button
            type="button"
            onClick={onCopyInvite}
            className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gold-bright/80 bg-forest-deep/85 px-5 py-3 text-parchment-light hover:border-cream hover:bg-forest transition cursor-pointer shrink-0 shadow-lg"
          >
            <span className="font-fantasy text-[10px] font-bold uppercase tracking-[0.22em] text-moonlight">
              Invitation Seal
            </span>
            <span className="font-code text-2xl sm:text-3xl font-bold tracking-[0.22em] text-gold-bright">
              {gameState.roomCode}
            </span>
            <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-parchment-light/90">
              <Copy className="h-3 w-3 text-gold-bright" /> Copy Invite Link
            </span>
          </button>
        </div>

        <div
          aria-hidden="true"
          className="mt-5 flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-gold-light/30 bg-night/60 px-4 py-4"
        >
          {activePlayers.map((p) => (
            <div
              key={`seat-${p.id}`}
              title={p.isBot ? `${p.name} (Bot)` : p.name}
              className="relative flex flex-col items-center gap-1 px-1.5"
            >
              <div
                className={`rounded-full p-0.5 ${
                  p.isReady || p.isHost
                    ? 'ring-2 ring-gold-bright shadow-[0_0_14px_rgba(235,209,145,0.45)]'
                    : 'opacity-85'
                }`}
              >
                <AvatarBadge
                  avatarId={p.avatar}
                  isPremium={p.isPremium}
                  name={p.name}
                  size="md"
                  isHost={p.isHost}
                  isConnected={p.isConnected}
                  showStatusDot
                />
              </div>
              {p.isBot && (
                <BotPill
                  tone="dark"
                  size="xs"
                  className="absolute -bottom-1.5 border-gold-light/70 bg-midnight-blue shadow-xs"
                />
              )}
            </div>
          ))}

          {Array.from({
            length: Math.max(0, MIN_PLAYERS - activePlayers.length),
          }).map((_, i) => (
            <div
              key={`empty-seat-${i}`}
              className="flex flex-col items-center gap-1 px-1.5 opacity-60"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-dashed border-gold-light/50 bg-midnight-deep/70 text-gold-bright/60">
                <Sparkles className="h-4 w-4" />
              </div>
            </div>
          ))}
        </div>
      </MidnightPanel>

      <div className="grid gap-5 xl:grid-cols-12 items-stretch">
        <ParchmentSheet
          ornate
          className="xl:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-fantasy text-base sm:text-lg font-bold text-forest">
                Seated Players ({activePlayers.length} / {gameState.settings.maxPlayers})
              </h3>
              {gameState.isHost && (
                <span
                  title={
                    isTableFull ? 'Table is full' : 'Add an automated companion to the table'
                  }
                  className="inline-flex shrink-0"
                >
                  <button
                    type="button"
                    disabled={isTableFull || seatBusy}
                    onClick={onAddBot}
                    title={
                      isTableFull ? 'Table is full' : 'Add an automated companion to the table'
                    }
                    className="inline-flex min-h-[44px] sm:min-h-[38px] items-center gap-1.5 rounded-full border border-gold/80 bg-paper px-3.5 py-1.5 font-fantasy text-xs font-bold tracking-wide text-ink shadow-xs hover:border-burgundy hover:bg-[#F7EFE0] hover:text-burgundy transition disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Bot className="h-3.5 w-3.5 text-burgundy" />
                    Add bot
                  </button>
                </span>
              )}
            </div>

            <div className="gold-hairline mb-4" />

            <div className="grid gap-2.5 grid-cols-1">
              {activePlayers.map((player) => (
                <div
                  key={player.id}
                  className="flex items-center justify-between gap-2.5 rounded-xl border border-gold-border/65 bg-paper/92 p-3 shadow-xs"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <AvatarBadge
                      avatarId={player.avatar}
                      isPremium={player.isPremium}
                      name={player.name}
                      size="md"
                      isHost={player.isHost}
                      isConnected={player.isConnected}
                      showStatusDot
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="truncate font-display font-bold text-sm text-ink">
                          {player.name}
                        </span>
                        {player.isBot && <BotPill tone="light" />}
                        {player.id === gameState.myPlayerId && (
                          <span className="text-[10px] font-bold uppercase text-burgundy">
                            (You)
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-medium text-ink-muted">
                        {player.isHost
                          ? 'Host'
                          : player.isReady
                            ? 'Ready to play'
                            : 'Waiting'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                        player.isReady || player.isHost
                          ? 'bg-midnight-blue border-gold-light/65 text-gold-bright'
                          : 'bg-parchment border-gold-border/65 text-ink-muted'
                      }`}
                    >
                      {player.isReady || player.isHost ? 'Ready' : 'Not Ready'}
                    </span>
                    {gameState.isHost &&
                      player.id !== gameState.myPlayerId &&
                      (player.isBot ? (
                        <button
                          type="button"
                          disabled={seatBusy}
                          onClick={() => onRemoveBot(player.id)}
                          title={`Remove bot ${player.name}`}
                          aria-label={`Remove bot ${player.name}`}
                          className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-gold-border/65 text-ink-muted hover:border-burgundy hover:bg-burgundy/10 hover:text-burgundy transition disabled:opacity-70 cursor-pointer"
                        >
                          <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={seatBusy}
                          onClick={() => onKickPlayer(player.id)}
                          title={`Remove ${player.name}`}
                          aria-label={`Remove ${player.name}`}
                          className="flex h-11 w-11 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-gold-border/65 text-ink-muted hover:border-burgundy hover:text-burgundy transition disabled:opacity-70 cursor-pointer"
                        >
                          <UserMinus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>

            {watchers.length > 0 && (
              <div className="mt-5">
                <h4 className="mb-2 flex items-center gap-1.5 font-fantasy text-xs font-bold uppercase tracking-[0.16em] text-ink-muted">
                  <Eye className="h-3.5 w-3.5 text-burgundy" />
                  Watching ({watchers.length})
                </h4>
                <div className="flex flex-wrap gap-2">
                  {watchers.map((watcher) => (
                    <div
                      key={watcher.id}
                      className="inline-flex items-center gap-2 rounded-full border border-gold-border/65 bg-paper/85 py-1 pl-1.5 pr-3 text-xs font-semibold text-ink"
                    >
                      <AvatarBadge
                        avatarId={watcher.avatar}
                        isPremium={watcher.isPremium}
                        name={watcher.name}
                        size="sm"
                        isConnected={watcher.isConnected}
                      />
                      <span className="truncate max-w-[120px]">{watcher.name}</span>
                      {watcher.id === gameState.myPlayerId && (
                        <span className="text-[10px] font-bold uppercase text-burgundy">(You)</span>
                      )}
                      {gameState.isHost && (
                        <button
                          type="button"
                          disabled={seatBusy}
                          onClick={() => onKickPlayer(watcher.id)}
                          title={`Remove ${watcher.name}`}
                          aria-label={`Remove ${watcher.name}`}
                          className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:bg-burgundy/10 hover:text-burgundy transition cursor-pointer disabled:opacity-60"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-gold-border/55 flex flex-wrap items-center gap-3">
            {isWatching ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-light/70 bg-midnight-blue px-3.5 py-2 font-fantasy text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
                  <Eye className="h-3.5 w-3.5" />
                  Watching
                </span>
                {!isTableFull ? (
                  <Button
                    variant="wax"
                    disabled={seatBusy}
                    data-testid={TEST_IDS.takeSeatBtn}
                    onClick={() => onSetWatcher(false)}
                  >
                    <Armchair className="h-4 w-4 text-gold-bright" />
                    Take a seat
                  </Button>
                ) : (
                  <span className="text-xs font-semibold text-ink-muted">
                    All seats are full — watching from the sidelines
                  </span>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onSetReady(!myPlayer?.isReady)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2.5 text-sm font-bold transition cursor-pointer ${
                    myPlayer?.isReady
                      ? 'bg-midnight-blue text-gold-bright border border-gold-light/75 shadow-sm'
                      : 'border border-gold/70 bg-paper text-ink hover:border-midnight-blue'
                  }`}
                >
                  <Check className="h-4 w-4" />
                  {myPlayer?.isReady ? 'Ready' : 'Mark Ready'}
                </button>

                {canSwitchToWatch && (
                  <Button
                    variant="parchment"
                    disabled={seatBusy || watchersFull}
                    data-testid={TEST_IDS.watchInsteadBtn}
                    title={
                      watchersFull
                        ? 'Spectator capacity is full'
                        : myPlayer?.isHost
                          ? 'Pass host to another player and watch'
                          : 'Give up your seat and watch'
                    }
                    onClick={() => onSetWatcher(true)}
                  >
                    <Eye className="h-4 w-4" />
                    Watch instead
                  </Button>
                )}

                {gameState.isHost && (
                  <Button
                    variant="wax"
                    size="lg"
                    disabled={!canStart || actionBusy}
                    onClick={onStartGame}
                    className="px-7 py-2.5"
                  >
                    <Play className="h-4 w-4 fill-current text-gold-bright" />
                    {actionBusy
                      ? 'Starting...'
                      : canStart
                        ? 'Start Game'
                        : teamsBlockStart
                          ? 'Teams need an even number of players (min 4)'
                          : `Waiting for ${MIN_PLAYERS - activePlayers.length} more...`}
                  </Button>
                )}
              </>
            )}
          </div>
        </ParchmentSheet>

        <ParchmentSheet className="xl:col-span-5 p-5 sm:p-6 flex flex-col justify-between">
          {gameState.isHost ? (
            <HostSettingsForm
              settings={gameState.settings}
              isPremium={Boolean(myPlayer?.isPremium)}
              onSave={onSaveSettings}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-burgundy" />
                <h3 className="font-fantasy text-base font-bold text-forest">Chronicle Rules</h3>
              </div>
              <div className="gold-hairline" />
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between border-b border-aged-paper/60 pb-2">
                  <dt className="text-ink-muted">Visibility</dt>
                  <dd className="font-bold capitalize text-ink">
                    {gameState.settings.visibility}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-aged-paper/60 pb-2">
                  <dt className="text-ink-muted">Winning Score</dt>
                  <dd className="font-code font-bold text-ink">
                    {gameState.settings.winningScore} pts
                  </dd>
                </div>
                <div className="flex justify-between border-b border-aged-paper/60 pb-2">
                  <dt className="text-ink-muted">Max Rounds</dt>
                  <dd className="font-bold text-ink">
                    {gameState.settings.maxRounds ?? 'Unlimited'}
                  </dd>
                </div>
                <div className="flex justify-between border-b border-aged-paper/60 pb-2">
                  <dt className="text-ink-muted">Turn Timer</dt>
                  <dd className="font-code font-bold text-ink">
                    {getTurnSeconds(gameState.settings)}s
                  </dd>
                </div>
                <div className="flex justify-between border-b border-aged-paper/60 pb-2">
                  <dt className="text-ink-muted">Deck &amp; modes</dt>
                  <dd className="font-bold text-ink">{describeModes(gameState.settings)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Late Join</dt>
                  <dd className="font-bold text-ink">
                    {gameState.settings.allowLateJoin ? 'Allowed' : 'Closed'}
                  </dd>
                </div>
              </dl>
              <p className="font-display text-sm text-ink-muted pt-1">
                Waiting for the Host to begin the tale...
              </p>
            </div>
          )}
        </ParchmentSheet>
      </div>
    </div>
  );
}
