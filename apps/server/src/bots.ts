import { randomInt } from 'node:crypto';
import { AVATAR_PRESETS, type RoundSummary } from '@lick-it/shared';

export const BOT_NAMES = [
  'Bramble',
  'Wisp',
  'Thimble',
  'Marrow',
  'Fennick',
  'Juniper',
  'Quill',
  'Sorrel',
  'Pip',
  'Hollow',
  'Tansy',
  'Larkspur',
  'Cinder',
  'Clover',
  'Alder',
  'Vespera',
] as const;

export const BOT_CLUES = [
  'A memory you almost forgot',
  'Quiet before the storm',
  'Follow the golden thread',
  'Between two worlds',
  'A secret hiding in plain sight',
  'Midnight daydream',
  'Where the road disappears',
  'Too fragile to hold',
  'An unexpected visitor',
  'Echoes of childhood',
  'The door left ajar',
  'Floating above the noise',
  'Lost in translation',
  'A small spark in the dark',
  'Waiting for the tide',
  'Out of place, yet right at home',
  'Wish upon a falling lantern',
  'The calm after midnight',
  'A map to nowhere',
  'Borrowed wings',
  'The clock that forgot to strike',
  'Footprints in stardust',
  'Letters never sent',
  'A bridge made of whispers',
] as const;

export function pickRandomItem<T>(items: readonly T[]): T {
  return items[randomInt(0, items.length)]!;
}

export function pickBotName(existingNames: Iterable<string>): string {
  const taken = new Set<string>();
  for (const name of existingNames) {
    taken.add(name.trim().toLowerCase());
  }

  const available = BOT_NAMES.filter((candidate) => !taken.has(candidate.toLowerCase()));
  if (available.length > 0) {
    return pickRandomItem(available);
  }

  for (let suffix = 1; suffix <= 99; suffix += 1) {
    const fallback = `Bot ${suffix}`;
    if (!taken.has(fallback.toLowerCase())) {
      return fallback;
    }
  }
  return `Bot ${Date.now() % 1000}`;
}

export function pickPreferredBotAvatar(players: readonly { avatar: string }[]): string {
  const taken = new Set(players.map((p) => p.avatar));
  const unused = AVATAR_PRESETS.filter((preset) => !taken.has(preset.id));
  if (unused.length > 0) {
    return pickRandomItem(unused).id;
  }
  return pickRandomItem(AVATAR_PRESETS).id;
}

export function pickBotClue(roundHistory: readonly RoundSummary[]): string {
  const used = new Set(roundHistory.map((round) => round.clue.trim().toLowerCase()));
  const fresh = BOT_CLUES.filter((clue) => !used.has(clue.toLowerCase()));
  if (fresh.length > 0) {
    return pickRandomItem(fresh);
  }
  return pickRandomItem(BOT_CLUES);
}

export function computeBotDelayMs(minMs: number, maxMs: number): number {
  const low = Math.max(0, Math.floor(minMs));
  const high = Math.max(low, Math.floor(maxMs));
  if (low === high) {
    return low;
  }
  return randomInt(low, high + 1);
}
