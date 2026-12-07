import type { GameState } from '@trickit/game-engine';
import type { ServerClock, TimerHandle } from '../clock.js';

interface RoomPhaseTimers {
  revealTimer?: TimerHandle;
  turnTimer?: TimerHandle;
  turnTimerKey: string | null;
}

export interface PhaseSchedulerCallbacks {
  onRevealComplete(roomId: string): void;
  onTurnTimeout(roomId: string): void;
}

export interface PhaseSchedulerOptions {
  clock: ServerClock;
  cardRevealDelayMs: number;
  callbacks: PhaseSchedulerCallbacks;
}

export class PhaseScheduler {
  private readonly clock: ServerClock;
  private readonly cardRevealDelayMs: number;
  private readonly callbacks: PhaseSchedulerCallbacks;
  private readonly timersByRoom = new Map<string, RoomPhaseTimers>();

  constructor(options: PhaseSchedulerOptions) {
    this.clock = options.clock;
    this.cardRevealDelayMs = options.cardRevealDelayMs;
    this.callbacks = options.callbacks;
  }

  private getOrCreate(roomId: string): RoomPhaseTimers {
    let entry = this.timersByRoom.get(roomId);
    if (!entry) {
      entry = { turnTimerKey: null };
      this.timersByRoom.set(roomId, entry);
    }
    return entry;
  }

  public sync(roomId: string, state: GameState): void {
    if (state.phase === 'CARD_REVEAL') {
      const entry = this.getOrCreate(roomId);
      this.clearTurnTimer(entry);
      if (!entry.revealTimer) {
        entry.revealTimer = this.clock.setTimeout(() => {
          entry.revealTimer = undefined;
          this.callbacks.onRevealComplete(roomId);
        }, this.cardRevealDelayMs);
        entry.revealTimer.unref?.();
      }
      return;
    }

    if (
      state.phase === 'CLUE_SUBMISSION' ||
      state.phase === 'CARD_SUBMISSION' ||
      state.phase === 'VOTING'
    ) {
      const entry = this.getOrCreate(roomId);
      this.clearRevealTimer(entry);

      if (state.phaseDeadlineAt === null) {
        this.clearTurnTimer(entry);
        return;
      }

      const nextKey = `${state.roundNumber}:${state.phase}:${state.phaseDeadlineAt}`;
      if (!entry.turnTimer || entry.turnTimerKey !== nextKey) {
        this.clearTurnTimer(entry);
        entry.turnTimerKey = nextKey;

        const delayMs = Math.max(0, state.phaseDeadlineAt - this.clock.now());
        entry.turnTimer = this.clock.setTimeout(() => {
          entry.turnTimer = undefined;
          entry.turnTimerKey = null;
          this.callbacks.onTurnTimeout(roomId);
        }, delayMs);
        entry.turnTimer.unref?.();
      }
      return;
    }

    this.clearRoom(roomId);
  }

  public clearRoom(roomId: string): void {
    const entry = this.timersByRoom.get(roomId);
    if (!entry) {
      return;
    }
    this.clearRevealTimer(entry);
    this.clearTurnTimer(entry);
    this.timersByRoom.delete(roomId);
  }

  public clearAll(): void {
    for (const roomId of [...this.timersByRoom.keys()]) {
      this.clearRoom(roomId);
    }
  }

  private clearRevealTimer(entry: RoomPhaseTimers): void {
    if (entry.revealTimer) {
      this.clock.clearTimeout(entry.revealTimer);
      entry.revealTimer = undefined;
    }
  }

  private clearTurnTimer(entry: RoomPhaseTimers): void {
    if (entry.turnTimer) {
      this.clock.clearTimeout(entry.turnTimer);
      entry.turnTimer = undefined;
    }
    entry.turnTimerKey = null;
  }
}
