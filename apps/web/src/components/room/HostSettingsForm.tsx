'use client';

import React, { useEffect, useState } from 'react';
import { Globe, Lock, Settings2 } from 'lucide-react';
import {
  BOT_DIFFICULTIES,
  DEFAULT_ROOM_SETTINGS,
  getMaxPlayersCap,
  getTurnSeconds,
  MIN_PLAYERS,
  ROOM_NAME_MAX_LENGTH,
  SETTINGS_LIMITS,
  type BotDifficulty,
  type RoomSettings,
  type RoomVisibility,
} from '@trickit/shared';
import { useToast } from '@/lib/app-providers';
import { DeckPicker, GameModeToggles } from '@/components/GameModeToggles';
import { Button, Field, Input, Select } from '@/components/ui';

// The host form offers a coarser slice of SETTINGS_LIMITS; clamping keeps it inside what the server accepts.
const WINNING_SCORE_SLIDER = {
  min: Math.max(10, SETTINGS_LIMITS.winningScore.min),
  max: Math.min(60, SETTINGS_LIMITS.winningScore.max),
  step: 5,
};
const TURN_TIMER_SLIDER = {
  min: Math.max(30, SETTINGS_LIMITS.turnTimeoutSeconds.min),
  max: Math.min(180, SETTINGS_LIMITS.turnTimeoutSeconds.max),
  step: 15,
};

export interface HostSettingsFormProps {
  settings: RoomSettings;
  isPremium: boolean;
  onSave: (settings: Partial<RoomSettings>) => Promise<{ ok: boolean }>;
}

export function HostSettingsForm({ settings, isPremium, onSave }: HostSettingsFormProps) {
  const pushToast = useToast();

  const [roomName, setRoomName] = useState(settings.roomName);
  const [visibility, setVisibility] = useState<RoomVisibility>(settings.visibility);
  const [maxPlayers, setMaxPlayers] = useState(settings.maxPlayers);
  const [winningScore, setWinningScore] = useState(settings.winningScore);
  const [maxRounds, setMaxRounds] = useState<string>(
    settings.maxRounds !== null ? String(settings.maxRounds) : '',
  );
  const [allowLateJoin, setAllowLateJoin] = useState(settings.allowLateJoin);
  const [timeout, setTimeoutVal] = useState(settings.turnTimeoutSeconds);
  const [modes, setModes] = useState({
    blitz: settings.blitz,
    teams: settings.teams,
    deck: settings.deck,
  });
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>(settings.botDifficulty);

  useEffect(() => {
    setRoomName(settings.roomName);
    setVisibility(settings.visibility);
    setMaxPlayers(settings.maxPlayers);
    setWinningScore(settings.winningScore);
    setMaxRounds(settings.maxRounds !== null ? String(settings.maxRounds) : '');
    setAllowLateJoin(settings.allowLateJoin);
    setTimeoutVal(settings.turnTimeoutSeconds);
    setModes({
      blitz: settings.blitz,
      teams: settings.teams,
      deck: settings.deck,
    });
    setBotDifficulty(settings.botDifficulty);
  }, [settings]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMaxRounds = maxRounds.trim()
      ? Math.max(
          SETTINGS_LIMITS.maxRounds.min,
          Math.min(SETTINGS_LIMITS.maxRounds.max, Number.parseInt(maxRounds, 10)),
        )
      : null;

    const res = await onSave({
      roomName: roomName.trim() || DEFAULT_ROOM_SETTINGS.roomName,
      visibility,
      maxPlayers: Math.min(maxPlayers, getMaxPlayersCap(isPremium)),
      winningScore,
      maxRounds: Number.isNaN(parsedMaxRounds) ? null : parsedMaxRounds,
      allowLateJoin,
      turnTimeoutSeconds: timeout,
      botDifficulty,
      ...modes,
    });
    if (res.ok) {
      pushToast('Room settings updated', 'success');
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Settings2 className="h-4 w-4 text-burgundy" />
          <h3 className="font-fantasy text-base font-bold text-forest">Chronicle Settings</h3>
        </div>
        <Button type="submit" variant="midnight" size="sm" className="sm:min-h-[36px]">
          Save Settings
        </Button>
      </div>

      <div className="gold-hairline" />

      <div className="space-y-3.5">
        <Field id="settings-room-name" label="Room Name" labelVariant="compact">
          <Input
            id="settings-room-name"
            type="text"
            density="compact"
            maxLength={ROOM_NAME_MAX_LENGTH}
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            className="mt-1"
          />
        </Field>

        <div>
          <span className="block font-fantasy text-[11px] font-bold uppercase tracking-[0.14em] text-ink-muted">
            Visibility
          </span>
          <div className="mt-1 grid grid-cols-2 gap-2" role="group" aria-label="Room visibility">
            <button
              type="button"
              aria-pressed={visibility === 'public'}
              onClick={() => setVisibility('public')}
              className={`flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                visibility === 'public'
                  ? 'border-midnight-blue bg-midnight-blue text-gold-bright'
                  : 'border-gold-border/60 bg-paper text-ink-muted'
              }`}
            >
              <Globe className="h-3.5 w-3.5" /> Public
            </button>
            <button
              type="button"
              aria-pressed={visibility === 'private'}
              onClick={() => setVisibility('private')}
              className={`flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border py-1.5 text-xs font-bold cursor-pointer transition ${
                visibility === 'private'
                  ? 'border-burgundy bg-burgundy text-parchment-light'
                  : 'border-gold-border/60 bg-paper text-ink-muted'
              }`}
            >
              <Lock className="h-3.5 w-3.5" /> Private
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="settings-max-players"
              className="block text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted"
            >
              Max Players ({maxPlayers})
            </label>
            <input
              id="settings-max-players"
              type="range"
              min={MIN_PLAYERS}
              max={getMaxPlayersCap(isPremium)}
              value={maxPlayers}
              onChange={(e) => setMaxPlayers(Number(e.target.value))}
              className="mt-2 w-full accent-burgundy cursor-pointer"
            />
          </div>

          <div>
            <label
              htmlFor="settings-winning-score"
              className="block text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted"
            >
              Goal ({winningScore} pts)
            </label>
            <input
              id="settings-winning-score"
              type="range"
              min={WINNING_SCORE_SLIDER.min}
              max={WINNING_SCORE_SLIDER.max}
              step={WINNING_SCORE_SLIDER.step}
              value={winningScore}
              onChange={(e) => setWinningScore(Number(e.target.value))}
              className="mt-2 w-full accent-gold cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="settings-max-rounds"
              className="block text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted"
            >
              Max Rounds
            </label>
            <Input
              id="settings-max-rounds"
              type="number"
              density="compact"
              min={SETTINGS_LIMITS.maxRounds.min}
              max={SETTINGS_LIMITS.maxRounds.max}
              placeholder="Unlimited"
              value={maxRounds}
              onChange={(e) => setMaxRounds(e.target.value)}
              className="mt-1 py-1.5"
            />
          </div>

          <div>
            <label
              htmlFor="settings-turn-timer"
              className="block text-[11px] font-bold uppercase tracking-[0.12em] text-ink-muted"
            >
              Turn Timer ({getTurnSeconds({ ...modes, turnTimeoutSeconds: timeout })}s)
            </label>
            <input
              id="settings-turn-timer"
              type="range"
              disabled={modes.blitz}
              min={TURN_TIMER_SLIDER.min}
              max={TURN_TIMER_SLIDER.max}
              step={TURN_TIMER_SLIDER.step}
              value={timeout}
              onChange={(e) => setTimeoutVal(Number(e.target.value))}
              className="mt-2 w-full accent-midnight-blue cursor-pointer"
            />
          </div>
        </div>

        <Field id="settings-bot-difficulty" label="Bot difficulty" labelVariant="compact">
          <Select
            id="settings-bot-difficulty"
            value={botDifficulty}
            onChange={(e) => setBotDifficulty(e.target.value as BotDifficulty)}
            className="mt-1"
          >
            {BOT_DIFFICULTIES.map((difficulty) => (
              <option key={difficulty} value={difficulty}>
                {difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}
              </option>
            ))}
          </Select>
        </Field>

        <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-ink cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={allowLateJoin}
            onChange={(e) => setAllowLateJoin(e.target.checked)}
            className="h-4 w-4 rounded accent-burgundy"
          />
          Allow late join as spectator / next round
        </label>

        <DeckPicker
          value={modes.deck}
          onChange={(deck) => setModes({ ...modes, deck })}
        />
        <GameModeToggles value={modes} onChange={setModes} />
      </div>
    </form>
  );
}
