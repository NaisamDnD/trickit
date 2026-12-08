import { randomBytes, randomUUID } from 'node:crypto';
import { isSeated, isWatcher } from '@trickit/shared';
import { removePlayer, type GameState } from '@trickit/game-engine';
import type { ServerClock, TimerHandle } from '../clock.js';
import type { TypedSocket } from './types.js';

export interface PlayerSession {
  playerId: string;
  reconnectToken: string;
  socketId: string | null;
  userId?: string;
  disconnectTimer?: TimerHandle;
  graceExpired: boolean;
}

export interface SocketMembership {
  roomId: string;
  playerId: string;
}

interface RoomSessionState {
  playersById: Map<string, PlayerSession>;
  tokenToPlayerId: Map<string, string>;
  hostTransferTimer?: TimerHandle;
}

export interface SessionStoreOptions {
  clock: ServerClock;
  reconnectGraceMs: number;
  hostGraceMs: number;
}

function generateReconnectToken(): string {
  return randomBytes(24).toString('base64url');
}

function transferHostImmutable(state: GameState, nextHostId: string): GameState {
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id === nextHostId) {
        return { ...p, isHost: true, isReady: true };
      }
      if (p.isHost) {
        return { ...p, isHost: false };
      }
      return p;
    }),
  };
}

export class SessionStore {
  private readonly clock: ServerClock;
  private readonly reconnectGraceMs: number;
  private readonly hostGraceMs: number;
  private readonly rooms = new Map<string, RoomSessionState>();
  private readonly socketToMembership = new Map<string, SocketMembership>();

  constructor(options: SessionStoreOptions) {
    this.clock = options.clock;
    this.reconnectGraceMs = options.reconnectGraceMs;
    this.hostGraceMs = options.hostGraceMs;
  }

  private getOrCreateRoom(roomId: string): RoomSessionState {
    let entry = this.rooms.get(roomId);
    if (!entry) {
      entry = {
        playersById: new Map(),
        tokenToPlayerId: new Map(),
      };
      this.rooms.set(roomId, entry);
    }
    return entry;
  }

  public getMembership(socketId: string): SocketMembership | undefined {
    return this.socketToMembership.get(socketId);
  }

  public deleteMembership(socketId: string): void {
    this.socketToMembership.delete(socketId);
  }

  public registerPlayer(
    roomId: string,
    socketId: string,
    userId: string | undefined,
    playerId: string = randomUUID(),
  ): PlayerSession {
    const entry = this.getOrCreateRoom(roomId);
    const reconnectToken = generateReconnectToken();
    const session: PlayerSession = {
      playerId,
      reconnectToken,
      socketId,
      userId,
      graceExpired: false,
    };
    entry.playersById.set(playerId, session);
    entry.tokenToPlayerId.set(reconnectToken, playerId);
    this.socketToMembership.set(socketId, { roomId, playerId });
    return session;
  }

  public findReattachTarget(
    roomId: string,
    state: GameState,
    socket: TypedSocket,
    reconnectToken: string | undefined,
    verifiedUserId: string | undefined,
  ): PlayerSession | undefined {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return undefined;
    }

    const inState = (playerId: string) => state.players.some((p) => p.id === playerId);

    // 1. Reconnection via persistent reconnectToken
    if (reconnectToken) {
      const playerId = entry.tokenToPlayerId.get(reconnectToken);
      const session = playerId ? entry.playersById.get(playerId) : undefined;
      if (playerId && session && inState(playerId)) {
        return session;
      }
    }

    // 2. Same verified signed-in account already seated in this room
    if (verifiedUserId) {
      for (const [playerId, session] of entry.playersById.entries()) {
        if (session.userId === verifiedUserId && inState(playerId)) {
          return session;
        }
      }
    }

    // 3. Same socket re-joining its current room
    const current = this.socketToMembership.get(socket.id);
    if (current && current.roomId === roomId) {
      const session = entry.playersById.get(current.playerId);
      if (session && inState(current.playerId)) {
        return session;
      }
    }

    return undefined;
  }

  public reattachSession(
    roomId: string,
    socketId: string,
    session: PlayerSession,
    verifiedUserId: string | undefined,
    onSupersedeSocket: (oldSocketId: string) => void,
  ): string {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      throw new Error(`Session room ${roomId} does not exist.`);
    }

    if (session.disconnectTimer) {
      this.clock.clearTimeout(session.disconnectTimer);
      session.disconnectTimer = undefined;
    }

    if (session.socketId && session.socketId !== socketId) {
      const oldSocketId = session.socketId;
      this.socketToMembership.delete(oldSocketId);
      onSupersedeSocket(oldSocketId);
    }

    // Rotate reconnectToken on every reattach so leaked/old tokens cannot be reused.
    const oldToken = session.reconnectToken;
    const newToken = generateReconnectToken();
    entry.tokenToPlayerId.delete(oldToken);
    session.reconnectToken = newToken;
    entry.tokenToPlayerId.set(newToken, session.playerId);

    session.socketId = socketId;
    session.graceExpired = false;
    // Unconditionally sync account binding with the reattaching socket (clears userId on sign-out).
    session.userId = verifiedUserId;

    this.socketToMembership.set(socketId, { roomId, playerId: session.playerId });
    return newToken;
  }

  public detachSocket(socketId: string): SocketMembership | undefined {
    const membership = this.socketToMembership.get(socketId);
    if (!membership) {
      return undefined;
    }
    this.socketToMembership.delete(socketId);
    return membership;
  }

  public removePlayerSession(roomId: string, playerId: string): string | null {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return null;
    }
    const session = entry.playersById.get(playerId);
    if (!session) {
      return null;
    }
    if (session.disconnectTimer) {
      this.clock.clearTimeout(session.disconnectTimer);
      session.disconnectTimer = undefined;
    }
    entry.playersById.delete(playerId);
    entry.tokenToPlayerId.delete(session.reconnectToken);
    const prevSocketId = session.socketId;
    if (prevSocketId) {
      this.socketToMembership.delete(prevSocketId);
    }
    return prevSocketId;
  }

  public markDisconnected(
    socketId: string,
    onGraceExpired: (roomId: string, playerId: string) => void,
  ): SocketMembership | undefined {
    const membership = this.socketToMembership.get(socketId);
    if (!membership) {
      return undefined;
    }
    this.socketToMembership.delete(socketId);

    const entry = this.rooms.get(membership.roomId);
    const session = entry?.playersById.get(membership.playerId);
    if (!session || session.socketId !== socketId) {
      return undefined;
    }

    session.socketId = null;
    if (session.disconnectTimer) {
      this.clock.clearTimeout(session.disconnectTimer);
    }
    session.disconnectTimer = this.clock.setTimeout(() => {
      session.disconnectTimer = undefined;
      onGraceExpired(membership.roomId, membership.playerId);
    }, this.reconnectGraceMs);
    session.disconnectTimer.unref?.();

    return membership;
  }

  public markGraceExpired(roomId: string, playerId: string): PlayerSession | undefined {
    const session = this.rooms.get(roomId)?.playersById.get(playerId);
    if (!session || session.socketId !== null) {
      return undefined;
    }
    session.graceExpired = true;
    return session;
  }

  public pruneExpiredGhosts(
    roomId: string,
    state: GameState,
    now: number,
  ): { state: GameState; removedAny: boolean } {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return { state, removedAny: false };
    }

    let nextState = state;
    let removedAny = false;
    for (const [playerId, session] of [...entry.playersById.entries()]) {
      if (session.socketId === null && session.graceExpired) {
        if (session.disconnectTimer) {
          this.clock.clearTimeout(session.disconnectTimer);
          session.disconnectTimer = undefined;
        }
        entry.playersById.delete(playerId);
        entry.tokenToPlayerId.delete(session.reconnectToken);
        if (nextState.players.some((p) => p.id === playerId)) {
          nextState = removePlayer(nextState, playerId, { now });
        }
        removedAny = true;
      }
    }
    return { state: nextState, removedAny };
  }

  public clearHostTransferTimer(roomId: string): void {
    const entry = this.rooms.get(roomId);
    if (entry?.hostTransferTimer) {
      this.clock.clearTimeout(entry.hostTransferTimer);
      entry.hostTransferTimer = undefined;
    }
  }

  public scheduleHostTransfer(roomId: string, onExpire: () => void): void {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return;
    }
    this.clearHostTransferTimer(roomId);
    const delayMs = Math.min(this.hostGraceMs, this.reconnectGraceMs);
    entry.hostTransferTimer = this.clock.setTimeout(() => {
      entry.hostTransferTimer = undefined;
      onExpire();
    }, delayMs);
    entry.hostTransferTimer.unref?.();
  }

  public transferHost(roomId: string, state: GameState, nextHostId: string): GameState {
    this.clearHostTransferTimer(roomId);
    return transferHostImmutable(state, nextHostId);
  }

  /**
   * Ensures the room's host is a connected non-spectator human whenever one is available,
   * unless the current non-spectator human host is within their refresh grace window.
   */
  public ensureConnectedHost(
    roomId: string,
    state: GameState,
  ): { state: GameState; changed: boolean } {
    const entry = this.rooms.get(roomId);
    const currentHost = state.players.find((p) => p.isHost);

    if (
      currentHost &&
      !currentHost.isBot &&
      isSeated(currentHost) &&
      currentHost.isConnected
    ) {
      this.clearHostTransferTimer(roomId);
      return { state, changed: false };
    }

    if (
      currentHost &&
      !currentHost.isBot &&
      isSeated(currentHost) &&
      entry?.hostTransferTimer !== undefined
    ) {
      return { state, changed: false };
    }

    const nextHost = state.players.find(
      (p) => !p.isBot && isSeated(p) && p.isConnected,
    );
    if (!nextHost) {
      return { state, changed: false };
    }

    return { state: this.transferHost(roomId, state, nextHost.id), changed: true };
  }

  public hasConnectedHuman(roomId: string, state: GameState): boolean {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return false;
    }
    const watcherIds = new Set(state.players.filter(isWatcher).map((p) => p.id));
    for (const session of entry.playersById.values()) {
      if (session.socketId !== null && !watcherIds.has(session.playerId)) {
        return true;
      }
    }
    return false;
  }

  /**
   * True when at least one non-watcher human is connected or within their reconnect grace window.
   * Watchers, expired mid-game ghosts, and bots never keep a room alive on their own.
   */
  public hasLiveHuman(roomId: string, state: GameState): boolean {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return false;
    }
    const watcherIds = new Set(state.players.filter(isWatcher).map((p) => p.id));
    for (const session of entry.playersById.values()) {
      if (
        (session.socketId !== null || session.disconnectTimer !== undefined) &&
        !watcherIds.has(session.playerId)
      ) {
        return true;
      }
    }
    return false;
  }

  public getRoomSessions(roomId: string): IterableIterator<PlayerSession> {
    return (this.rooms.get(roomId)?.playersById ?? new Map<string, PlayerSession>()).values();
  }

  public getHumanUserIds(roomId: string, state: GameState): Map<string, string> {
    const entry = this.rooms.get(roomId);
    const userIdsByPlayerId = new Map<string, string>();
    if (!entry) {
      return userIdsByPlayerId;
    }
    const seatedHumanIds = new Set(
      state.players.filter((p) => !p.isBot && isSeated(p)).map((p) => p.id),
    );
    for (const session of entry.playersById.values()) {
      if (seatedHumanIds.has(session.playerId) && session.userId) {
        userIdsByPlayerId.set(session.playerId, session.userId);
      }
    }
    return userIdsByPlayerId;
  }

  public getRoomConnectedCount(roomId: string): number {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return 0;
    }
    let count = 0;
    for (const session of entry.playersById.values()) {
      if (session.socketId !== null) {
        count += 1;
      }
    }
    return count;
  }

  public getTotalConnectedCount(): number {
    let count = 0;
    for (const entry of this.rooms.values()) {
      for (const session of entry.playersById.values()) {
        if (session.socketId !== null) {
          count += 1;
        }
      }
    }
    return count;
  }

  public clearRoom(roomId: string): string[] {
    const entry = this.rooms.get(roomId);
    if (!entry) {
      return [];
    }
    this.clearHostTransferTimer(roomId);
    const detachedSocketIds: string[] = [];
    for (const session of entry.playersById.values()) {
      if (session.disconnectTimer) {
        this.clock.clearTimeout(session.disconnectTimer);
        session.disconnectTimer = undefined;
      }
      if (session.socketId) {
        this.socketToMembership.delete(session.socketId);
        detachedSocketIds.push(session.socketId);
      }
    }
    this.rooms.delete(roomId);
    return detachedSocketIds;
  }

  public clearAll(): void {
    for (const roomId of [...this.rooms.keys()]) {
      this.clearRoom(roomId);
    }
    this.socketToMembership.clear();
  }
}
