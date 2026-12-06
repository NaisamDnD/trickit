export interface PlayerStats {
  games_played: number;
  games_won: number;
  total_points: number;
  correct_guesses: number;
  decoy_votes_received: number;
}

export const PLAYER_STATS_COLUMNS =
  'games_played, games_won, total_points, correct_guesses, decoy_votes_received';

export interface Badge {
  id: string;
  name: string;
  description: string;
  stat: keyof PlayerStats;
  threshold: number;
}

export const BADGES: readonly Badge[] = [
  { id: 'first-tale', name: 'First Tale', description: 'Finish your first game', stat: 'games_played', threshold: 1 },
  { id: 'regular', name: 'Regular', description: 'Finish 10 games', stat: 'games_played', threshold: 10 },
  { id: 'veteran', name: 'Veteran', description: 'Finish 50 games', stat: 'games_played', threshold: 50 },
  { id: 'first-crown', name: 'First Crown', description: 'Win a game', stat: 'games_won', threshold: 1 },
  { id: 'champion', name: 'Champion', description: 'Win 10 games', stat: 'games_won', threshold: 10 },
  { id: 'legend', name: 'Legend', description: 'Win 50 games', stat: 'games_won', threshold: 50 },
  { id: 'sharp-eye', name: 'Sharp Eye', description: "Find the storyteller's card 25 times", stat: 'correct_guesses', threshold: 25 },
  { id: 'trickster', name: 'Trickster', description: 'Fool other players 25 times with your cards', stat: 'decoy_votes_received', threshold: 25 },
  { id: 'hoarder', name: 'Point Hoarder', description: 'Score 500 points in total', stat: 'total_points', threshold: 500 },
];

export function earnedBadges(stats: PlayerStats): Badge[] {
  return BADGES.filter((badge) => stats[badge.stat] >= badge.threshold);
}

export function topBadges(stats: PlayerStats): Badge[] {
  const best = new Map<keyof PlayerStats, Badge>();
  for (const badge of earnedBadges(stats)) best.set(badge.stat, badge);
  return [...best.values()];
}
