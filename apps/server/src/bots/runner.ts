import type { GamePhase } from '@trickit/shared';
import {
  castVote,
  defaultRng,
  getActivePlayers,
  getRequiredSubmissions,
  submitCards,
  submitClue,
  type GameState,
  type RngFn,
} from '@trickit/game-engine';
import { computeStaggeredBotDelaysMs } from '../bots.js';
import type { BotBrain } from './brain.js';
import type { BotConfig, BotDecisionType } from './defaults.js';
import type { BotClueChoice } from './heuristics/index.js';

type BotActionPhase = 'CLUE_SUBMISSION' | 'CARD_SUBMISSION' | 'VOTING';

const PHASE_TO_DECISION: Readonly<Record<BotActionPhase, BotDecisionType>> = {
  CLUE_SUBMISSION: 'clue',
  CARD_SUBMISSION: 'decoy',
  VOTING: 'vote',
};

function isBotActionPhase(phase: GamePhase): phase is BotActionPhase {
  return phase === 'CLUE_SUBMISSION' || phase === 'CARD_SUBMISSION' || phase === 'VOTING';
}

interface PendingBotTask {
  abortController: AbortController;
  delayTimer?: ReturnType<typeof setTimeout>;
  state: 'pending' | 'settled' | 'cancelled';
}

interface RoomBotSchedule {
  phaseKey: string | null;
  tasks: Map<string, PendingBotTask>;
}

type BotDecisionPayload =
  | { phase: 'CLUE_SUBMISSION'; choice: BotClueChoice }
  | { phase: 'CARD_SUBMISSION'; cardIds: string[] }
  | { phase: 'VOTING'; cardId: string };

export interface BotRunnerRoomAdapter {
  getState(roomId: string): GameState | undefined;
  hasConnectedHuman(roomId: string): boolean;
  applyState(roomId: string, nextState: GameState, expectedPhase: BotActionPhase): void;
}

export interface BotRunnerOptions {
  brain: BotBrain;
  config: Pick<BotConfig, 'delays' | 'deadlineBufferMs'>;
  rooms: BotRunnerRoomAdapter;
  rng?: RngFn;
  onError?: (err: unknown, message: string) => void;
}

/** Derives all clues used in the current match from completed round history plus any active clue. */
export function collectUsedCluesSet(state: GameState): Set<string> {
  const used = new Set<string>();
  for (const round of state.roundHistory) {
    if (round.clue) {
      used.add(round.clue);
    }
  }
  if (state.clue) {
    used.add(state.clue);
  }
  return used;
}

export function collectUsedClues(state: GameState): string[] {
  return [...collectUsedCluesSet(state)];
}

function getPendingBotIds(state: GameState, phase: BotActionPhase): string[] {
  const activePlayers = getActivePlayers(state);
  if (phase === 'CLUE_SUBMISSION') {
    const storyteller = activePlayers.find((p) => p.id === state.storytellerId && p.isBot);
    return storyteller && storyteller.hand.length > 0 && state.clue === null ? [storyteller.id] : [];
  }
  if (phase === 'CARD_SUBMISSION') {
    return activePlayers
      .filter((p) => p.isBot && p.id !== state.storytellerId && !state.submissions[p.id])
      .map((p) => p.id);
  }
  return activePlayers
    .filter((p) => p.isBot && p.id !== state.storytellerId && !state.votes[p.id])
    .map((p) => p.id);
}

export class BotRunner {
  private readonly brain: BotBrain;
  private readonly config: Pick<BotConfig, 'delays' | 'deadlineBufferMs'>;
  private readonly rooms: BotRunnerRoomAdapter;
  private readonly rng: RngFn;
  private readonly onError: (err: unknown, message: string) => void;
  private readonly schedulesByRoom = new Map<string, RoomBotSchedule>();

  constructor(options: BotRunnerOptions) {
    this.brain = options.brain;
    this.config = options.config;
    this.rooms = options.rooms;
    this.rng = options.rng ?? defaultRng;
    this.onError =
      options.onError ??
      ((err, message) => {
        console.error(message, err);
      });
  }

  public syncRoom(roomId: string): void {
    const state = this.rooms.getState(roomId);
    if (!state || !isBotActionPhase(state.phase) || !this.rooms.hasConnectedHuman(roomId)) {
      this.clearRoom(roomId);
      return;
    }

    const phase = state.phase;
    const phaseKey = `${state.roundNumber}:${phase}`;
    let schedule = this.schedulesByRoom.get(roomId);
    if (!schedule) {
      schedule = { phaseKey: null, tasks: new Map() };
      this.schedulesByRoom.set(roomId, schedule);
    }

    if (schedule.phaseKey !== phaseKey) {
      this.clearScheduleTasks(schedule);
      schedule.phaseKey = phaseKey;
    }

    const pendingBotIds = getPendingBotIds(state, phase);
    const pendingSet = new Set(pendingBotIds);
    for (const scheduledBotId of [...schedule.tasks.keys()]) {
      if (!pendingSet.has(scheduledBotId)) {
        this.clearBot(roomId, scheduledBotId);
      }
    }

    const unscheduledBotIds = pendingBotIds.filter((botId) => !schedule.tasks.has(botId));
    if (unscheduledBotIds.length === 0) {
      return;
    }

    const now = Date.now();
    const deadlineAt =
      state.phaseDeadlineAt !== null
        ? Math.max(now, state.phaseDeadlineAt - this.config.deadlineBufferMs)
        : null;
    const deadlineCutoffMs = deadlineAt !== null ? Math.max(0, deadlineAt - now) : null;

    const decisionKind = PHASE_TO_DECISION[phase];
    const delayRange = this.config.delays[decisionKind];
    const delays = computeStaggeredBotDelaysMs(
      unscheduledBotIds.length,
      delayRange.min,
      delayRange.max,
      deadlineCutoffMs,
      this.rng,
    );

    for (let i = 0; i < unscheduledBotIds.length; i += 1) {
      this.startTask(roomId, state, schedule, unscheduledBotIds[i]!, phase, delays[i]!, deadlineAt);
    }
  }

  public clearBot(roomId: string, botId: string): void {
    const schedule = this.schedulesByRoom.get(roomId);
    if (!schedule) {
      return;
    }
    const task = schedule.tasks.get(botId);
    if (task) {
      this.cancelTask(task);
      schedule.tasks.delete(botId);
    }
  }

  public clearRoom(roomId: string): void {
    const schedule = this.schedulesByRoom.get(roomId);
    if (!schedule) {
      return;
    }
    this.clearScheduleTasks(schedule);
    this.schedulesByRoom.delete(roomId);
  }

  private clearScheduleTasks(schedule: RoomBotSchedule): void {
    for (const task of schedule.tasks.values()) {
      this.cancelTask(task);
    }
    schedule.tasks.clear();
    schedule.phaseKey = null;
  }

  private cancelTask(task: PendingBotTask): void {
    task.state = 'cancelled';
    if (task.delayTimer) {
      clearTimeout(task.delayTimer);
      task.delayTimer = undefined;
    }
    if (!task.abortController.signal.aborted) {
      task.abortController.abort();
    }
  }

  private startTask(
    roomId: string,
    state: GameState,
    schedule: RoomBotSchedule,
    botId: string,
    expectedPhase: BotActionPhase,
    chosenDelayMs: number,
    deadlineAt: number | null,
  ): void {
    const activePlayers = getActivePlayers(state);
    const bot = activePlayers.find((p) => p.id === botId && p.isBot);
    if (!bot) {
      return;
    }

    const expectedRound = state.roundNumber;
    const difficulty = state.settings.botDifficulty;
    const handSnapshot = [...bot.hand];
    const clueSnapshot = state.clue ?? '';
    const requiredCount =
      expectedPhase === 'CARD_SUBMISSION' ? getRequiredSubmissions(activePlayers.length, false) : 0;
    const eligibleCardIds =
      expectedPhase === 'VOTING'
        ? state.revealedSubmissions
            .filter((sub) => sub.ownerId !== botId)
            .map((sub) => sub.cardId)
        : [];

    if (expectedPhase === 'CLUE_SUBMISSION' && handSnapshot.length === 0) {
      return;
    }
    if (expectedPhase === 'CARD_SUBMISSION' && handSnapshot.length < requiredCount) {
      return;
    }
    if (expectedPhase === 'VOTING' && eligibleCardIds.length === 0) {
      return;
    }

    const task: PendingBotTask = {
      abortController: new AbortController(),
      state: 'pending',
    };
    schedule.tasks.set(botId, task);

    let delayElapsed = false;
    let pendingDecision: BotDecisionPayload | null = null;

    const commit = (decision: BotDecisionPayload) => {
      if (task.state !== 'pending') {
        return;
      }
      task.state = 'settled';
      if (task.delayTimer) {
        clearTimeout(task.delayTimer);
        task.delayTimer = undefined;
      }
      this.applyDecision(roomId, botId, expectedRound, expectedPhase, decision);
    };

    task.delayTimer = setTimeout(() => {
      task.delayTimer = undefined;
      if (task.state !== 'pending') {
        return;
      }
      delayElapsed = true;
      if (pendingDecision) {
        commit(pendingDecision);
      }
    }, chosenDelayMs);
    task.delayTimer.unref?.();

    const usedCluesSnapshot = expectedPhase === 'CLUE_SUBMISSION' ? collectUsedClues(state) : [];

    const runDecision = async (): Promise<BotDecisionPayload> => {
      const decideOptions = { deadlineAt, signal: task.abortController.signal };
      if (expectedPhase === 'CLUE_SUBMISSION') {
        const choice = await this.brain.decide(
          'clue',
          { hand: handSnapshot, usedClues: usedCluesSnapshot, difficulty, botName: bot.name, roomId },
          decideOptions,
        );
        return { phase: 'CLUE_SUBMISSION', choice };
      }
      if (expectedPhase === 'CARD_SUBMISSION') {
        const cardIds = await this.brain.decide(
          'decoy',
          { hand: handSnapshot, clue: clueSnapshot, count: requiredCount, difficulty, botName: bot.name, roomId },
          decideOptions,
        );
        return { phase: 'CARD_SUBMISSION', cardIds };
      }
      const cardId = await this.brain.decide(
        'vote',
        { candidates: eligibleCardIds, clue: clueSnapshot, difficulty, botName: bot.name, roomId },
        decideOptions,
      );
      return { phase: 'VOTING', cardId };
    };

    const computeFallbackPayload = (): BotDecisionPayload => {
      if (expectedPhase === 'CLUE_SUBMISSION') {
        return {
          phase: 'CLUE_SUBMISSION',
          choice: this.brain.fallback('clue', {
            hand: handSnapshot,
            usedClues: usedCluesSnapshot,
            difficulty,
          }),
        };
      }
      if (expectedPhase === 'CARD_SUBMISSION') {
        return {
          phase: 'CARD_SUBMISSION',
          cardIds: this.brain.fallback('decoy', {
            hand: handSnapshot,
            clue: clueSnapshot,
            count: requiredCount,
            difficulty,
          }),
        };
      }
      return {
        phase: 'VOTING',
        cardId: this.brain.fallback('vote', {
          candidates: eligibleCardIds,
          clue: clueSnapshot,
          difficulty,
        }),
      };
    };

    void runDecision()
      .then((decision) => {
        if (task.state !== 'pending') {
          return;
        }
        pendingDecision = decision;
        if (delayElapsed || (deadlineAt !== null && Date.now() >= deadlineAt)) {
          commit(decision);
        }
      })
      .catch((err) => {
        if (task.state !== 'pending') {
          return;
        }
        this.onError(
          err,
          `[room-manager] Bot brain error (room=${roomId}, bot=${botId}, phase=${expectedPhase}, round=${expectedRound}):`,
        );
        pendingDecision = computeFallbackPayload();
        if (delayElapsed || (deadlineAt !== null && Date.now() >= deadlineAt)) {
          commit(pendingDecision);
        }
      });
  }

  private applyDecision(
    roomId: string,
    botId: string,
    expectedRound: number,
    expectedPhase: BotActionPhase,
    decision: BotDecisionPayload,
  ): void {
    this.schedulesByRoom.get(roomId)?.tasks.delete(botId);

    const state = this.rooms.getState(roomId);
    if (!state || !this.rooms.hasConnectedHuman(roomId)) {
      return;
    }

    if (state.roundNumber !== expectedRound || state.phase !== expectedPhase) {
      return;
    }

    const activePlayers = getActivePlayers(state);
    const bot = activePlayers.find((p) => p.id === botId && p.isBot);
    if (!bot) {
      return;
    }

    try {
      let nextState: GameState;
      if (decision.phase === 'CLUE_SUBMISSION') {
        if (state.storytellerId !== botId || state.clue !== null || bot.hand.length === 0) {
          return;
        }
        nextState = submitClue(state, botId, decision.choice.cardId, decision.choice.clue);
      } else if (decision.phase === 'CARD_SUBMISSION') {
        if (state.storytellerId === botId || Boolean(state.submissions[botId])) {
          return;
        }
        const required = getRequiredSubmissions(activePlayers.length, false);
        if (bot.hand.length < required) {
          return;
        }
        nextState = submitCards(state, botId, decision.cardIds, { autoAdvanceReveal: false });
      } else {
        if (state.storytellerId === botId || Boolean(state.votes[botId])) {
          return;
        }
        const submission = state.revealedSubmissions.find(
          (sub) => sub.ownerId !== botId && sub.cardId === decision.cardId,
        );
        if (!submission) {
          return;
        }
        nextState = castVote(state, botId, submission.submissionId);
      }

      this.rooms.applyState(roomId, nextState, expectedPhase);
    } catch (err) {
      this.onError(
        err,
        `[room-manager] Bot action failed (room=${roomId}, bot=${botId}, phase=${expectedPhase}, round=${expectedRound}):`,
      );
    }
  }
}
