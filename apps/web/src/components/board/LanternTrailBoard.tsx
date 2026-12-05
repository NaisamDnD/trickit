'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Crown, Flag, Sparkles } from 'lucide-react';
import type { GamePhase, PlayerPublicState, RoundSummary } from '@lick-it/shared';
import { playSound } from '@/lib/sound';
import { isBotThinking } from '@/lib/bot-thinking';
import { BotThinkingBadge } from '../BotThinkingBadge';
import {
  BOARD_ARTWORK_SRC,
  BOARD_PATH_SPACES,
  BOARD_VIEWBOX_HEIGHT,
  BOARD_VIEWBOX_WIDTH,
  buildTrailSvgPath,
} from './boardPath';
import {
  buildHopScoreSequence,
  computeRankedPlayers,
  getBoardPosition,
  getClusterOffset,
  getFinishMarker,
} from './boardMath';
import { getSeatColor } from './seatColors';
import { BoardToken } from './BoardToken';

export interface LiveRoundTransition {
  /** Unique key per round scoring event, e.g. "ABCD12-r1" */
  key: string;
  /** Exact server scores for each player prior to this round's scoring */
  fromScores: Record<string, number>;
}

export interface LanternTrailBoardProps {
  players: PlayerPublicState[];
  myPlayerId: string;
  storytellerId: string | null;
  winningScore: number;
  phase: GamePhase;
  winnerIds: string[];
  lastRoundSummary: RoundSummary | null;
  /** Only ONE visible board instance should pass true so hop audio never doubles */
  playSounds?: boolean;
  /** Disable hop animation (e.g., duplicate sidebar board while featured board animates) */
  disableAnimation?: boolean;
  /** Live score transition captured by the parent room page across phase mounts */
  liveRoundTransition?: LiveRoundTransition | null;
  size?: 'sidebar' | 'featured';
  highlightedPlayerId?: string | null;
  onHighlightPlayer?: (playerId: string | null) => void;
  onRankChanges?: (changes: Record<string, number>) => void;
}

const BOARD_FIREFLIES = [
  { left: '12%', top: '76%', size: 4, dur: '7.5s', delay: '0s', color: '#FFE592' },
  { left: '88%', top: '62%', size: 4.5, dur: '9.2s', delay: '1.2s', color: '#FFE592' },
  { left: '54%', top: '46%', size: 4, dur: '8.4s', delay: '2.5s', color: '#82EBFA' },
  { left: '22%', top: '26%', size: 4.5, dur: '10.1s', delay: '0.8s', color: '#FFE592' },
  { left: '78%', top: '24%', size: 4, dur: '8.8s', delay: '3.1s', color: '#F5CE78' },
  { left: '46%', top: '12%', size: 3.5, dur: '7.9s', delay: '1.9s', color: '#FFF8E8' },
] as const;

function useEffectiveReducedMotion(): boolean {
  const osReduced = useReducedMotion();
  const [prefReduced, setPrefReduced] = useState(false);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const readAttr = () =>
      setPrefReduced(document.documentElement.dataset.reducedMotion === 'true');
    readAttr();
    const observer = new MutationObserver(readAttr);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduced-motion'],
    });
    return () => observer.disconnect();
  }, []);

  return Boolean(osReduced || prefReduced);
}

function buildScoreMap(players: PlayerPublicState[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const p of players) {
    map[p.id] = p.score;
  }
  return map;
}

export function LanternTrailBoard({
  players,
  myPlayerId,
  storytellerId,
  winningScore,
  phase,
  winnerIds,
  lastRoundSummary,
  playSounds = false,
  disableAnimation = false,
  liveRoundTransition = null,
  size = 'sidebar',
  highlightedPlayerId = null,
  onHighlightPlayer,
  onRankChanges,
}: LanternTrailBoardProps) {
  const reducedMotion = useEffectiveReducedMotion();
  const svgUid = React.useId().replace(/:/g, '');
  const discShadowId = `${svgUid}-disc-shadow`;
  const stoneRegularId = `${svgUid}-stone-regular`;
  const stoneMilestoneId = `${svgUid}-stone-milestone`;
  const stoneStartId = `${svgUid}-stone-start`;
  const stoneFinishId = `${svgUid}-stone-finish`;
  const trailPathD = useMemo(() => buildTrailSvgPath(), []);

  // Displayed scores during step-by-step hop animation.
  // Starts at pre-round scores if a live transition was passed on mount (avoids a 1-frame flash).
  const [displayedScores, setDisplayedScores] = useState<Record<string, number>>(() => {
    const serverScores = buildScoreMap(players);
    if (liveRoundTransition && !disableAnimation) {
      return { ...serverScores, ...liveRoundTransition.fromScores };
    }
    return serverScores;
  });
  const [hopStepIds, setHopStepIds] = useState<Record<string, number>>({});
  const [hoppingPlayerIds, setHoppingPlayerIds] = useState<Set<string>>(() => new Set());
  const [deltaBubbles, setDeltaBubbles] = useState<Record<string, number>>({});
  const [hopDurationSec, setHopDurationSec] = useState(0.185);

  const [activeTokenId, setActiveTokenId] = useState<string | null>(null);
  const [activeSpaceIndex, setActiveSpaceIndex] = useState<number | null>(null);

  // Refs to prevent replay on first mount / reconnect / page reload
  const prevServerScoresRef = useRef<Map<string, number>>(
    new Map(players.map((p) => [p.id, p.score])),
  );
  const lastAnimatedTransitionKeyRef = useRef<string | null>(null);
  const lastAnimatedRoundNumRef = useRef<number | null>(lastRoundSummary?.roundNumber ?? null);
  const hasMountedRef = useRef(false);
  const isAnimatingRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  // Stable signature of player scores so unrelated re-renders (e.g. countdown ticks/chat)
  // never interrupt an in-flight hop animation.
  const scoreSignature = useMemo(
    () => players.map((p) => `${p.id}:${p.score}`).join('|'),
    [players],
  );
  const latestPlayersRef = useRef(players);
  latestPlayersRef.current = players;

  const clearScheduledTimers = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    isAnimatingRef.current = false;
  };

  useEffect(() => {
    return () => {
      clearScheduledTimers();
    };
  }, []);

  // Animate server score updates step-by-step along the trail
  useEffect(() => {
    const currentPlayers = latestPlayersRef.current;
    const serverScores = buildScoreMap(currentPlayers);
    const roundNum = lastRoundSummary?.roundNumber ?? null;

    // Determine whether this update is a live score progression that should animate
    let fromScores: Record<string, number> | null = null;

    if (
      liveRoundTransition &&
      liveRoundTransition.key !== lastAnimatedTransitionKeyRef.current
    ) {
      lastAnimatedTransitionKeyRef.current = liveRoundTransition.key;
      lastAnimatedRoundNumRef.current = roundNum;
      fromScores = liveRoundTransition.fromScores;
    } else if (hasMountedRef.current && !liveRoundTransition) {
      const roundChanged = roundNum !== null && roundNum !== lastAnimatedRoundNumRef.current;
      const anyIncreased = currentPlayers.some(
        (p) => p.score > (prevServerScoresRef.current.get(p.id) ?? p.score),
      );
      if (roundChanged || anyIncreased) {
        fromScores = {};
        for (const p of currentPlayers) {
          fromScores[p.id] = prevServerScoresRef.current.get(p.id) ?? p.score;
        }
        lastAnimatedRoundNumRef.current = roundNum;
      }
    }

    hasMountedRef.current = true;
    prevServerScoresRef.current = new Map(currentPlayers.map((p) => [p.id, p.score]));

    if (!fromScores) {
      if (!isAnimatingRef.current) {
        setDisplayedScores(serverScores);
      }
      return;
    }

    // Build per-player hop sequences strictly from server scores
    const movers = currentPlayers
      .map((p) => {
        const start = fromScores![p.id] ?? p.score;
        const end = p.score;
        const delta = end - start;
        const steps = buildHopScoreSequence(start, end);
        return { player: p, start, end, delta, steps };
      })
      .filter((m) => m.delta > 0 && m.steps.length > 0)
      .sort((a, b) => a.player.seatIndex - b.player.seatIndex);

    // Compute rank changes (previous ranks vs new server ranks)
    const prevRanked = computeRankedPlayers(
      currentPlayers.map((p) => ({ ...p, score: fromScores![p.id] ?? p.score })),
    );
    const nextRanked = computeRankedPlayers(currentPlayers);
    const prevRankMap = new Map(prevRanked.map((r) => [r.player.id, r.rank]));
    const computedRankChanges: Record<string, number> = {};
    for (const r of nextRanked) {
      const oldRank = prevRankMap.get(r.player.id);
      if (oldRank !== undefined && oldRank > r.rank) {
        computedRankChanges[r.player.id] = oldRank - r.rank;
      }
    }

    if (movers.length === 0) {
      setDisplayedScores(serverScores);
      return;
    }

    clearScheduledTimers();

    // If animation is suppressed on a secondary board instance, sync silently without sound
    if (disableAnimation) {
      setDisplayedScores(serverScores);
      setHoppingPlayerIds(new Set());
      onRankChanges?.(computedRankChanges);
      return;
    }

    // Populate floating +N bubbles for all scoring players
    const bubbles: Record<string, number> = {};
    for (const m of movers) {
      bubbles[m.player.id] = m.delta;
    }

    // Respect prefers-reduced-motion: jump directly, keep +N text, no hopping
    if (reducedMotion) {
      setDisplayedScores(serverScores);
      setHoppingPlayerIds(new Set());
      setDeltaBubbles(bubbles);
      onRankChanges?.(computedRankChanges);
      const clearId = window.setTimeout(() => setDeltaBubbles({}), 2800);
      timersRef.current.push(clearId);
      return;
    }

    // Start pawns at their pre-round server scores and pop +N bubbles
    isAnimatingRef.current = true;
    setDisplayedScores({ ...serverScores, ...fromScores });
    setDeltaBubbles(bubbles);
    setHoppingPlayerIds(new Set());

    // Adaptive timing: ~150-220ms per hop, total under ~4s even for +7 or 12 players
    const initialPauseMs = 260;
    const maxSteps = Math.max(...movers.map((m) => m.steps.length));
    const staggerMs =
      movers.length <= 1 ? 0 : Math.min(175, Math.floor(820 / movers.length));
    let hopMs = 185;
    const estimatedTotal = initialPauseMs + (movers.length - 1) * staggerMs + maxSteps * hopMs;
    if (estimatedTotal > 3550) {
      hopMs = Math.max(
        115,
        Math.floor((3550 - initialPauseMs - (movers.length - 1) * staggerMs) / Math.max(1, maxSteps)),
      );
    }
    setHopDurationSec(hopMs / 1000);

    let maxLandingMs = initialPauseMs;

    movers.forEach((mover, moverIdx) => {
      const startAt = initialPauseMs + moverIdx * staggerMs;

      mover.steps.forEach((stepScore, stepIdx) => {
        const at = startAt + stepIdx * hopMs;
        const timerId = window.setTimeout(() => {
          setDisplayedScores((prev) => ({
            ...prev,
            [mover.player.id]: stepScore,
          }));
          setHopStepIds((prev) => ({
            ...prev,
            [mover.player.id]: (prev[mover.player.id] ?? 0) + 1,
          }));
          setHoppingPlayerIds((prev) => {
            const next = new Set(prev);
            next.add(mover.player.id);
            return next;
          });
          if (playSounds) {
            playSound('tokenHop');
          }
        }, at);
        timersRef.current.push(timerId);
      });

      const landAt = startAt + mover.steps.length * hopMs + 80;
      if (landAt > maxLandingMs) maxLandingMs = landAt;

      const landTimer = window.setTimeout(() => {
        setDisplayedScores((prev) => ({
          ...prev,
          [mover.player.id]: mover.end,
        }));
        setHoppingPlayerIds((prev) => {
          const next = new Set(prev);
          next.delete(mover.player.id);
          return next;
        });
      }, landAt);
      timersRef.current.push(landTimer);
    });

    const settleTimer = window.setTimeout(() => {
      isAnimatingRef.current = false;
      setDisplayedScores(buildScoreMap(latestPlayersRef.current));
      setHoppingPlayerIds(new Set());
      onRankChanges?.(computedRankChanges);
    }, maxLandingMs + 40);
    timersRef.current.push(settleTimer);

    const hideBubblesTimer = window.setTimeout(() => {
      setDeltaBubbles({});
    }, maxLandingMs + 2400);
    timersRef.current.push(hideBubblesTimer);
  }, [
    scoreSignature,
    lastRoundSummary?.roundNumber,
    liveRoundTransition?.key,
    disableAnimation,
    reducedMotion,
    playSounds,
    onRankChanges,
  ]);

  const finishMarker = useMemo(() => getFinishMarker(winningScore), [winningScore]);

  // Compute each player's visual board position from displayedScores
  const playerBoardPositions = useMemo(() => {
    return players.map((player) => {
      const shownScore = displayedScores[player.id] ?? player.score;
      const pos = getBoardPosition(shownScore, winningScore);
      return {
        player,
        shownScore,
        ...pos,
      };
    });
  }, [players, displayedScores, winningScore]);

  const maxActiveLap = useMemo(
    () => playerBoardPositions.reduce((max, p) => Math.max(max, p.lap), 0),
    [playerBoardPositions],
  );

  // Group players by board space index for clean fanning and "×N" crowded hints
  const spaceOccupants = useMemo(() => {
    const map = new Map<number, typeof playerBoardPositions>();
    for (const item of playerBoardPositions) {
      const list = map.get(item.space) ?? [];
      list.push(item);
      map.set(item.space, list);
    }
    // Sort within each space so current player is placed last (highest z-order)
    for (const [, list] of map) {
      list.sort((a, b) => {
        if (a.player.id === myPlayerId) return 1;
        if (b.player.id === myPlayerId) return -1;
        return a.player.seatIndex - b.player.seatIndex;
      });
    }
    return map;
  }, [playerBoardPositions, myPlayerId]);

  const isGameResults = phase === 'GAME_RESULTS';
  const winnerPlayers = useMemo(
    () => players.filter((p) => winnerIds.includes(p.id)),
    [players, winnerIds],
  );

  // Accessible standings summary for role="img"
  const accessibleSummary = useMemo(() => {
    const ranked = computeRankedPlayers(players);
    const standingsText = ranked
      .map(({ player, rank }) => `Rank ${rank}: ${player.name} with ${player.score} points`)
      .join('; ');
    return `Lantern Trail fantasy game board with 31 spaces from 0 to 30, goal ${winningScore} points. Current standings: ${standingsText}.`;
  }, [players, winningScore]);

  const finishOnActiveLap = maxActiveLap >= finishMarker.targetLap;

  return (
    <div
      data-testid="lantern-trail-board"
      className="relative w-full aspect-[3/4] rounded-xl overflow-hidden border-2 border-[#B69A62]/85 bg-[#121D29] shadow-[0_14px_34px_-8px_rgba(5,10,18,0.75),inset_0_0_0_1px_rgba(248,240,223,0.18)] select-none"
      onClick={() => {
        setActiveTokenId(null);
        setActiveSpaceIndex(null);
      }}
    >
      {/* Painted Landscape Backdrop + Accessible Standings Summary */}
      <div
        role="img"
        aria-label={accessibleSummary}
        className="absolute inset-0 pointer-events-none"
      >
        <img
          src={BOARD_ARTWORK_SRC}
          alt=""
          className="h-full w-full object-cover block"
          draggable={false}
        />
        {/* Subtle storybook vignette so edge medallions and header ribbons stay crisp */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 48%, transparent 58%, rgba(8, 15, 22, 0.32) 100%)',
          }}
        />
      </div>

      {/* Subtle ambient board fireflies (disabled under reduced motion) */}
      {!reducedMotion && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          {BOARD_FIREFLIES.map((ff, i) => (
            <span
              key={i}
              className="animate-firefly absolute rounded-full"
              style={
                {
                  left: ff.left,
                  top: ff.top,
                  width: `${ff.size}px`,
                  height: `${ff.size}px`,
                  backgroundColor: ff.color,
                  boxShadow: `0 0 ${ff.size * 2.6}px ${ff.size * 0.8}px ${ff.color}99`,
                  '--ff-dur': ff.dur,
                  '--ff-delay': ff.delay,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}

      {/* Celebratory Winner Banner in the Starry Sky during GAME_RESULTS */}
      {isGameResults && winnerPlayers.length > 0 && (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: -10, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none absolute inset-x-2.5 top-2 z-40 flex justify-center"
        >
          <div className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#FFE39C]/90 bg-gradient-to-r from-[#202A46]/95 via-[#2B375C]/95 to-[#202A46]/95 px-3 py-1 text-center shadow-[0_8px_24px_rgba(6,10,20,0.85)] backdrop-blur-xs">
            <Crown className="h-3.5 w-3.5 shrink-0 text-[#FFE592]" />
            <span className="truncate font-fantasy text-[10px] sm:text-xs font-bold tracking-wider text-[#FFF8E8]">
              {winnerPlayers.length === 1
                ? `${winnerPlayers[0]!.name} wins`
                : `Champions: ${winnerPlayers.map((w) => w.name).join(' & ')}`}
            </span>
            <Sparkles className="h-3 w-3 shrink-0 text-[#FFE592]" />
          </div>
        </motion.div>
      )}

      {/* SVG Trail Thread & Carved Stone Medallions (0–30) */}
      <svg
        viewBox={`0 0 ${BOARD_VIEWBOX_WIDTH} ${BOARD_VIEWBOX_HEIGHT}`}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden="true"
      >
        <defs>
          <filter
            id={discShadowId}
            filterUnits="userSpaceOnUse"
            x="0"
            y="0"
            width={BOARD_VIEWBOX_WIDTH}
            height={BOARD_VIEWBOX_HEIGHT}
          >
            <feDropShadow dx="0" dy="3" stdDeviation="2.8" floodColor="#0A1216" floodOpacity="0.62" />
          </filter>
          <radialGradient id={stoneRegularId} cx="38%" cy="32%" r="68%">
            <stop offset="0%" stopColor="#FDF6E6" />
            <stop offset="68%" stopColor="#EEDEC0" />
            <stop offset="100%" stopColor="#CFAF7E" />
          </radialGradient>
          <radialGradient id={stoneMilestoneId} cx="36%" cy="30%" r="70%">
            <stop offset="0%" stopColor="#FFF8E2" />
            <stop offset="55%" stopColor="#F2D79B" />
            <stop offset="100%" stopColor="#C49B4E" />
          </radialGradient>
          <radialGradient id={stoneStartId} cx="38%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#31416B" />
            <stop offset="70%" stopColor="#1E2844" />
            <stop offset="100%" stopColor="#11182B" />
          </radialGradient>
          <radialGradient id={stoneFinishId} cx="38%" cy="30%" r="72%">
            <stop offset="0%" stopColor="#A6485A" />
            <stop offset="68%" stopColor="#713D46" />
            <stop offset="100%" stopColor="#4A1F28" />
          </radialGradient>
        </defs>

        {/* Soft illuminated trail guide connecting 0 -> 30 */}
        <path
          d={trailPathD}
          fill="none"
          stroke="rgba(255, 232, 166, 0.42)"
          strokeWidth="6"
          strokeDasharray="10 10"
          strokeLinecap="round"
        />

        {/* Carved stone/wooden space discs for 0..30 (single shadow filter on parent group) */}
        <g filter={`url(#${discShadowId})`}>
          {BOARD_PATH_SPACES.map((space) => {
            const cx = (space.x / 100) * BOARD_VIEWBOX_WIDTH;
            const cy = (space.y / 100) * BOARD_VIEWBOX_HEIGHT;
            const isStart = space.index === 0;
            const isFinish = space.index === finishMarker.space;
            const isFinishGlow = isFinish && finishOnActiveLap;
            const r = isStart ? 24 : isFinish ? 24 : space.isMilestone ? 22.5 : 19;

            const fillUrl = isStart
              ? `url(#${stoneStartId})`
              : isFinishGlow
                ? `url(#${stoneFinishId})`
                : space.isMilestone
                  ? `url(#${stoneMilestoneId})`
                  : `url(#${stoneRegularId})`;

            const strokeColor = isStart
              ? '#F5CE78'
              : isFinishGlow
                ? '#FFE592'
                : space.isMilestone
                  ? '#7A5922'
                  : '#5E462C';

            const textColor = isStart || isFinishGlow ? '#FFF6DD' : '#24170E';
            const fontSize = isStart || isFinish ? 20 : space.isMilestone ? 19.5 : 17;

            return (
              <g key={space.index}>
              {/* Outer glow ring on Finish space */}
              {isFinish && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 6}
                  fill="none"
                  stroke={finishOnActiveLap ? '#FFE592' : 'rgba(235, 209, 145, 0.55)'}
                  strokeWidth={finishOnActiveLap ? 3 : 2}
                  strokeDasharray={finishOnActiveLap ? undefined : '5 4'}
                />
              )}

              {/* Carved disc body */}
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={fillUrl}
                stroke={strokeColor}
                strokeWidth={isStart || isFinish || space.isMilestone ? 3.2 : 2.3}
              />

              {/* Inner engraved rim for Start, Milestones, and Finish */}
              {(isStart || isFinish || space.isMilestone) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r - 4.2}
                  fill="none"
                  stroke={isStart || isFinishGlow ? 'rgba(255, 232, 166, 0.55)' : 'rgba(122, 89, 34, 0.42)'}
                  strokeWidth="1.2"
                />
              )}

              {/* Crisp Cinzel numeral */}
              <text
                x={cx}
                y={cy + fontSize * 0.35}
                fill={textColor}
                fontSize={fontSize}
                fontFamily="Cinzel, Georgia, serif"
                fontWeight="800"
                textAnchor="middle"
              >
                {space.index}
              </text>

              {/* Tiny START label beneath Space 0 */}
              {isStart && (
                <g transform={`translate(${cx}, ${cy + r + 13})`}>
                  <rect
                    x="-28"
                    y="-9"
                    width="56"
                    height="17"
                    rx="8.5"
                    fill="#18233E"
                    stroke="#EBD191"
                    strokeWidth="1.5"
                  />
                  <text
                    x="0"
                    y="3.5"
                    fill="#FFE592"
                    fontSize="10.5"
                    fontFamily="Cinzel, Georgia, serif"
                    fontWeight="700"
                    letterSpacing="1.1"
                    textAnchor="middle"
                  >
                    START
                  </text>
                </g>
              )}
            </g>
          );
        })}
        </g>
      </svg>

      {/* Interactive Space Layer: 31 semantic space nodes, Finish Flag Banner, and ×N crowded badges */}
      <div className="pointer-events-none absolute inset-0">
        {BOARD_PATH_SPACES.map((space) => {
          const occupants = spaceOccupants.get(space.index) ?? [];
          const isFinish = space.index === finishMarker.space;
          const isSpaceTooltipOpen = activeSpaceIndex === space.index && occupants.length > 0;

          const tooltipHoriz =
            space.x < 26
              ? 'left-0 translate-x-0'
              : space.x > 74
                ? 'right-0 translate-x-0'
                : 'left-1/2 -translate-x-1/2';
          const tooltipVert = space.y < 26 ? 'top-full mt-2' : 'bottom-full mb-2';

          return (
            <div
              key={space.index}
              data-board-space={space.index}
              className="absolute -translate-x-1/2 -translate-y-1/2"
              style={{
                left: `${space.x}%`,
                top: `${space.y}%`,
                zIndex: isSpaceTooltipOpen ? 55 : isFinish ? 14 : 8,
              }}
            >
              {/* Finish Pennant Flag Banner when this space is the room's Goal */}
              {isFinish && (
                <div
                  aria-label={`Finish space ${finishMarker.winningScore}`}
                  className={`pointer-events-none absolute left-1/2 -translate-x-1/2 flex items-center gap-1 whitespace-nowrap rounded-full border font-fantasy font-bold tracking-wider shadow-[0_4px_12px_rgba(5,10,18,0.75)] ${
                    size === 'featured'
                      ? '-top-6 px-2 py-0.5 text-[9px]'
                      : '-top-5 px-1.5 py-[1px] text-[7.5px]'
                  } ${
                    finishOnActiveLap
                      ? 'border-[#FFE592] bg-gradient-to-r from-[#8A3B49] via-[#713D46] to-[#50242D] text-[#FFF8E8]'
                      : 'border-[#D4BA82]/75 bg-[#16213A]/92 text-[#EBD191]'
                  }`}
                >
                  <Flag className={size === 'featured' ? 'h-2.5 w-2.5 shrink-0 text-[#FFE592]' : 'h-2 w-2 shrink-0 text-[#FFE592]'} />
                  <span>
                    {finishMarker.targetLap === 0
                      ? `GOAL ${finishMarker.winningScore}`
                      : `LAP ${finishMarker.targetLap + 1} · ${finishMarker.winningScore}`}
                  </span>
                </div>
              )}

              {/* Interactive space hover/tap target (when occupied) */}
              {occupants.length > 0 && (
                <button
                  type="button"
                  onMouseEnter={() => {
                    setActiveSpaceIndex(space.index);
                    setActiveTokenId(null);
                  }}
                  onMouseLeave={() => setActiveSpaceIndex(null)}
                  onFocus={() => {
                    setActiveSpaceIndex(space.index);
                    setActiveTokenId(null);
                  }}
                  onBlur={() => setActiveSpaceIndex(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveTokenId(null);
                    setActiveSpaceIndex((curr) => (curr === space.index ? null : space.index));
                  }}
                  aria-label={`Space ${space.index}${space.landmark ? ` (${space.landmark})` : ''}: ${occupants.map((o) => `${o.player.name} (${o.player.score})`).join(', ')}`}
                  className="pointer-events-auto relative block h-5 w-5 sm:h-6 sm:w-6 rounded-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFE39C]"
                />
              )}

              {/* Multi-player Space Tooltip */}
              {isSpaceTooltipOpen && (
                <div
                  role="tooltip"
                  className={`pointer-events-none absolute ${tooltipVert} ${tooltipHoriz} z-60 min-w-[144px] max-w-[200px] rounded-xl border border-[#D4BA82]/85 bg-[#141D32]/96 p-2 text-left text-[#FFF8E8] shadow-[0_14px_30px_rgba(4,8,16,0.9)]`}
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#D4BA82]/30 pb-1 mb-1">
                    <span className="font-fantasy text-[10px] font-bold uppercase tracking-wider text-[#FFE592]">
                      Space {space.index}
                    </span>
                    {space.landmark && (
                      <span className="truncate text-[9px] text-[#D8C5A5]">{space.landmark}</span>
                    )}
                  </div>
                  <ul className="space-y-1">
                    {occupants.map((occ) => {
                      const col = getSeatColor(occ.player.seatIndex);
                      return (
                        <li
                          key={occ.player.id}
                          className="flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full border border-white/60"
                              style={{ backgroundColor: col.base }}
                            />
                            <span className="truncate font-display font-semibold">
                              {occ.player.name}
                            </span>
                            {isBotThinking(occ.player, phase, storytellerId) && (
                              <BotThinkingBadge
                                tone="dark"
                                variant="dots"
                                reducedMotion={reducedMotion}
                              />
                            )}
                          </span>
                          <span className="font-code text-[10px] font-bold text-[#FFE592] shrink-0">
                            {occ.player.score}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Animated Illustrated Player Tokens Layer */}
      <div className="pointer-events-none absolute inset-0">
        {playerBoardPositions.map((item) => {
          const spaceCoord = BOARD_PATH_SPACES[item.space] ?? BOARD_PATH_SPACES[0]!;
          const cluster = spaceOccupants.get(item.space) ?? [item];
          const indexInCluster = cluster.findIndex((c) => c.player.id === item.player.id);
          const { dx, dy } = getClusterOffset(
            indexInCluster >= 0 ? indexInCluster : 0,
            cluster.length,
          );

          // Clamp gently inside visible canvas bounds so edge clusters never clip
          const xPct = Math.min(93, Math.max(7, spaceCoord.x + dx));
          const yPct = Math.min(95, Math.max(9, spaceCoord.y + dy));

          const isMe = item.player.id === myPlayerId;
          const isSt = item.player.id === storytellerId;
          const isWinner = isGameResults && winnerIds.includes(item.player.id);
          const isThinking = isBotThinking(item.player, phase, storytellerId);
          const isHighlighted = highlightedPlayerId === item.player.id;

          // Z-index priority: hovered/legend-highlighted > winner > current player > lower y (painter's depth)
          const baseZ = 20 + Math.round(yPct / 10);
          const zIndex = isHighlighted
            ? 56
            : isWinner
              ? 46
              : isMe
                ? 42
                : baseZ + Math.max(0, indexInCluster);

          const crowdScale =
            cluster.length >= 9 ? 0.78 : cluster.length >= 5 ? 0.86 : 1;

          return (
            <BoardToken
              key={item.player.id}
              player={item.player}
              xPct={xPct}
              yPct={yPct}
              isMe={isMe}
              isStoryteller={isSt}
              isWinner={isWinner}
              isThinking={isThinking}
              lapBadge={item.lapBadge}
              deltaBubble={deltaBubbles[item.player.id] ?? null}
              hopStepId={hopStepIds[item.player.id] ?? 0}
              hopDurationSec={hopDurationSec}
              isHopping={hoppingPlayerIds.has(item.player.id)}
              reducedMotion={reducedMotion}
              crowdScale={crowdScale}
              size={size}
              zIndex={zIndex}
              isActiveTooltip={activeTokenId === item.player.id}
              onActivate={() => {
                setActiveTokenId(item.player.id);
                setActiveSpaceIndex(null);
                onHighlightPlayer?.(item.player.id);
              }}
              onDeactivate={() => {
                setActiveTokenId((curr) => (curr === item.player.id ? null : curr));
                onHighlightPlayer?.(null);
              }}
            />
          );
        })}
      </div>

      {/* High-visibility "×N" crowded space hint pills (sit cleanly above resting pawn bases) */}
      <div className="pointer-events-none absolute inset-0" style={{ zIndex: 48 }}>
        {BOARD_PATH_SPACES.map((space) => {
          const occupants = spaceOccupants.get(space.index) ?? [];
          if (occupants.length < 3) return null;
          const pillX = Math.min(93, space.x + 5.2);
          const pillY = Math.min(96.5, space.y + 2.4);
          return (
            <button
              key={`crowd-${space.index}`}
              type="button"
              onMouseEnter={() => {
                setActiveSpaceIndex(space.index);
                setActiveTokenId(null);
              }}
              onMouseLeave={() => setActiveSpaceIndex(null)}
              onFocus={() => {
                setActiveSpaceIndex(space.index);
                setActiveTokenId(null);
              }}
              onBlur={() => setActiveSpaceIndex(null)}
              onClick={(e) => {
                e.stopPropagation();
                setActiveTokenId(null);
                setActiveSpaceIndex((curr) => (curr === space.index ? null : space.index));
              }}
              aria-label={`${occupants.length} players on space ${space.index}: ${occupants.map((o) => o.player.name).join(', ')}`}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#FFE592]/95 bg-[#162038]/96 px-1.5 py-[1px] font-code text-[9px] font-extrabold leading-tight text-[#FFE592] shadow-[0_3px_10px_rgba(4,8,16,0.9)] cursor-pointer hover:scale-110 transition-transform"
              style={{ left: `${pillX}%`, top: `${pillY}%` }}
            >
              ×{occupants.length}
            </button>
          );
        })}
      </div>
    </div>
  );
}
