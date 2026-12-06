'use client';

import { BLITZ_TURN_SECONDS, CARD_DECKS, DECK_IDS, type DeckId, type RoomSettings } from '@lick-it/shared';

type ModeSettings = Pick<RoomSettings, 'blitz' | 'teams'>;

const MODES: { key: keyof ModeSettings; label: string; hint: string }[] = [
  { key: 'blitz', label: 'Blitz', hint: `${BLITZ_TURN_SECONDS}s turns` },
  { key: 'teams', label: 'Teams of 2', hint: 'Random pairs, even players' },
];

const DECK_HINTS: Record<DeckId, string> = {
  classic: 'Painted storybook',
  claydreams: 'Handmade clay worlds',
};

function optionClass(on: boolean): string {
  return `min-h-[42px] rounded-xl border px-2 py-1.5 text-xs sm:text-sm font-semibold transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#713D46] ${
    on
      ? 'border-[#D4BA82] bg-[#172B27] text-[#EBD191] shadow-xs'
      : 'border-[#C6A76C]/60 bg-[#FFFBF2] text-[#5F4D3E] hover:border-[#B69A62]'
  }`;
}

export function GameModeToggles<T extends ModeSettings>({
  value,
  onChange,
}: {
  value: T;
  onChange: (next: T) => void;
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
            className={optionClass(on)}
          >
            {mode.label}
            <span className="block text-[11px] font-normal opacity-80">{mode.hint}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DeckPicker({ value, onChange }: { value: DeckId; onChange: (deck: DeckId) => void }) {
  return (
    <div role="radiogroup" aria-label="Card deck" className="grid grid-cols-2 gap-2">
      {DECK_IDS.map((deck) => (
        <button
          key={deck}
          type="button"
          role="radio"
          aria-checked={value === deck}
          onClick={() => onChange(deck)}
          className={optionClass(value === deck)}
        >
          {CARD_DECKS[deck].name}
          <span className="block text-[11px] font-normal opacity-80">{DECK_HINTS[deck]}</span>
        </button>
      ))}
    </div>
  );
}

export function describeModes(settings: ModeSettings & { deck: DeckId }): string {
  return [CARD_DECKS[settings.deck].name, ...MODES.filter((m) => settings[m.key]).map((m) => m.label)].join(' · ');
}
