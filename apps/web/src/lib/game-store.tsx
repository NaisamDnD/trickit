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
import { MotionConfig } from 'framer-motion';
import { io, type Socket } from 'socket.io-client';
import type {
  AckResponse,
  ChatMessage,
  ClientToServerEvents,
  GamePhase,
  PublicRoomSummary,
  SanitizedGameState,
  ServerToClientEvents,
  SessionJoinResult,
  UpdateSettingsPayload,
} from '@lick-it/shared';
import { loadCardManifest, preloadCards } from './cards';
import { getServerUrl, SLOW_CONNECT_THRESHOLD_MS } from './server-wake';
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
import { getSoundSettings, playSound, setSoundSettings } from './sound';
import {
  DEFAULT_MUSIC_ENABLED,
  DEFAULT_MUSIC_VOLUME,
  getMusicSettings,
  setMusicSettings,
  stopBackgroundMusic,
  syncBackgroundMusic,
} from './music';
import { safeLocalStorageGet, safeLocalStorageSet } from './storage';
import { ACK_TIMEOUT_MS, CONNECTION_LOST_ERROR, emitWithAck } from './socket-ack';
import {
  resolveRoomGoneFromAutoRejoinFailure,
  resolveRoomGoneFromError,
  resolveRoomGoneFromKick,
  type RoomGoneResolution,
  type RoomTerminalState,
} from './room-terminal';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface UserPreferences {
  muted: boolean;
  volume: number;
  musicEnabled: boolean;
  musicVolume: number;
  reducedMotion: boolean;
  highContrast: boolean;
}

export interface ToastNotice {
  id: string;
  tone: 'info' | 'success' | 'error';
  message: string;
}

const STORAGE_KEY_REDUCED_MOTION = 'lickit:pref:reducedMotion';
const STORAGE_KEY_HIGH_CONTRAST = 'lickit:pref:highContrast';

interface GameContextValue {
  connectionStatus: ConnectionStatus;
  isSlowConnecting: boolean;
  waitForConnection: (signal?: AbortSignal) => Promise<boolean>;
  gameState: SanitizedGameState | null;
  publicRooms: PublicRoomSummary[];
  chatMessages: ChatMessage[];
  identity: PlayerIdentity;
  identityLoaded: boolean;
  preferences: UserPreferences;
  lastError: string | null;
  toasts: ToastNotice[];
  roomTerminalState: RoomTerminalState | null;
  clearRoomTerminalState: () => void;
  takeOverRoom: (roomCode: string) => Promise<AckResponse<SessionJoinResult>>;
  kickedReason: string | null;
  clearKickedReason: () => void;
  dismissError: () => void;
  pushToast: (message: string, tone?: ToastNotice['tone']) => void;
  updateIdentity: (updates: { displayName?: string; avatarId?: string }) => Promise<void>;
  refreshIdentityFromAuth: () => Promise<void>;
  updatePreferences: (updates: Partial<UserPreferences>) => void;
  createRoom: (
    settings?: UpdateSettingsPayload,
    overrides?: { playerName?: string; avatar?: string },
  ) => Promise<AckResponse<SessionJoinResult>>;
  joinRoom: (
    roomCode: string,
    overrides?: { playerName?: string; avatar?: string },
  ) => Promise<AckResponse<SessionJoinResult>>;
  leaveRoom: () => Promise<AckResponse<void>>;
  refreshPublicRooms: () => Promise<PublicRoomSummary[]>;
  setReady: (isReady: boolean) => Promise<AckResponse<void>>;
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
}

const GameContext = createContext<GameContextValue | null>(null);

type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function GameProvider({ children }: { children: React.ReactNode }) {
  const socketRef = useRef<TypedSocket | null>(null);
  const prevPhaseRef = useRef<GamePhase | null>(null);
  const prevPlayerCountRef = useRef<number>(0);
  const activeRoomCodeRef = useRef<string | null>(null);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [isSlowConnecting, setIsSlowConnecting] = useState(false);
  const [gameState, setGameState] = useState<SanitizedGameState | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [identity, setIdentity] = useState<PlayerIdentity>(() => loadLocalIdentity());
  const [identityLoaded, setIdentityLoaded] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [roomTerminalState, setRoomTerminalState] = useState<RoomTerminalState | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>({
    muted: false,
    volume: 0.65,
    musicEnabled: DEFAULT_MUSIC_ENABLED,
    musicVolume: DEFAULT_MUSIC_VOLUME,
    reducedMotion: false,
    highContrast: false,
  });

  const pushToast = useCallback((message: string, tone: ToastNotice['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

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
      prevPhaseRef.current = null;
      prevPlayerCountRef.current = 0;
      setGameState(null);
      setChatMessages([]);
      setRoomTerminalState(resolution.terminal);
      if (toastMessage) {
        pushToast(toastMessage, 'error');
      }
    },
    [pushToast],
  );

  // Load persisted preferences, card manifest, and Supabase identity on mount
  useEffect(() => {
    const sound = getSoundSettings();
    const music = getMusicSettings();
    const reducedMotion = safeLocalStorageGet(STORAGE_KEY_REDUCED_MOTION) === 'true';
    const highContrast = safeLocalStorageGet(STORAGE_KEY_HIGH_CONTRAST) === 'true';

    setPreferences({
      muted: sound.muted,
      volume: sound.volume,
      musicEnabled: music.enabled,
      musicVolume: music.volume,
      reducedMotion,
      highContrast,
    });

    syncBackgroundMusic(music);

    if (typeof document !== 'undefined') {
      document.documentElement.dataset.reducedMotion = String(reducedMotion);
      document.documentElement.dataset.highContrast = String(highContrast);
    }

    let active = true;
    void syncIdentityWithSupabase().then((synced) => {
      if (!active) return;
      setIdentity(synced);
      setIdentityLoaded(true);
    });

    return () => {
      active = false;
      stopBackgroundMusic();
    };
  }, []);

  // Defer card manifest fetch until a room session is active (F10).
  const hasActiveRoom = gameState !== null;
  useEffect(() => {
    if (hasActiveRoom) {
      void loadCardManifest().catch(() => {});
    }
  }, [hasActiveRoom]);

  const updatePreferences = useCallback((updates: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...updates };
      setSoundSettings({ muted: next.muted, volume: next.volume });
      setMusicSettings({ enabled: next.musicEnabled, volume: next.musicVolume });
      syncBackgroundMusic({ enabled: next.musicEnabled, volume: next.musicVolume });
      safeLocalStorageSet(STORAGE_KEY_REDUCED_MOTION, String(next.reducedMotion));
      safeLocalStorageSet(STORAGE_KEY_HIGH_CONTRAST, String(next.highContrast));
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.reducedMotion = String(next.reducedMotion);
        document.documentElement.dataset.highContrast = String(next.highContrast);
      }
      return next;
    });
  }, []);

  // Initialize single Socket.IO connection
  useEffect(() => {
    let active = true;
    const socketUrl = getServerUrl();

    const socket: TypedSocket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
      // Read on every (re)connect so the server always verifies the current, unexpired sign-in.
      // Read per (re)connect: sign-out rotates the player token and the session can change.
      auth: (cb) => {
        const playerToken = loadLocalIdentity().playerToken;
        const supabase = getSupabaseClient();
        if (!supabase) {
          cb({ playerToken });
          return;
        }
        void supabase.auth.getSession().then(
          ({ data }) => cb({ playerToken, accessToken: data.session?.access_token }),
          () => cb({ playerToken }),
        );
      },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      if (!active) return;
      setConnectionStatus('connected');
      setLastError(null);

      // Refresh public room list on connect
      void emitWithAck<PublicRoomSummary[]>(socket, 'room:list_public').then((res) => {
        if (active && res.ok) setPublicRooms(res.data);
      });

      // Attempt automatic rejoin if we were in a room before disconnect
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

      // Play contextual tabletop sounds on meaningful transitions
      const prevPhase = prevPhaseRef.current;
      if (prevPhase !== state.phase) {
        if (state.phase === 'CARD_REVEAL') {
          playSound('cardReveal');
        } else if (state.phase === 'ROUND_RESULTS') {
          const myBreakdown = state.lastRoundSummary?.scoreBreakdowns.find(
            (b) => b.playerId === state.myPlayerId,
          );
          if (myBreakdown && myBreakdown.totalDelta >= 3) {
            playSound('correctGuess');
          } else {
            playSound('roundComplete');
          }
        } else if (state.phase === 'GAME_RESULTS') {
          playSound('gameVictory');
        }
        prevPhaseRef.current = state.phase;
      }

      if (
        (state.phase === 'LOBBY' || state.phase === 'WAITING_FOR_PLAYERS') &&
        prevPlayerCountRef.current > 0 &&
        state.players.length > prevPlayerCountRef.current
      ) {
        playSound('playerJoin');
      }
      prevPlayerCountRef.current = state.players.length;

      // Preload hand & revealed card artwork using thumbnails for grids
      if (state.myHand.length > 0) {
        preloadCards(state.myHand, 'thumbnail');
      }
      if (state.revealedSubmissions.length > 0) {
        preloadCards(
          state.revealedSubmissions.map((s) => s.cardId),
          'thumbnail',
        );
      }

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
      setLastError(payload.message);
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

  // Flag slow connections (e.g. Render free-tier cold start) once disconnected/connecting exceeds ~3s.
  // Suppressed while a terminal room state is active (e.g. SESSION_SUPERSEDED after server disconnect).
  const isConnected = connectionStatus === 'connected';
  const hasTerminalRoomState = roomTerminalState !== null;
  useEffect(() => {
    if (isConnected || hasTerminalRoomState) {
      setIsSlowConnecting(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsSlowConnecting(true);
    }, SLOW_CONNECT_THRESHOLD_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isConnected, hasTerminalRoomState]);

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

      // If currently in a room, sync profile over socket too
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
    if (!s || !s.connected) {
      setLastError(CONNECTION_LOST_ERROR);
      return null;
    }
    return s;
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
        prevPhaseRef.current = res.data.state.phase;
        prevPlayerCountRef.current = res.data.state.players.length;
        setChatMessages([]);
        setRoomTerminalState(null);
        setGameState(res.data.state);
        setLastError(null);
        playSound('playerJoin');
      } else {
        setLastError(res.error);
      }
      return res;
    },
    [ensureSocket, identity.avatarId, identity.displayName],
  );

  const joinRoom = useCallback(
    async (
      roomCode: string,
      overrides?: { playerName?: string; avatar?: string },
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
      });

      if (res.ok) {
        saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
        activeRoomCodeRef.current = res.data.roomCode;
        prevPhaseRef.current = res.data.state.phase;
        prevPlayerCountRef.current = res.data.state.players.length;
        setChatMessages([]);
        setRoomTerminalState(null);
        setGameState(res.data.state);
        setLastError(null);
        playSound('playerJoin');
      } else {
        setLastError(res.error);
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
    prevPhaseRef.current = null;
    prevPlayerCountRef.current = 0;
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
    const res = await emitWithAck<void>(socket, 'game:next_round', { roomId: gameState?.roomId });
    if (res.ok) {
      playSound('cardSelect');
    } else {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, gameState?.roomId, pushToast]);

  const playAgain = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: CONNECTION_LOST_ERROR };
    const res = await emitWithAck<void>(socket, 'game:play_again', { roomId: gameState?.roomId });
    if (res.ok) {
      playSound('cardReveal');
    } else {
      pushToast(res.error, 'error');
    }
    return res;
  }, [ensureSocket, gameState?.roomId, pushToast]);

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
    const res = await emitWithAck<void>(socket, 'host:add_bot', {});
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

  const dismissError = useCallback(() => setLastError(null), []);
  const clearRoomTerminalState = useCallback(() => setRoomTerminalState(null), []);
  const kickedReason = roomTerminalState?.kind === 'kicked' ? roomTerminalState.message : null;

  const value = useMemo<GameContextValue>(
    () => ({
      connectionStatus,
      isSlowConnecting,
      waitForConnection,
      gameState,
      publicRooms,
      chatMessages,
      identity,
      identityLoaded,
      preferences,
      lastError,
      toasts,
      roomTerminalState,
      clearRoomTerminalState,
      takeOverRoom,
      kickedReason,
      clearKickedReason: clearRoomTerminalState,
      dismissError,
      pushToast,
      updateIdentity,
      refreshIdentityFromAuth,
      updatePreferences,
      createRoom,
      joinRoom,
      leaveRoom,
      refreshPublicRooms,
      setReady,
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
    }),
    [
      connectionStatus,
      isSlowConnecting,
      waitForConnection,
      gameState,
      publicRooms,
      chatMessages,
      identity,
      identityLoaded,
      preferences,
      lastError,
      toasts,
      roomTerminalState,
      clearRoomTerminalState,
      takeOverRoom,
      kickedReason,
      dismissError,
      pushToast,
      updateIdentity,
      refreshIdentityFromAuth,
      updatePreferences,
      createRoom,
      joinRoom,
      leaveRoom,
      refreshPublicRooms,
      setReady,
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
    ],
  );

  return (
    <GameContext.Provider value={value}>
      <MotionConfig reducedMotion={preferences.reducedMotion ? 'always' : 'user'}>
        {children}

        {/* Toast Stack */}
        {toasts.length > 0 && (
          <div
            className="fixed z-[80] flex flex-col gap-2 max-w-xs sm:max-w-sm pointer-events-none"
            style={{
              bottom: 'calc(1.25rem + env(safe-area-inset-bottom))',
              right: 'calc(1rem + env(safe-area-inset-right))',
            }}
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className={`pointer-events-auto rounded-2xl border px-4 py-2.5 text-sm font-medium shadow-panel backdrop-blur-sm ${
                  toast.tone === 'error'
                    ? 'border-coral/40 bg-[#FFF2EF] text-ink'
                    : toast.tone === 'success'
                      ? 'border-teal/40 bg-[#EDF8F6] text-ink'
                      : 'border-sand bg-surface text-ink'
                }`}
              >
                {toast.message}
              </div>
            ))}
          </div>
        )}
      </MotionConfig>
    </GameContext.Provider>
  );
}

export function useGame(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) {
    throw new Error('useGame must be used within a GameProvider');
  }
  return ctx;
}
