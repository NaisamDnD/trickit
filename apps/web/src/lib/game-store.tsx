'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  type AckResponse,
  type ChatMessage,
  type ClientToServerEvents,
  type DevAction,
  type PublicRoomSummary,
  type SanitizedGameState,
  type ServerToClientEvents,
  type SessionJoinResult,
  type SocketHandshakeAuth,
  type UpdateSettingsPayload,
} from '@trickit/shared';
import { useToast } from './app-providers';
import { SOCKET_URL } from './env';
import { getSupabaseClient } from './supabase';
import {
  clearRoomReconnectToken,
  getRoomReconnectToken,
  loadLocalIdentity,
  saveLocalIdentity,
  saveRoomReconnectToken,
  syncIdentityForAuthChange,
  syncIdentityWithSupabase,
  type PlayerIdentity,
} from './identity';
import { playSound } from './sound';
import { ACK_TIMEOUT_MS, CONNECTION_LOST_ERROR, emitWithAck } from './socket-ack';
import {
  resolveRoomGoneFromAutoRejoinFailure,
  resolveRoomGoneFromError,
  resolveRoomGoneFromKick,
  type RoomGoneResolution,
  type RoomTerminalState,
} from './room-terminal';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface GameContextValue {
  connectionStatus: ConnectionStatus;
  waitForConnection: (signal?: AbortSignal) => Promise<boolean>;
  gameState: SanitizedGameState | null;
  publicRooms: PublicRoomSummary[];
  chatMessages: ChatMessage[];
  identity: PlayerIdentity;
  identityLoaded: boolean;
  roomTerminalState: RoomTerminalState | null;
  clearRoomTerminalState: () => void;
  takeOverRoom: (roomCode: string) => Promise<AckResponse<SessionJoinResult>>;
  updateIdentity: (updates: { displayName?: string; avatarId?: string }) => Promise<void>;
  refreshIdentityFromAuth: () => Promise<void>;
  createRoom: (
    settings?: UpdateSettingsPayload,
    overrides?: { playerName?: string; avatar?: string },
  ) => Promise<AckResponse<SessionJoinResult>>;
  joinRoom: (
    roomCode: string,
    overrides?: { playerName?: string; avatar?: string; asSpectator?: boolean },
  ) => Promise<AckResponse<SessionJoinResult>>;
  leaveRoom: () => Promise<AckResponse<void>>;
  refreshPublicRooms: () => Promise<PublicRoomSummary[]>;
  setReady: (isReady: boolean) => Promise<AckResponse<void>>;
  setWatcher: (isWatcher: boolean) => Promise<AckResponse<void>>;
  updateSettings: (settings: UpdateSettingsPayload) => Promise<AckResponse<void>>;
  startGame: () => Promise<AckResponse<void>>;
  submitClue: (cardId: string, clue: string) => Promise<AckResponse<void>>;
  submitCards: (cardIds: string[]) => Promise<AckResponse<void>>;
  castVote: (submissionId: string) => Promise<AckResponse<void>>;
  nextRound: () => Promise<AckResponse<void>>;
  playAgain: () => Promise<AckResponse<void>>;
  kickPlayer: (targetPlayerId: string) => Promise<AckResponse<void>>;
  addBot: () => Promise<AckResponse<void>>;
  removeBot: (playerId: string) => Promise<AckResponse<void>>;
  sendChat: (text: string) => Promise<AckResponse<void>>;
  devAction: (action: DevAction) => Promise<AckResponse<void>>;
}

const GameContext = createContext<GameContextValue | null>(null);

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function GameProvider({ children }: { children: React.ReactNode }) {
  const socketRef = useRef<TypedSocket | null>(null);
  const activeRoomCodeRef = useRef<string | null>(null);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [gameState, setGameState] = useState<SanitizedGameState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [identity, setIdentity] = useState<PlayerIdentity>(() => loadLocalIdentity());
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const [roomTerminalState, setRoomTerminalState] = useState<RoomTerminalState | null>(null);

  const pushToast = useToast();

  /**
   * Single central handler whenever the active room session ends or cannot be recovered
   * (auto-rejoin failure, ROOM_NOT_FOUND, ROOM_EXPIRED, SERVER_RESTARTING, SESSION_SUPERSEDED, kicked).
   */
  const handleRoomGone = useCallback(
    (resolution: RoomGoneResolution, toastMessage?: string) => {
      const codeToClear = resolution.terminal.roomCode ?? activeRoomCodeRef.current;
      if (resolution.clearReconnectToken && codeToClear) {
        clearRoomReconnectToken(codeToClear);
      }
      activeRoomCodeRef.current = null;
      setGameState(null);
      setChatMessages([]);
      setRoomTerminalState(resolution.terminal);
      if (toastMessage) {
        pushToast(toastMessage, 'error');
      }
    },
    [pushToast],
  );

  useEffect(() => {
    let active = true;
    void syncIdentityWithSupabase().then((synced) => {
      if (!active) return;
      setIdentity(synced);
      setIdentityLoaded(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const socket: TypedSocket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
      // Read on every (re)connect so the server always verifies the current, unexpired sign-in.
      auth: (cb: (auth: SocketHandshakeAuth) => void) => {
        const supabase = getSupabaseClient();
        if (!supabase) {
          cb({});
          return;
        }
        void supabase.auth.getSession().then(
          ({ data }) => cb({ accessToken: data.session?.access_token }),
          () => cb({}),
        );
      },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      if (!active) return;
      setConnectionStatus('connected');

      void emitWithAck<PublicRoomSummary[]>(socket, 'room:list_public').then((res) => {
        if (active && res.ok) setPublicRooms(res.data);
      });

      const currentRoomCode = activeRoomCodeRef.current;
      if (currentRoomCode) {
        const reconnectToken = getRoomReconnectToken(currentRoomCode);
        const idNow = loadLocalIdentity();
        if (!reconnectToken || !idNow.displayName) {
          handleRoomGone(
            resolveRoomGoneFromAutoRejoinFailure(
              undefined,
              'Your table session expired. Please rejoin the table.',
              currentRoomCode,
            ),
          );
          return;
        }

        void emitWithAck<SessionJoinResult>(socket, 'room:join', {
          roomCode: currentRoomCode,
          playerName: idNow.displayName,
          avatar: idNow.avatarId,
          reconnectToken,
        }).then((res) => {
          if (!active) return;
          if (res.ok) {
            saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
            activeRoomCodeRef.current = res.data.roomCode;
            setRoomTerminalState(null);
            setGameState(res.data.state);
          } else {
            handleRoomGone(
              resolveRoomGoneFromAutoRejoinFailure(res.code, res.error, currentRoomCode),
              res.error,
            );
          }
        });
      }
    });

    socket.on('disconnect', () => {
      if (!active) return;
      setConnectionStatus('disconnected');
    });

    socket.io.on('reconnect_attempt', () => {
      if (!active) return;
      setConnectionStatus('reconnecting');
    });

    socket.io.on('reconnect_error', () => {
      if (!active) return;
      setConnectionStatus('reconnecting');
    });

    socket.on('connect_error', () => {
      if (!active) return;
      setConnectionStatus('reconnecting');
    });

    socket.on('game:state', (state) => {
      if (!active) return;
      activeRoomCodeRef.current = state.roomCode;
      setRoomTerminalState(null);
      setGameState(state);
    });

    socket.on('room:public_list', (rooms) => {
      if (!active) return;
      setPublicRooms(rooms);
    });

    // Server rotates reconnectToken on every reattach; always persist the latest token.
    socket.on('player:session', (payload) => {
      if (!active) return;
      saveRoomReconnectToken(payload.roomCode, payload.reconnectToken);
      activeRoomCodeRef.current = payload.roomCode;
    });

    socket.on('chat:message', (message) => {
      if (!active) return;
      setChatMessages((prev) => [...prev.slice(-149), message]);
    });

    socket.on('room:kicked', (payload) => {
      if (!active) return;
      handleRoomGone(
        resolveRoomGoneFromKick(payload.reason, activeRoomCodeRef.current),
        payload.reason || 'Removed from room',
      );
    });

    socket.on('room:error', (payload) => {
      if (!active) return;
      const roomGone = resolveRoomGoneFromError(
        payload.code,
        payload.message,
        activeRoomCodeRef.current,
      );
      if (roomGone && (activeRoomCodeRef.current || payload.code === 'SESSION_SUPERSEDED')) {
        handleRoomGone(roomGone, payload.message);
        return;
      }
      pushToast(payload.message, 'error');
    });

    // Re-sync identity and reconnect when the signed-in Supabase user changes.
    // Supabase re-emits SIGNED_IN on tab focus, so compare user ids rather than reacting to events.
    let authUserId: string | null | undefined;
    const authListener = getSupabaseClient()?.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user.id ?? null;
      const userChanged = authUserId !== undefined && nextUserId !== authUserId;
      if (userChanged || event === 'USER_UPDATED') {
        void syncIdentityForAuthChange(event, nextUserId).then((synced) => {
          if (active) setIdentity(synced);
        });
      }
      if (userChanged) {
        socket.disconnect().connect();
      }
      authUserId = nextUserId;
    });

    return () => {
      active = false;
      authListener?.data.subscription.unsubscribe();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [handleRoomGone, pushToast]);

  const waitForConnection = useCallback((signal?: AbortSignal): Promise<boolean> => {
    const socket = socketRef.current;
    if (socket?.connected) {
      return Promise.resolve(true);
    }
    if (!socket || signal?.aborted) {
      return Promise.resolve(false);
    }

    return new Promise((resolve) => {
      const cleanup = () => {
        socket.off('connect', onConnect);
        signal?.removeEventListener('abort', onAbort);
      };
      const onConnect = () => {
        cleanup();
        resolve(true);
      };
      const onAbort = () => {
        cleanup();
        resolve(false);
      };
      socket.once('connect', onConnect);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }, []);

  const updateIdentity = useCallback(
    async (updates: { displayName?: string; avatarId?: string }) => {
      const saved = saveLocalIdentity(updates);
      setIdentity((prev) => ({
        ...prev,
        displayName: saved.displayName,
        avatarId: saved.avatarId,
      }));

      const socket = socketRef.current;
      if (socket && socket.connected && activeRoomCodeRef.current) {
        void emitWithAck<void>(socket, 'player:update_profile', {
          playerName: updates.displayName,
          avatar: updates.avatarId,
        });
      }
    },
    [],
  );

  const refreshIdentityFromAuth = useCallback(async () => {
    const synced = await syncIdentityWithSupabase();
    setIdentity(synced);
  }, []);

  const ensureSocket = useCallback((): TypedSocket | null => {
    const s = socketRef.current;
    return s?.connected ? s : null;
  }, []);

  const createRoom = useCallback(
    async (
      settings?: UpdateSettingsPayload,
      overrides?: { playerName?: string; avatar?: string },
    ): Promise<AckResponse<SessionJoinResult>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };

      const playerName = (overrides?.playerName ?? identity.displayName).trim();
      const avatar = overrides?.avatar ?? identity.avatarId;
      if (!playerName) {
        return { ok: false, error: 'Please enter a display name first.' };
      }

      saveLocalIdentity({ displayName: playerName, avatarId: avatar });
      setIdentity((prev) => ({ ...prev, displayName: playerName, avatarId: avatar }));

      const res = await emitWithAck<SessionJoinResult>(socket, 'room:create', {
        playerName,
        avatar,
        settings,
      });

      if (res.ok) {
        saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
        activeRoomCodeRef.current = res.data.roomCode;
        setChatMessages([]);
        setRoomTerminalState(null);
        setGameState(res.data.state);
        playSound('playerJoin');
      }
      return res;
    },
    [ensureSocket, identity.avatarId, identity.displayName],
  );

  const joinRoom = useCallback(
    async (
      roomCode: string,
      overrides?: { playerName?: string; avatar?: string; asSpectator?: boolean },
    ): Promise<AckResponse<SessionJoinResult>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };

      const normalizedCode = roomCode.trim().toUpperCase();
      const playerName = (overrides?.playerName ?? identity.displayName).trim();
      const avatar = overrides?.avatar ?? identity.avatarId;
      if (!playerName) {
        return { ok: false, error: 'Please enter a display name first.' };
      }

      saveLocalIdentity({ displayName: playerName, avatarId: avatar });
      setIdentity((prev) => ({ ...prev, displayName: playerName, avatarId: avatar }));

      const reconnectToken = getRoomReconnectToken(normalizedCode);

      const res = await emitWithAck<SessionJoinResult>(socket, 'room:join', {
        roomCode: normalizedCode,
        playerName,
        avatar,
        reconnectToken,
        asSpectator: overrides?.asSpectator,
      });

      if (res.ok) {
        saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
        activeRoomCodeRef.current = res.data.roomCode;
        setChatMessages([]);
        setRoomTerminalState(null);
        setGameState(res.data.state);
        playSound('playerJoin');
      }
      return res;
    },
    [ensureSocket, identity.avatarId, identity.displayName],
  );

  const takeOverRoom = useCallback(
    async (roomCode: string): Promise<AckResponse<SessionJoinResult>> => {
      const socket = socketRef.current;
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };

      setRoomTerminalState(null);

      // Server-initiated disconnect on SESSION_SUPERSEDED does not auto-reconnect; reconnect explicitly.
      if (!socket.connected) {
        setConnectionStatus('connecting');
        socket.connect();
        const ac = new AbortController();
        const timer = window.setTimeout(() => ac.abort(), ACK_TIMEOUT_MS);
        const connected = await waitForConnection(ac.signal);
        window.clearTimeout(timer);
        if (!connected) {
          return { ok: false, error: CONNECTION_LOST_ERROR };
        }
      }

      const res = await joinRoom(roomCode);
      if (!res.ok) {
        handleRoomGone(
          resolveRoomGoneFromAutoRejoinFailure(res.code, res.error, roomCode),
          res.error,
        );
      }
      return res;
    },
    [handleRoomGone, joinRoom, waitForConnection],
  );

  const leaveRoom = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = socketRef.current;
    const code = activeRoomCodeRef.current;
    if (code) clearRoomReconnectToken(code);
    activeRoomCodeRef.current = null;
    setRoomTerminalState(null);
    setGameState(null);
    setChatMessages([]);

    if (!socket || !socket.connected) {
      return { ok: true, data: undefined };
    }
    return emitWithAck<void>(socket, 'room:leave');
  }, []);

  const refreshPublicRooms = useCallback(async (): Promise<PublicRoomSummary[]> => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return publicRooms;
    const res = await emitWithAck<PublicRoomSummary[]>(socket, 'room:list_public');
    if (res.ok) {
      setPublicRooms(res.data);
      return res.data;
    }
    return publicRooms;
  }, [publicRooms]);

  const setReady = useCallback(
    async (isReady: boolean): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'room:ready', { isReady });
      if (res.ok) {
        playSound('cardSelect');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const setWatcher = useCallback(
    async (isWatcher: boolean): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'room:set_watcher', { isWatcher });
      if (res.ok) {
        playSound('cardSelect');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const updateSettings = useCallback(
    async (settings: UpdateSettingsPayload): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'room:update_settings', settings);
      if (!res.ok) pushToast(res.error, 'error');
      return res;
    },
    [ensureSocket, pushToast],
  );

  const startGame = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
    const res = await emitWithAck<void>(socket, 'room:start_game');
    if (res.ok) {
      playSound('cardReveal');
    } else {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, pushToast]);

  const submitClue = useCallback(
    async (cardId: string, clue: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'game:submit_clue', { cardId, clue });
      if (res.ok) {
        playSound('cardSubmit');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const submitCards = useCallback(
    async (cardIds: string[]): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'game:submit_cards', { cardIds });
      if (res.ok) {
        playSound('cardSubmit');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const castVote = useCallback(
    async (submissionId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'game:cast_vote', { submissionId });
      if (res.ok) {
        playSound('vote');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const nextRound = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
    const res = await emitWithAck<void>(socket, 'game:next_round');
    if (res.ok) {
      playSound('cardSelect');
    } else {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, pushToast]);

  const playAgain = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
    const res = await emitWithAck<void>(socket, 'game:play_again');
    if (res.ok) {
      playSound('cardReveal');
    } else {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, pushToast]);

  const kickPlayer = useCallback(
    async (targetPlayerId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'room:kick', { targetPlayerId });
      if (res.ok) {
        pushToast('Player removed from room.', 'info');
      } else {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const addBot = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
    const res = await emitWithAck<void>(socket, 'host:add_bot');
    if (!res.ok) {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, pushToast]);

  const removeBot = useCallback(
    async (playerId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'host:remove_bot', { playerId });
      if (!res.ok) {
        pushToast(res.error, 'error');
      }
      return res;
    },
    [ensureSocket, pushToast],
  );

  const sendChat = useCallback(
    async (text: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'chat:send', { text });
      if (!res.ok) pushToast(res.error, 'error');
      return res;
    },
    [ensureSocket, pushToast],
  );

  const devAction = useCallback(
    async (action: DevAction): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
      const res = await emitWithAck<void>(socket, 'dev:action', action);
      if (!res.ok) pushToast(res.error, 'error');
      return res;
    },
    [ensureSocket, pushToast],
  );

  const clearRoomTerminalState = useCallback(() => setRoomTerminalState(null), []);

  const value = useMemo<GameContextValue>(
    () => ({
      connectionStatus,
      waitForConnection,
      gameState,
      publicRooms,
      chatMessages,
      identity,
      identityLoaded,
      roomTerminalState,
      clearRoomTerminalState,
      takeOverRoom,
      updateIdentity,
      refreshIdentityFromAuth,
      createRoom,
      joinRoom,
      leaveRoom,
      refreshPublicRooms,
      setReady,
      setWatcher,
      updateSettings,
      startGame,
      submitClue,
      submitCards,
      castVote,
      nextRound,
      playAgain,
      kickPlayer,
      addBot,
      removeBot,
      sendChat,
      devAction,
    }),
    [
      connectionStatus,
      waitForConnection,
      gameState,
      publicRooms,
      chatMessages,
      identity,
      identityLoaded,
      roomTerminalState,
      clearRoomTerminalState,
      takeOverRoom,
      updateIdentity,
      refreshIdentityFromAuth,
      createRoom,
      joinRoom,
      leaveRoom,
      refreshPublicRooms,
      setReady,
      setWatcher,
      updateSettings,
      startGame,
      submitClue,
      submitCards,
      castVote,
      nextRound,
      playAgain,
      kickPlayer,
      addBot,
      removeBot,
      sendChat,
      devAction,
    ],
  );

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) {
    throw new Error('useGame must be used within a GameProvider');
  }
  return ctx;
}
