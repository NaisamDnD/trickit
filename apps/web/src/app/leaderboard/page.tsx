'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { AvatarBadge } from '@/components/AvatarBadge';
import { BadgeList } from '@/components/BadgeList';
import { RealmBackdrop } from '@/components/FantasyAtmosphere';
import { ChapterDivider, MidnightPanel, PageTurnShell, ParchmentSheet } from '@/components/StorybookOrnaments';
import { PLAYER_STATS_COLUMNS, type PlayerStats } from '@/lib/badges';
import { useGame } from '@/lib/game-store';
import { getSupabaseClient } from '@/lib/supabase';

const BOARDS: { key: keyof PlayerStats; label: string }[] = [
  { key: 'games_won', label: 'Wins' },
  { key: 'total_points', label: 'Points' },
  { key: 'correct_guesses', label: 'Sharp Eye' },
  { key: 'decoy_votes_received', label: 'Trickster' },
];

const LEADERBOARD_SIZE = 50;

interface LeaderboardRow extends PlayerStats {
  player_id: string;
  profiles: { username: string; avatar_url: string | null } | null;
}

export default function LeaderboardPage() {
  const { identity } = useGame();
  const [board, setBoard] = useState<keyof PlayerStats>('games_won');
  const [rows, setRows] = useState<LeaderboardRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setError('Leaderboards are not available right now.');
      return;
    }
    let cancelled = false;
    setRows(null);
    setError(null);
    void supabase
      .from('player_statistics')
      .select(`player_id, ${PLAYER_STATS_COLUMNS}, profiles(username, avatar_url)`)
      .gt('games_played', 0)
      .order(board, { ascending: false })
      .order('games_played', { ascending: true })
      .limit(LEADERBOARD_SIZE)
      .then(({ data, error: queryError }) => {
        if (cancelled) return;
        if (queryError) setError('Could not load the leaderboard. Try again in a moment.');
        else setRows((data ?? []) as unknown as LeaderboardRow[]);
      });
    return () => {
      cancelled = true;
    };
  }, [board]);

  return (
    <PageTurnShell chapterKey="leaderboard" className="relative min-h-viewport-main overflow-x-hidden">
      <RealmBackdrop environment="library" fixed />

      <div className="relative z-10 mx-auto max-w-3xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <MidnightPanel ornate className="p-6 sm:p-8">
          <ChapterDivider label="The Hall of Tellers" tone="dark" className="max-w-md mx-auto sm:mx-0" />
          <div className="mt-4 flex items-center gap-3">
            <Trophy className="h-7 w-7 text-[#EBD191] shrink-0" aria-hidden="true" />
            <h1 className="font-fantasy text-3xl sm:text-4xl font-bold text-[#FFF8E8] text-shadow-realm">
              Leaderboard
            </h1>
          </div>
          <p className="mt-2 font-display text-base sm:text-lg text-[#E6D6BC]">
            The top {LEADERBOARD_SIZE} signed-in players. Finish games while signed in to climb the ranks and earn
            badges.
          </p>
          <div role="tablist" aria-label="Leaderboard" className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2">
            {BOARDS.map((b) => (
              <button
                key={b.key}
                type="button"
                role="tab"
                aria-selected={board === b.key}
                onClick={() => setBoard(b.key)}
                className={`min-h-[40px] rounded-full border px-3 text-sm font-semibold cursor-pointer ${
                  board === b.key
                    ? 'border-[#D4BA82] bg-[#EBD191] text-[#172B27]'
                    : 'border-[#D4BA82]/40 text-[#E6D6BC] hover:border-[#D4BA82]'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </MidnightPanel>

        <ParchmentSheet ornate className="p-4 sm:p-6">
          {error ? (
            <p role="alert" className="font-semibold text-[#713D46]">
              {error}
            </p>
          ) : rows === null ? (
            <p className="text-[#5F4D3E]">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="text-[#5F4D3E]">
              No finished games yet.{' '}
              <Link href="/" className="font-semibold text-[#713D46] underline">
                Start one
              </Link>
              .
            </p>
          ) : (
            <ol className="divide-y divide-[#D8C5A5]/60">
              {rows.map((row, i) => {
                const isMe = row.player_id === identity.supabaseUserId;
                return (
                  <li
                    key={row.player_id}
                    className={`flex items-center gap-3 py-3 px-2 rounded-xl ${isMe ? 'bg-[#EBD191]/40' : ''}`}
                  >
                    <span className="w-8 shrink-0 text-center font-code font-bold text-[#713D46]">{i + 1}</span>
                    <AvatarBadge avatarId={row.profiles?.avatar_url ?? ''} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-[#172B27]">
                        {row.profiles?.username ?? 'Traveler'}
                        {isMe && <span className="ml-1.5 text-xs font-normal text-[#5F4D3E]">(you)</span>}
                      </p>
                      <div className="mt-1">
                        <BadgeList stats={row} />
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-code text-lg font-bold text-[#172B27]">{row[board]}</p>
                      <p className="text-[11px] text-[#5F4D3E]">{row.games_played} games</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </ParchmentSheet>
      </div>
    </PageTurnShell>
  );
}
