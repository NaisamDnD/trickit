import { AVATAR_PRESETS } from '@trickit/shared';
import { defaultRng, pickRandom, shuffleArray, type RngFn } from '@trickit/game-engine';
import { normalizeClueForDedup } from './bots/heuristics/text.js';

export { normalizeClueForDedup };

const BOT_NAMES = [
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

export function pickBotName(existingNames: Iterable<string>, rng: RngFn = defaultRng): string {
  const taken = new Set<string>();
  for (const name of existingNames) {
    taken.add(name.trim().toLowerCase());
  }

  const available = BOT_NAMES.filter((candidate) => !taken.has(candidate.toLowerCase()));
  if (available.length > 0) {
    return pickRandom(available, rng);
  }

  for (let suffix = 1; suffix <= 99; suffix += 1) {
    const fallback = `Bot ${suffix}`;
    if (!taken.has(fallback.toLowerCase())) {
      return fallback;
    }
  }
  return `Bot ${Date.now() % 1000}`;
}

export function pickPreferredBotAvatar(
  players: readonly { avatar: string }[],
  rng: RngFn = defaultRng,
): string {
  const taken = new Set(players.map((p) => p.avatar));
  const unused = AVATAR_PRESETS.filter((preset) => !taken.has(preset.id));
  if (unused.length > 0) {
    return pickRandom(unused, rng).id;
  }
  return pickRandom(AVATAR_PRESETS, rng).id;
}

function computeBotDelayMs(minMs: number, maxMs: number, rng: RngFn): number {
  const low = Math.max(0, Math.floor(minMs));
  const high = Math.max(low, Math.floor(maxMs));
  if (low === high) {
    return low;
  }
  return Math.min(high, low + Math.floor(rng() * (high - low + 1)));
}

export function computeStaggeredBotDelaysMs(
  count: number,
  minMs: number,
  maxMs: number,
  maxAllowedMs?: number | null,
  rng: RngFn = defaultRng,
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
    return [computeBotDelayMs(low, high, rng)];
  }

  const span = high - low;
  const delays: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const bandStart = low + Math.floor((span * i) / count);
    const bandEnd = i === count - 1 ? high : low + Math.floor((span * (i + 1)) / count);
    delays.push(computeBotDelayMs(bandStart, bandEnd, rng));
  }

  // Shuffle so bot seat order does not determine who acts first
  return shuffleArray(delays, rng);
}
