import { describe, expect, it } from 'vitest';
import { earnedBadges, topBadges } from './badges';

describe('earnedBadges', () => {
  it('awards each badge once its stat reaches the threshold', () => {
    const none = { games_played: 0, games_won: 0, total_points: 0, correct_guesses: 0, decoy_votes_received: 0 };
    expect(earnedBadges(none)).toEqual([]);
    const ids = earnedBadges({ ...none, games_played: 10, games_won: 1, correct_guesses: 25 }).map((b) => b.id);
    expect(ids).toEqual(['first-tale', 'regular', 'first-crown', 'sharp-eye']);
  });

  it('keeps only the highest earned badge per stat', () => {
    const stats = { games_played: 60, games_won: 12, total_points: 0, correct_guesses: 0, decoy_votes_received: 0 };
    expect(topBadges(stats).map((b) => b.id)).toEqual(['veteran', 'champion']);
  });
});
