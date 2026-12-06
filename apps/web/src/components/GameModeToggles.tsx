'use client';

import { BLITZ_TURN_SECONDS, type RoomSettings } from '@lick-it/shared';

type ModeSettings = Pick<RoomSettings, 'blitz' | 'teams'>;

const MODES: { key: keyof ModeSettings; label: string; hint: string }[] = [
  { key: 'blitz', label: 'Blitz', hint: `${BLITZ_TURN_SECONDS}s turns` },
  { key: 'teams', label: 'Teams of 2', hint: 'Random pairs, even players' },
];

export function GameModeToggles({
  value,
  onChange,
}: {
  value: ModeSettings;
  onChange: (next: ModeSettings) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {MODES.map((mode) => {
        const on = value[mode.key];
        return (
          <button
            key={mode.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange({ ...value, [mode.key]: !on })}
            className={`min-h-[42px] rounded-xl border px-2 py-1.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#713D46] ${
              on
                ? 'border-[#D4BA82] bg-[#172B27] text-[#EBD191] shadow-xs'
                : 'border-[#C6A76C]/60 bg-[#FFFBF2] text-[#5F4D3E] hover:border-[#B69A62]'
            }`}
          >
            {mode.label}
            <span className="block text-[11px] font-normal opacity-80">{mode.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

export function describeModes(settings: ModeSettings): string {
  return MODES.filter((m) => settings[m.key]).map((m) => m.label).join(' · ') || 'Classic';
}
