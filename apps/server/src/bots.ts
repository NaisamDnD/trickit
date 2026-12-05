import { randomInt } from 'node:crypto';
import { AVATAR_PRESETS, sanitizeText, type RoundSummary } from '@lick-it/shared';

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

export function normalizeClueForDedup(clue: string): string {
  const base = sanitizeText(clue).toLowerCase();
  if (!base) {
    return '';
  }
  const stripped = base
    .replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped || base;
}

export function pickBotClue(roundHistory: readonly RoundSummary[]): string {
  const used = new Set(roundHistory.map((round) => normalizeClueForDedup(round.clue)));
  const fresh = BOT_CLUES.filter((clue) => !used.has(normalizeClueForDedup(clue)));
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

/**
 * Computes randomized, staggered thinking delays (in ms) for `count` bots acting in the
 * same phase, clamping cleanly to `maxAllowedMs` when a phase deadline buffer applies.
 */
export function computeStaggeredBotDelaysMs(
  count: number,
  minMs: number,
  maxMs: number,
  maxAllowedMs?: number | null,
): number[] {
  if (count <= 0) {
    return [];
  }

  let low = Math.max(0, Math.floor(minMs));
  let high = Math.max(low, Math.floor(maxMs));

  if (maxAllowedMs !== undefined && maxAllowedMs !== null) {
    const cap = Math.max(0, Math.floor(maxAllowedMs));
    high = Math.min(high, cap);
    if (low > high) {
      // Preserve gentle staggering even when a short turn timer compresses the window
      low = Math.floor(high * 0.6);
    }
  }

  if (count === 1) {
    return [computeBotDelayMs(low, high)];
  }

  const span = high - low;
  const delays: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const bandStart = low + Math.floor((span * i) / count);
    const bandEnd = i === count - 1 ? high : low + Math.floor((span * (i + 1)) / count);
    delays.push(computeBotDelayMs(bandStart, bandEnd));
  }

  // Shuffle so bot seat order does not determine who acts first
  for (let i = delays.length - 1; i > 0; i -= 1) {
    const j = randomInt(0, i + 1);
    const tmp = delays[i]!;
    delays[i] = delays[j]!;
    delays[j] = tmp;
  }

  return delays;
}
