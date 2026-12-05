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
  const [kickedReason, setKickedReason] = useState<string | null>(null);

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

  // Load persisted preferences, card manifest, and Supabase identity on mount
  useEffect(() => {
    const sound = getSoundSettings();
    const music = getMusicSettings();
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(STORAGE_KEY_REDUCED_MOTION) === 'true';
    const highContrast =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(STORAGE_KEY_HIGH_CONTRAST) === 'true';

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

    void loadCardManifest().catch(() => {});

    void syncIdentityWithSupabase().then((synced) => {
      setIdentity(synced);
      setIdentityLoaded(true);
    });

    return () => {
      stopBackgroundMusic();
    };
  }, []);

  const updatePreferences = useCallback((updates: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...updates };
      setSoundSettings({ muted: next.muted, volume: next.volume });
      setMusicSettings({ enabled: next.musicEnabled, volume: next.musicVolume });
      syncBackgroundMusic({ enabled: next.musicEnabled, volume: next.musicVolume });
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY_REDUCED_MOTION, String(next.reducedMotion));
        window.localStorage.setItem(STORAGE_KEY_HIGH_CONTRAST, String(next.highContrast));
      }
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.reducedMotion = String(next.reducedMotion);
        document.documentElement.dataset.highContrast = String(next.highContrast);
      }
      return next;
    });
  }, []);

  // Initialize single Socket.IO connection
  useEffect(() => {
    const socketUrl = getServerUrl();
    const localId = loadLocalIdentity();

    const socket: TypedSocket = io(socketUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 5000,
      // Read on every (re)connect so the server always verifies the current, unexpired sign-in.
      auth: (cb) => {
        const supabase = getSupabaseClient();
        if (!supabase) {
          cb({ playerToken: localId.playerToken });
          return;
        }
        void supabase.auth.getSession().then(
          ({ data }) => cb({ playerToken: localId.playerToken, accessToken: data.session?.access_token }),
          () => cb({ playerToken: localId.playerToken }),
        );
      },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnectionStatus('connected');
      setLastError(null);

      // Refresh public room list on connect
      socket.emit('room:list_public', (res) => {
        if (res.ok) setPublicRooms(res.data);
      });

      // Attempt automatic rejoin if we were in a room before disconnect
      const currentRoomCode = activeRoomCodeRef.current;
      if (currentRoomCode) {
        const reconnectToken = getRoomReconnectToken(currentRoomCode);
        const idNow = loadLocalIdentity();
        if (reconnectToken && idNow.displayName) {
          socket.emit(
            'room:join',
            {
              roomCode: currentRoomCode,
              playerName: idNow.displayName,
              avatar: idNow.avatarId,
              reconnectToken,
            },
            (res) => {
              if (res.ok) {
                saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
                setGameState(res.data.state);
              }
            },
          );
        }
      }
    });

    socket.on('disconnect', () => {
      setConnectionStatus('disconnected');
    });

    socket.io.on('reconnect_attempt', () => {
      setConnectionStatus('reconnecting');
    });

    socket.io.on('reconnect_error', () => {
      setConnectionStatus('reconnecting');
    });

    socket.on('connect_error', () => {
      setConnectionStatus('reconnecting');
    });

    socket.on('game:state', (state) => {
      activeRoomCodeRef.current = state.roomCode;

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

      // Preload hand & revealed card artwork
      if (state.myHand.length > 0) {
        preloadCards(state.myHand, 'optimized');
      }
      if (state.revealedSubmissions.length > 0) {
        preloadCards(
          state.revealedSubmissions.map((s) => s.cardId),
          'optimized',
        );
      }

      setGameState(state);
    });

    socket.on('room:public_list', (rooms) => {
      setPublicRooms(rooms);
    });

    socket.on('player:session', (payload) => {
      saveRoomReconnectToken(payload.roomCode, payload.reconnectToken);
      activeRoomCodeRef.current = payload.roomCode;
    });

    socket.on('chat:message', (message) => {
      setChatMessages((prev) => [...prev.slice(-149), message]);
    });

    socket.on('room:kicked', (payload) => {
      if (activeRoomCodeRef.current) {
        clearRoomReconnectToken(activeRoomCodeRef.current);
      }
      activeRoomCodeRef.current = null;
      setGameState(null);
      setChatMessages([]);
      setKickedReason(payload.reason || 'You were removed from the room by the host.');
      pushToast(payload.reason || 'Removed from room', 'error');
    });

    socket.on('room:error', (payload) => {
      setLastError(payload.message);
      pushToast(payload.message, 'error');
    });

    // Reconnect when the signed-in user changes so the server picks up the new identity. Supabase
    // re-emits SIGNED_IN on tab focus, so compare user ids rather than reacting to events.
    let authUserId: string | null | undefined;
    const authListener = getSupabaseClient()?.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user.id ?? null;
      if (authUserId !== undefined && nextUserId !== authUserId) {
        socket.disconnect().connect();
      }
      authUserId = nextUserId;
    });

    return () => {
      authListener?.data.subscription.unsubscribe();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [pushToast]);

  // Flag slow connections (e.g. Render free-tier cold start) once disconnected/connecting exceeds ~3s.
  // Depends only on `isConnected` so connecting -> reconnecting transitions do not reset the timer.
  const isConnected = connectionStatus === 'connected';
  useEffect(() => {
    if (isConnected) {
      setIsSlowConnecting(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setIsSlowConnecting(true);
    }, SLOW_CONNECT_THRESHOLD_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [isConnected]);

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
        socket.emit('player:update_profile', {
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
      setLastError('Not connected to game server. Reconnecting...');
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
      if (!socket) return { ok: false, error: 'Not connected to game server.' };

      const playerName = (overrides?.playerName ?? identity.displayName).trim();
      const avatar = overrides?.avatar ?? identity.avatarId;
      if (!playerName) {
        return { ok: false, error: 'Please enter a display name first.' };
      }

      saveLocalIdentity({ displayName: playerName, avatarId: avatar });
      setIdentity((prev) => ({ ...prev, displayName: playerName, avatarId: avatar }));

      return new Promise((resolve) => {
        socket.emit('room:create', { playerName, avatar, settings }, (res) => {
          if (res.ok) {
            saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
            activeRoomCodeRef.current = res.data.roomCode;
            prevPhaseRef.current = res.data.state.phase;
            prevPlayerCountRef.current = res.data.state.players.length;
            setChatMessages([]);
            setGameState(res.data.state);
            setLastError(null);
            playSound('playerJoin');
          } else {
            setLastError(res.error);
          }
          resolve(res);
        });
      });
    },
    [ensureSocket, identity.avatarId, identity.displayName],
  );

  const joinRoom = useCallback(
    async (
      roomCode: string,
      overrides?: { playerName?: string; avatar?: string },
    ): Promise<AckResponse<SessionJoinResult>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected to game server.' };

      const normalizedCode = roomCode.trim().toUpperCase();
      const playerName = (overrides?.playerName ?? identity.displayName).trim();
      const avatar = overrides?.avatar ?? identity.avatarId;
      if (!playerName) {
        return { ok: false, error: 'Please enter a display name first.' };
      }

      saveLocalIdentity({ displayName: playerName, avatarId: avatar });
      setIdentity((prev) => ({ ...prev, displayName: playerName, avatarId: avatar }));

      const reconnectToken = getRoomReconnectToken(normalizedCode);

      return new Promise((resolve) => {
        socket.emit(
          'room:join',
          {
            roomCode: normalizedCode,
            playerName,
            avatar,
            reconnectToken,
          },
          (res) => {
            if (res.ok) {
              saveRoomReconnectToken(res.data.roomCode, res.data.reconnectToken);
              activeRoomCodeRef.current = res.data.roomCode;
              prevPhaseRef.current = res.data.state.phase;
              prevPlayerCountRef.current = res.data.state.players.length;
              setChatMessages([]);
              setGameState(res.data.state);
              setLastError(null);
              playSound('playerJoin');
            } else {
              setLastError(res.error);
            }
            resolve(res);
          },
        );
      });
    },
    [ensureSocket, identity.avatarId, identity.displayName],
  );

  const leaveRoom = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = socketRef.current;
    const code = activeRoomCodeRef.current;
    if (code) clearRoomReconnectToken(code);
    activeRoomCodeRef.current = null;
    prevPhaseRef.current = null;
    prevPlayerCountRef.current = 0;
    setGameState(null);
    setChatMessages([]);

    if (!socket || !socket.connected) {
      return { ok: true, data: undefined };
    }
    return new Promise((resolve) => {
      socket.emit('room:leave', (res) => {
        resolve(res ?? { ok: true, data: undefined });
      });
    });
  }, []);

  const refreshPublicRooms = useCallback(async (): Promise<PublicRoomSummary[]> => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return publicRooms;
    return new Promise((resolve) => {
      socket.emit('room:list_public', (res) => {
        if (res.ok) {
          setPublicRooms(res.data);
          resolve(res.data);
        } else {
          resolve(publicRooms);
        }
      });
    });
  }, [publicRooms]);

  const setReady = useCallback(
    async (isReady: boolean): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('room:ready', { isReady }, (res) => {
          if (res?.ok) playSound('cardSelect');
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket],
  );

  const updateSettings = useCallback(
    async (settings: UpdateSettingsPayload): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('room:update_settings', settings, (res) => {
          if (res && !res.ok) pushToast(res.error, 'error');
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const startGame = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('room:start_game', (res) => {
        if (res?.ok) {
          playSound('cardReveal');
        } else if (res && !res.ok) {
          pushToast(res.error, 'error');
        }
        resolve(res ?? { ok: true, data: undefined });
      });
    });
  }, [ensureSocket, pushToast]);

  const submitClue = useCallback(
    async (cardId: string, clue: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('game:submit_clue', { cardId, clue }, (res) => {
          if (res?.ok) {
            playSound('cardSubmit');
          } else if (res && !res.ok) {
            pushToast(res.error, 'error');
          }
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const submitCards = useCallback(
    async (cardIds: string[]): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('game:submit_cards', { cardIds }, (res) => {
          if (res?.ok) {
            playSound('cardSubmit');
          } else if (res && !res.ok) {
            pushToast(res.error, 'error');
          }
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const castVote = useCallback(
    async (submissionId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('game:cast_vote', { submissionId }, (res) => {
          if (res?.ok) {
            playSound('vote');
          } else if (res && !res.ok) {
            pushToast(res.error, 'error');
          }
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const nextRound = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('game:next_round', { roomId: gameState?.roomId }, (res) => {
        if (res?.ok) {
          playSound('cardSelect');
        } else if (res && !res.ok) {
          pushToast(res.error, 'error');
        }
        resolve(res ?? { ok: true, data: undefined });
      });
    });
  }, [ensureSocket, gameState?.roomId, pushToast]);

  const playAgain = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('game:play_again', { roomId: gameState?.roomId }, (res) => {
        if (res?.ok) {
          playSound('cardReveal');
        } else if (res && !res.ok) {
          pushToast(res.error, 'error');
        }
        resolve(res ?? { ok: true, data: undefined });
      });
    });
  }, [ensureSocket, gameState?.roomId, pushToast]);

  const kickPlayer = useCallback(
    async (targetPlayerId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('room:kick', { targetPlayerId }, (res) => {
          if (res?.ok) {
            pushToast('Player removed from room.', 'info');
          } else if (res && !res.ok) {
            pushToast(res.error, 'error');
          }
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const addBot = useCallback(async (): Promise<AckResponse<void>> => {
    const socket = ensureSocket();
    if (!socket) return { ok: false, error: 'Not connected.' };
    return new Promise((resolve) => {
      socket.emit('host:add_bot', {}, (res) => {
        if (res && !res.ok) {
          pushToast(res.error, 'error');
        }
        resolve(res ?? { ok: true, data: undefined });
      });
    });
  }, [ensureSocket, pushToast]);

  const removeBot = useCallback(
    async (playerId: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('host:remove_bot', { playerId }, (res) => {
          if (res && !res.ok) {
            pushToast(res.error, 'error');
          }
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const sendChat = useCallback(
    async (text: string): Promise<AckResponse<void>> => {
      const socket = ensureSocket();
      if (!socket) return { ok: false, error: 'Not connected.' };
      return new Promise((resolve) => {
        socket.emit('chat:send', { text }, (res) => {
          if (res && !res.ok) pushToast(res.error, 'error');
          resolve(res ?? { ok: true, data: undefined });
        });
      });
    },
    [ensureSocket, pushToast],
  );

  const dismissError = useCallback(() => setLastError(null), []);
  const clearKickedReason = useCallback(() => setKickedReason(null), []);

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
      kickedReason,
      clearKickedReason,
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
      kickedReason,
      clearKickedReason,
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
      {children}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div
          className="fixed z-50 flex flex-col gap-2 max-w-xs sm:max-w-sm pointer-events-none"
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
