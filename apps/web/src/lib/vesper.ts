import { isLobbyPhase, isSeated, type SanitizedGameState } from '@trickit/shared';
import { isMyTurnToAct } from './turn';

export const VESPER_EXPRESSIONS = [
  'idle',
  'happy',
  'thinking',
  'curious',
  'excited',
  'surprised',
  'disappointed',
  'welcoming',
  'celebrating',
  'sleeping',
  'concerned',
] as const;
export type VesperExpression = (typeof VESPER_EXPRESSIONS)[number];

export interface VesperArt {
  src: string;
  alt: string;
}

// Every file is the same 600x800 canvas with Vesper standing on the bottom edge, so swapping never shifts layout.
export const VESPER_ART_SIZE = { width: 600, height: 800 } as const;

const ALT: Record<VesperExpression, string> = {
  idle: 'Vesper the Lantern-Keeper standing calmly with his lantern',
  happy: 'Vesper smiling and raising his glowing lantern',
  thinking: 'Vesper reading a scroll, deep in thought',
  curious: 'Vesper tilting his head with curiosity',
  excited: 'Vesper leaping with excitement',
  surprised: 'Vesper looking surprised',
  disappointed: 'Vesper with drooping ears, a little disappointed',
  welcoming: 'Vesper holding out a paw in welcome',
  celebrating: 'Vesper celebrating with golden sparkles',
  sleeping: 'Vesper curled up asleep beside his lantern',
  concerned: 'Vesper looking concerned',
};

export const VESPER_ART: Record<VesperExpression, VesperArt> = Object.fromEntries(
  VESPER_EXPRESSIONS.map((e) => [e, { src: `/assets/characters/vesper/${e}.webp`, alt: ALT[e] }]),
) as Record<VesperExpression, VesperArt>;

export const VESPER_PRELOAD: readonly VesperExpression[] = ['idle', 'thinking', 'curious', 'happy', 'welcoming'];

/** Missing art falls back to idle; if idle is missing too, nothing is drawn instead of a broken image. */
export function vesperArt(expression: VesperExpression, failed: ReadonlySet<VesperExpression>): VesperArt | null {
  if (!failed.has(expression)) return VESPER_ART[expression];
  return failed.has('idle') ? null : VESPER_ART.idle;
}

const EXPRESSION_MOTION: Partial<Record<VesperExpression, { y?: number[]; rotate?: number[] }>> = {
  excited: { y: [0, -10, 0, -5, 0] },
  celebrating: { y: [0, -12, 0, -6, 0], rotate: [0, -2, 2, 0] },
  surprised: { y: [0, -6, 0] },
  disappointed: { y: [0, 3, 0] },
};

/** Framer Motion props for swapping in an expression; reduced motion keeps only a short crossfade. */
export function vesperEntrance(expression: VesperExpression, reducedMotion: boolean) {
  if (reducedMotion) {
    return { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.15 } };
  }
  return {
    initial: { opacity: 0, scale: 0.96 },
    animate: { opacity: 1, scale: 1, ...EXPRESSION_MOTION[expression] },
    transition: { duration: 0.45, ease: 'easeOut' as const },
  };
}

export type VesperEvent =
  | 'player-joined'
  | 'game-started'
  | 'new-round'
  | 'my-turn'
  | 'waiting'
  | 'voting'
  | 'round-scored'
  | 'round-missed'
  | 'victory'
  | 'game-over'
  | 'player-disconnected'
  | 'back-to-lobby';

interface Reaction {
  expression: VesperExpression;
  lines: readonly string[];
  durationMs: number;
  cooldownMs: number;
}

export const VESPER_REACTIONS: Record<VesperEvent, Reaction> = {
  'player-joined': {
    expression: 'welcoming',
    lines: ['A new traveler joins the table!', 'Welcome, friend. Pull up a chair.', 'Another lantern lights up the clearing.'],
    durationMs: 4500,
    cooldownMs: 8000,
  },
  'game-started': {
    expression: 'excited',
    lines: ['The tale begins!', 'Cards are dealt. Let the stories flow!'],
    durationMs: 4500,
    cooldownMs: 0,
  },
  'new-round': {
    expression: 'curious',
    lines: ['A new chapter… what will the storyteller whisper?', 'Turn the page. A fresh clue is coming.', 'I wonder where this tale will wander.'],
    durationMs: 3500,
    cooldownMs: 0,
  },
  'my-turn': {
    expression: 'happy',
    lines: ['Your turn. Trust your imagination!', 'The table is waiting for your move.', 'Go on, I believe in you.'],
    durationMs: 3000,
    cooldownMs: 0,
  },
  waiting: {
    expression: 'thinking',
    lines: ['Waiting for the others to choose…', 'Hmm, the others are pondering.', 'Patience. Good tales take a moment.'],
    durationMs: 3500,
    cooldownMs: 0,
  },
  voting: {
    expression: 'thinking',
    lines: ["Which card is the storyteller's?", 'Look closely. One of these is the true tale.'],
    durationMs: 3500,
    cooldownMs: 0,
  },
  'round-scored': {
    expression: 'happy',
    lines: ['Points for you! Nicely done.', 'Your lantern burns brighter!', 'A fine move. The trail moves forward.'],
    durationMs: 4500,
    cooldownMs: 0,
  },
  'round-missed': {
    expression: 'disappointed',
    lines: ['No points this time. The next chapter is yours.', 'A tricky round! Keep going.', 'Even the best storytellers stumble.'],
    durationMs: 4500,
    cooldownMs: 0,
  },
  victory: {
    expression: 'celebrating',
    lines: ['Victory! What a tale you told!', 'You won! The whole realm will remember this story.'],
    durationMs: 7000,
    cooldownMs: 0,
  },
  'game-over': {
    expression: 'surprised',
    lines: ['What an ending! Ready for another tale?', 'The final page is turned. Play again?'],
    durationMs: 6000,
    cooldownMs: 0,
  },
  'player-disconnected': {
    expression: 'concerned',
    lines: ['Oh! A traveler lost their way. They may return.', 'Someone slipped away from the table…'],
    durationMs: 4000,
    cooldownMs: 10000,
  },
  'back-to-lobby': {
    expression: 'idle',
    lines: ['Back at the table. Shall we tell another?'],
    durationMs: 3500,
    cooldownMs: 0,
  },
};

export function vesperVoiceSrc(event: VesperEvent, line: number): string {
  return `/audio/vesper/${event}-${line + 1}.mp3`;
}

export const VESPER_DOZE_AFTER_MS = 120_000;

/**
 * The single reaction a real state transition deserves, or null. `prev === null` is the baseline
 * (first state after mount, refresh or reconnect), so nothing stale is ever replayed.
 */
export function detectVesperEvent(
  prev: SanitizedGameState | null,
  next: SanitizedGameState,
): VesperEvent | null {
  if (!prev || prev.roomCode !== next.roomCode) return null;

  if (prev.phase !== next.phase) {
    switch (next.phase) {
      case 'GAME_RESULTS':
        return next.winnerIds.includes(next.myPlayerId) ? 'victory' : 'game-over';
      case 'ROUND_RESULTS': {
        const me = next.players.find((p) => p.id === next.myPlayerId);
        if (!isSeated(me)) return null;
        const mine = next.lastRoundSummary?.scoreBreakdowns.find((b) => b.playerId === next.myPlayerId);
        return mine && mine.totalDelta > 0 ? 'round-scored' : 'round-missed';
      }
      case 'CLUE_SUBMISSION':
        if (isLobbyPhase(prev.phase) || prev.phase === 'GAME_RESULTS') return 'game-started';
        return isMyTurnToAct(next) ? 'my-turn' : 'new-round';
      case 'CARD_SUBMISSION':
        return isMyTurnToAct(next) ? 'my-turn' : 'waiting';
      case 'VOTING':
        return isMyTurnToAct(next) ? 'voting' : 'waiting';
      case 'LOBBY':
      case 'WAITING_FOR_PLAYERS':
        return isLobbyPhase(prev.phase) ? null : 'back-to-lobby';
      default:
        return null;
    }
  }

  const prevConnected = new Set(
    prev.players.filter((p) => p.isConnected && !p.isBot && isSeated(p)).map((p) => p.id),
  );
  if (
    next.players.some(
      (p) => !p.isBot && isSeated(p) && !p.isConnected && prevConnected.has(p.id) && p.id !== next.myPlayerId,
    )
  ) {
    return 'player-disconnected';
  }
  const prevIds = new Set(prev.players.map((p) => p.id));
  if (isLobbyPhase(next.phase) && next.players.some((p) => !prevIds.has(p.id))) {
    return 'player-joined';
  }
  return null;
}

export interface VesperState {
  expression: VesperExpression;
  message: string | null;
  event: VesperEvent | null;
  line: number;
  /** Increments per shown reaction so timers can tell stale expirations apart. */
  key: number;
  lastShownAt: Partial<Record<VesperEvent, number>>;
  lineCursor: Partial<Record<VesperEvent, number>>;
}

export const INITIAL_VESPER_STATE: VesperState = {
  expression: 'idle',
  message: null,
  event: null,
  line: 0,
  key: 0,
  lastShownAt: {},
  lineCursor: {},
};

export type VesperAction =
  | { type: 'event'; event: VesperEvent; now: number }
  | { type: 'expire'; key: number }
  | { type: 'dismiss' }
  | { type: 'doze' };

export function vesperReducer(state: VesperState, action: VesperAction): VesperState {
  switch (action.type) {
    case 'event': {
      const reaction = VESPER_REACTIONS[action.event];
      const last = state.lastShownAt[action.event];
      if (last !== undefined && action.now - last < reaction.cooldownMs) return state;
      const cursor = state.lineCursor[action.event] ?? 0;
      const line = cursor % reaction.lines.length;
      return {
        expression: reaction.expression,
        message: reaction.lines[line]!,
        event: action.event,
        line,
        key: state.key + 1,
        lastShownAt: { ...state.lastShownAt, [action.event]: action.now },
        lineCursor: { ...state.lineCursor, [action.event]: cursor + 1 },
      };
    }
    case 'expire':
      return action.key === state.key && (state.message || state.expression !== 'idle')
        ? { ...state, expression: 'idle', message: null }
        : state;
    case 'dismiss':
      return state.message ? { ...state, expression: 'idle', message: null } : state;
    case 'doze':
      return state.expression === 'idle' && !state.message ? { ...state, expression: 'sleeping' } : state;
  }
}
