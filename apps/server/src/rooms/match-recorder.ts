import type { GamePersistence } from '../supabase.js';
import type { RoomRecord } from './types.js';

export interface MatchRecorderOptions {
  persistence: GamePersistence;
  onError: (err: unknown, message: string) => void;
}

export class MatchRecorder {
  private readonly persistence: GamePersistence;
  private readonly onError: (err: unknown, message: string) => void;
  private readonly inflight = new Set<Promise<void>>();
  private gamesCompleted = 0;

  constructor(options: MatchRecorderOptions) {
    this.persistence = options.persistence;
    this.onError = options.onError;
  }

  public recordIfCompleted(room: RoomRecord, userIdsByPlayerId: ReadonlyMap<string, string>): void {
    if (room.gamePersisted) {
      return;
    }
    // Skip persisting games ended manually or aborted by departures before any round finished.
    if (
      room.state.gameEndReason === 'MANUAL' ||
      (room.state.gameEndReason === 'NOT_ENOUGH_PLAYERS' && room.state.roundHistory.length < 1)
    ) {
      return;
    }

    room.gamePersisted = true;
    this.gamesCompleted += 1;

    if (!this.persistence.isEnabled()) {
      return;
    }

    const persistPromise = Promise.resolve(
      this.persistence.persistCompletedGame({
        state: room.state,
        userIdsByPlayerId,
      }),
    )
      .catch((err) => {
        this.onError(err, '[match-recorder] Failed to persist completed game:');
      })
      .finally(() => {
        this.inflight.delete(persistPromise);
      });
    this.inflight.add(persistPromise);
  }

  public getGamesCompleted(): number {
    return this.gamesCompleted;
  }

  public async drain(timeoutMs = 5_000): Promise<void> {
    if (this.inflight.size === 0) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled([...this.inflight]),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs);
          timer.unref();
        }),
      ]);
    } finally {
      if (timer) {
        clearTimeout(timer);
      }
    }
  }
}
