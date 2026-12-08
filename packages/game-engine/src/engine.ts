import { randomInt } from 'node:crypto';
import {
  BOT_DIFFICULTIES,
  CARD_DECKS,
  DEFAULT_ROOM_SETTINGS,
  FREE_MAX_PLAYERS,
  getMaxPlayersCap,
  isCardInDeck,
  isPendingSeat,
  isSeated,
  isWatcher,
  MAX_PLAYERS,
  MAX_SPECTATORS,
  MIN_PLAYERS,
  SETTINGS_LIMITS,
  canFormTeams,
  getTurnSeconds,
  isLobbyPhase,
  isMidRoundPhase,
  isResultsPhase,
  type DevRoomSummary,
  type GameEndReason,
  type GameErrorCode,
  type GamePhase,
  type PlayerPublicState,
  type PublicRoomSummary,
  type RevealedSubmission,
  type RoomSettings,
  type RoundScoreBreakdown,
  type RoundSummary,
  type SanitizedGameState,
  type Team,
  type ScoringOutcome,
} from '@trickit/shared';

export type RngFn = () => number;

export const defaultRng: RngFn = () => randomInt(0, 0x100000000) / 0x100000000;

export class GameError extends Error {
  public readonly code: GameErrorCode;

  constructor(code: GameErrorCode, message: string) {
    super(message);
    this.name = 'GameError';
    this.code = code;
  }
}

export interface InternalPlayer {
  id: string;
  name: string;
  avatar: string;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  score: number;
  hand: string[];
  seatIndex: number;
  isSpectator: boolean;
  isWatcher: boolean;
  isBot: boolean;
  isPremium: boolean;
}

export interface InternalRevealedSubmission {
  submissionId: string;
  cardId: string;
  ownerId: string;
  isStoryteller: boolean;
}

export interface GameState {
  roomId: string;
  roomCode: string;
  phase: GamePhase;
  settings: RoomSettings;
  players: InternalPlayer[];
  roundNumber: number;
  storytellerIndex: number;
  storytellerId: string | null;
  clue: string | null;
  storytellerCardId: string | null;
  deck: string[];
  discardPile: string[];
  allCardIds: string[];
  submissions: Record<string, string[]>;
  revealedSubmissions: InternalRevealedSubmission[];
  votes: Record<string, string>;
  lastRoundSummary: RoundSummary | null;
  roundHistory: RoundSummary[];
  winnerIds: string[];
  gameEndReason: GameEndReason;
  phaseDeadlineAt: number | null;
  teams: Team[];
}

export interface EngineOptions {
  rng?: RngFn;
  now?: number;
  autoAdvanceReveal?: boolean;
  reshuffleDiscards?: boolean;
}

export interface PlayerViewOptions {
  includeStorytellerCard?: boolean;
  isDev?: boolean;
}

export interface CreateGameOptions {
  roomId: string;
  roomCode: string;
  host: {
    id: string;
    name: string;
    avatar: string;
    isPremium?: boolean;
  };
  settings?: Partial<RoomSettings>;
  deckCardIds: string[];
}

export const VALID_PHASE_TRANSITIONS: Record<GamePhase, readonly GamePhase[]> = {
  WAITING_FOR_PLAYERS: ['LOBBY'],
  LOBBY: ['WAITING_FOR_PLAYERS', 'CLUE_SUBMISSION'],
  // CLUE_SUBMISSION / GAME_RESULTS from the mid-round phases: a player left and the round restarts or ends.
  CLUE_SUBMISSION: ['CARD_SUBMISSION', 'CLUE_SUBMISSION', 'GAME_RESULTS'],
  CARD_SUBMISSION: ['CARD_REVEAL', 'CLUE_SUBMISSION', 'GAME_RESULTS'],
  CARD_REVEAL: ['VOTING', 'CLUE_SUBMISSION', 'GAME_RESULTS'],
  VOTING: ['ROUND_RESULTS', 'CLUE_SUBMISSION', 'GAME_RESULTS'],
  ROUND_RESULTS: ['CLUE_SUBMISSION', 'GAME_RESULTS'],
  GAME_RESULTS: ['LOBBY', 'WAITING_FOR_PLAYERS', 'CLUE_SUBMISSION'],
};

const FALLBACK_CLUES = [
  'A quiet mystery',
  'Echoes of a dream',
  'Between shadows and light',
  'An unspoken story',
  'Whispers from afar',
] as const;

export function assertValidTransition(from: GamePhase, to: GamePhase): void {
  const allowed = VALID_PHASE_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new GameError(
      'INVALID_PHASE_TRANSITION',
      `Cannot transition from phase ${from} to ${to}.`,
    );
  }
}

export function shuffleArray<T>(items: readonly T[], rng: RngFn = defaultRng): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export function pickRandom<T>(items: readonly T[], rng: RngFn = defaultRng): T {
  const index = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[index]!;
}

export function getHandSize(playerCount: number): number {
  if (playerCount < MIN_PLAYERS || playerCount > MAX_PLAYERS) {
    throw new GameError(
      'INVALID_PLAYER_COUNT',
      `Player count must be between ${MIN_PLAYERS} and ${MAX_PLAYERS}.`,
    );
  }
  return playerCount === 3 ? 7 : 6;
}

export function getRequiredSubmissions(playerCount: number, isStoryteller: boolean): number {
  if (isStoryteller) {
    return 1;
  }
  return playerCount === 3 ? 2 : 1;
}

export function getActivePlayers(state: GameState): InternalPlayer[] {
  return state.players.filter(isSeated);
}

export function getWatchers(state: GameState): InternalPlayer[] {
  return state.players.filter(isWatcher);
}

function getSeatHolders(state: GameState): InternalPlayer[] {
  return state.players.filter((p) => !isWatcher(p));
}

function reindexSeats(players: InternalPlayer[]): void {
  let seat = 0;
  for (const player of players) {
    player.seatIndex = isWatcher(player) ? -1 : seat++;
  }
}

function cloneState(state: GameState): GameState {
  return {
    ...state,
    settings: { ...state.settings },
    players: state.players.map((p) => ({ ...p, hand: [...p.hand] })),
    deck: [...state.deck],
    discardPile: [...state.discardPile],
    allCardIds: [...state.allCardIds],
    submissions: Object.fromEntries(
      Object.entries(state.submissions).map(([k, v]) => [k, [...v]]),
    ),
    revealedSubmissions: state.revealedSubmissions.map((s) => ({ ...s })),
    votes: { ...state.votes },
    lastRoundSummary: state.lastRoundSummary
      ? {
          ...state.lastRoundSummary,
          revealedSubmissions: state.lastRoundSummary.revealedSubmissions.map((s) => ({
            ...s,
            voterIds: s.voterIds ? [...s.voterIds] : undefined,
          })),
          scoreBreakdowns: state.lastRoundSummary.scoreBreakdowns.map((b) => ({ ...b })),
        }
      : null,
    roundHistory: state.roundHistory.map((r) => ({
      ...r,
      revealedSubmissions: r.revealedSubmissions.map((s) => ({
        ...s,
        voterIds: s.voterIds ? [...s.voterIds] : undefined,
      })),
      scoreBreakdowns: r.scoreBreakdowns.map((b) => ({ ...b })),
    })),
    winnerIds: [...state.winnerIds],
    teams: state.teams.map((t) => ({ ...t, playerIds: [...t.playerIds] })),
  };
}

function transitionTo(state: GameState, nextPhase: GamePhase): void {
  assertValidTransition(state.phase, nextPhase);
  state.phase = nextPhase;
}

function computeDeadline(settings: RoomSettings, now: number): number {
  return now + getTurnSeconds(settings) * 1000;
}

function deduplicateCardIds(cardIds: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const id of cardIds) {
    if (!seen.has(id)) {
      seen.add(id);
      unique.push(id);
    }
  }
  return unique;
}

function validateRoomSettings(settings: RoomSettings): void {
  if (
    !Number.isInteger(settings.maxPlayers) ||
    settings.maxPlayers < MIN_PLAYERS ||
    settings.maxPlayers > MAX_PLAYERS
  ) {
    throw new GameError(
      'INVALID_SETTINGS',
      `maxPlayers must be an integer between ${MIN_PLAYERS} and ${MAX_PLAYERS}.`,
    );
  }

  for (const key of ['winningScore', 'turnTimeoutSeconds'] as const) {
    assertIntegerInRange(key, settings[key]);
  }
  if (settings.maxRounds !== null) {
    assertIntegerInRange('maxRounds', settings.maxRounds);
  }

  if (!Object.hasOwn(CARD_DECKS, settings.deck)) {
    throw new GameError('INVALID_SETTINGS', `deck must be one of ${Object.keys(CARD_DECKS).join(', ')}.`);
  }

  if (!BOT_DIFFICULTIES.includes(settings.botDifficulty)) {
    throw new GameError(
      'INVALID_SETTINGS',
      `botDifficulty must be one of ${BOT_DIFFICULTIES.join(', ')}.`,
    );
  }
}

function assertPremiumSettingsAllowed(settings: RoomSettings, host: InternalPlayer): void {
  if (settings.maxPlayers > getMaxPlayersCap(host.isPremium)) {
    throw new GameError(
      'PREMIUM_REQUIRED',
      `Rooms over ${FREE_MAX_PLAYERS} players need a premium host.`,
    );
  }
  if (CARD_DECKS[settings.deck].premium && !host.isPremium) {
    throw new GameError('PREMIUM_REQUIRED', `The ${CARD_DECKS[settings.deck].name} deck needs a premium host.`);
  }
}

function cardsInDeck(cardIds: string[], settings: RoomSettings): string[] {
  return cardIds.filter((id) => isCardInDeck(id, settings.deck));
}

function assertIntegerInRange(key: keyof typeof SETTINGS_LIMITS, value: number): void {
  const { min, max } = SETTINGS_LIMITS[key];
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new GameError('INVALID_SETTINGS', `${key} must be an integer between ${min} and ${max}.`);
  }
}

function promoteSpectatorsUpToLimit(state: GameState): void {
  let activeCount = getActivePlayers(state).length;
  for (const player of state.players) {
    if (!isPendingSeat(player)) continue;
    if (activeCount >= state.settings.maxPlayers) break;
    player.isSpectator = false;
    activeCount += 1;
  }
}

function clearRoundState(state: GameState): void {
  state.storytellerId = null;
  state.clue = null;
  state.storytellerCardId = null;
  state.submissions = {};
  state.revealedSubmissions = [];
  state.votes = {};
}

export function createGameState(options: CreateGameOptions): GameState {
  const settings: RoomSettings = {
    ...DEFAULT_ROOM_SETTINGS,
    ...options.settings,
  };

  validateRoomSettings(settings);

  const uniqueDeck = deduplicateCardIds(options.deckCardIds);

  const hostPlayer: InternalPlayer = {
    id: options.host.id,
    name: options.host.name,
    avatar: options.host.avatar,
    isHost: true,
    isReady: true,
    isConnected: true,
    score: 0,
    hand: [],
    seatIndex: 0,
    isSpectator: false,
    isWatcher: false,
    isBot: false,
    isPremium: Boolean(options.host.isPremium),
  };
  assertPremiumSettingsAllowed(settings, hostPlayer);

  return {
    roomId: options.roomId,
    roomCode: options.roomCode,
    phase: 'WAITING_FOR_PLAYERS',
    settings,
    players: [hostPlayer],
    roundNumber: 0,
    storytellerIndex: -1,
    storytellerId: null,
    clue: null,
    storytellerCardId: null,
    deck: cardsInDeck(uniqueDeck, settings),
    discardPile: [],
    allCardIds: [...uniqueDeck],
    submissions: {},
    revealedSubmissions: [],
    votes: {},
    lastRoundSummary: null,
    roundHistory: [],
    winnerIds: [],
    gameEndReason: null,
    phaseDeadlineAt: null,
    teams: [],
  };
}

export function addPlayer(
  state: GameState,
  player: {
    id: string;
    name: string;
    avatar: string;
    isBot?: boolean;
    isPremium?: boolean;
    asSpectator?: boolean;
  },
): GameState {
  const next = cloneState(state);

  if (next.players.some((p) => p.id === player.id)) {
    throw new GameError('PLAYER_ALREADY_IN_ROOM', 'Player is already in this room.');
  }

  const inLobby = isLobbyPhase(next.phase);
  const isPreGame = inLobby || next.phase === 'GAME_RESULTS';
  const isBot = Boolean(player.isBot);
  const watching = Boolean(player.asSpectator);

  if (isBot && !inLobby) {
    throw new GameError(
      'INVALID_PHASE',
      'Bots can only be added in the lobby before the game starts.',
    );
  }

  if (isBot && watching) {
    throw new GameError('SPECTATOR_CANNOT_ACT', 'Bots cannot join as spectators.');
  }

  if (watching) {
    if (getWatchers(next).length >= MAX_SPECTATORS) {
      throw new GameError('SPECTATORS_FULL', 'This table has reached its spectator limit.');
    }
  } else {
    if (!isPreGame && !next.settings.allowLateJoin) {
      throw new GameError('GAME_IN_PROGRESS', 'Cannot join a game that is already in progress.');
    }

    if (getSeatHolders(next).length >= next.settings.maxPlayers) {
      throw new GameError('ROOM_FULL', 'This room is full.');
    }
  }

  const shouldBecomeHost = !isBot && !watching && !next.players.some((p) => p.isHost);

  const newPlayer: InternalPlayer = {
    id: player.id,
    name: player.name,
    avatar: player.avatar,
    isHost: shouldBecomeHost,
    isReady: watching ? false : isBot || shouldBecomeHost,
    isConnected: true,
    score: 0,
    hand: [],
    seatIndex: -1,
    isSpectator: !watching && !isPreGame,
    isWatcher: watching,
    isBot,
    isPremium: Boolean(player.isPremium),
  };

  next.players.push(newPlayer);
  reindexSeats(next.players);

  if (next.phase === 'WAITING_FOR_PLAYERS' && getActivePlayers(next).length >= MIN_PLAYERS) {
    transitionTo(next, 'LOBBY');
  }

  return next;
}

export function removePlayer(
  state: GameState,
  playerId: string,
  options: EngineOptions = {},
): GameState {
  const next = cloneState(state);
  const idx = next.players.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
  }

  const storytellerIdBefore = next.storytellerId;
  const removedActiveIdx = getActivePlayers(next).findIndex((p) => p.id === playerId);
  const [removed] = next.players.splice(idx, 1);

  reindexSeats(next.players);

  // Migrate host if the host left — never promote a bot or watcher to host
  if (removed?.isHost && next.players.length > 0) {
    const eligibleHumans = next.players.filter((p) => !p.isBot && !isWatcher(p));
    const candidate =
      eligibleHumans.find((p) => p.isConnected && isSeated(p)) ??
      eligibleHumans.find((p) => p.isConnected) ??
      eligibleHumans[0];
    if (candidate) {
      candidate.isHost = true;
      candidate.isReady = true;
    }
  }

  if (next.phase === 'LOBBY' && getActivePlayers(next).length < MIN_PLAYERS) {
    transitionTo(next, 'WAITING_FOR_PLAYERS');
  }

  if (removed && isSeated(removed)) {
    settleRoundAfterDeparture(next, removed, removedActiveIdx, storytellerIdBefore, options);
  }

  return next;
}

/**
 * A seated player left during a game. Submissions and the required card count depend on who is
 * seated, so a round in progress cannot finish: hand submitted cards back and replay the round
 * (same storyteller, or the next seat if the storyteller left), or end the game below the minimum.
 */
function settleRoundAfterDeparture(
  state: GameState,
  removed: InternalPlayer,
  removedActiveIdx: number,
  storytellerIdBefore: string | null,
  options: EngineOptions,
): void {
  const midRound = isMidRoundPhase(state.phase);
  if (!midRound && state.phase !== 'ROUND_RESULTS') {
    return;
  }

  state.discardPile.push(...removed.hand, ...(state.submissions[removed.id] ?? []));

  // Keep storytellerIndex tracking the current storyteller seat across any active removal.
  if (removedActiveIdx >= 0 && removedActiveIdx <= state.storytellerIndex) {
    state.storytellerIndex -= 1;
  }

  const activePlayers = getActivePlayers(state);
  if (activePlayers.length < MIN_PLAYERS) {
    if (midRound) {
      abortMidRound(state, removed.id);
    }
    finalizeGame(state, 'NOT_ENOUGH_PLAYERS');
    return;
  }

  if (!midRound) {
    return;
  }

  abortMidRound(state, removed.id);

  // Dropping from 4 to 3 players increases the required hand size from 6 to 7.
  const cardsNeeded = countCardsNeededForHands(state);
  if (cardsNeeded > 0) {
    const reshuffleDiscards = options.reshuffleDiscards ?? false;
    const available = reshuffleDiscards
      ? state.deck.length + state.discardPile.length
      : state.deck.length;
    if (available < cardsNeeded) {
      finalizeGame(state, 'DECK_EXHAUSTED');
      return;
    }
    replenishHands(state, options.rng ?? defaultRng, reshuffleDiscards);
  }

  // Same storyteller retells unless they left (in which case the player who slid into their seat tells next).
  if (removed.id !== storytellerIdBefore) {
    state.storytellerIndex -= 1;
  }
  state.roundNumber -= 1;
  beginNextRoundInternal(state, options.now ?? Date.now());
}

function abortMidRound(state: GameState, removedId?: string): void {
  for (const [ownerId, cardIds] of Object.entries(state.submissions)) {
    if (removedId !== undefined && ownerId === removedId) continue;
    const owner = state.players.find((p) => p.id === ownerId);
    if (owner) {
      owner.hand.push(...cardIds);
    } else {
      state.discardPile.push(...cardIds);
    }
  }
  clearRoundState(state);
}

export function setPlayerConnected(
  state: GameState,
  playerId: string,
  isConnected: boolean,
): GameState {
  const next = cloneState(state);
  const player = next.players.find((p) => p.id === playerId);
  if (!player) {
    throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
  }
  player.isConnected = player.isBot ? true : isConnected;
  return next;
}

export function setPlayerReady(state: GameState, playerId: string, isReady: boolean): GameState {
  const next = cloneState(state);
  if (!isLobbyPhase(next.phase)) {
    throw new GameError('INVALID_PHASE', 'Ready state can only be changed in the lobby.');
  }
  const player = next.players.find((p) => p.id === playerId);
  if (!player) {
    throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
  }
  if (isWatcher(player)) {
    throw new GameError('SPECTATOR_CANNOT_ACT', 'Spectators cannot change ready state.');
  }
  player.isReady = isReady;
  return next;
}

export function setPlayerWatcher(state: GameState, playerId: string, watching: boolean): GameState {
  const next = cloneState(state);
  if (!isLobbyPhase(next.phase)) {
    throw new GameError(
      'INVALID_PHASE',
      'Switching between playing and watching is only allowed in the lobby.',
    );
  }
  const player = next.players.find((p) => p.id === playerId);
  if (!player) {
    throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
  }
  if (player.isBot) {
    throw new GameError('SPECTATOR_CANNOT_ACT', 'Bots cannot switch to watching.');
  }
  if (isWatcher(player) === watching) {
    return next;
  }

  if (watching) {
    if (getWatchers(next).length >= MAX_SPECTATORS) {
      throw new GameError('SPECTATORS_FULL', 'This table has reached its spectator limit.');
    }
    if (player.isHost) {
      const seatedHumans = next.players.filter(
        (p) => !p.isBot && p.id !== playerId && isSeated(p),
      );
      const nextHost = seatedHumans.find((p) => p.isConnected) ?? seatedHumans[0];
      if (!nextHost) {
        throw new GameError(
          'HOST_CANNOT_WATCH',
          'Another seated player is needed to take over as host before you can watch.',
        );
      }
      player.isHost = false;
      nextHost.isHost = true;
      nextHost.isReady = true;
    }
    player.isWatcher = true;
    player.isSpectator = false;
    player.isReady = false;
    reindexSeats(next.players);

    if (next.phase === 'LOBBY' && getActivePlayers(next).length < MIN_PLAYERS) {
      transitionTo(next, 'WAITING_FOR_PLAYERS');
    }
    return next;
  }

  if (getSeatHolders(next).length >= next.settings.maxPlayers) {
    throw new GameError('ROOM_FULL', 'This room is full.');
  }
  player.isWatcher = false;
  player.isSpectator = false;
  player.isReady = false;
  if (!next.players.some((p) => p.isHost)) {
    player.isHost = true;
    player.isReady = true;
  }
  reindexSeats(next.players);

  if (next.phase === 'WAITING_FOR_PLAYERS' && getActivePlayers(next).length >= MIN_PLAYERS) {
    transitionTo(next, 'LOBBY');
  }
  return next;
}

export function updatePlayerProfile(
  state: GameState,
  playerId: string,
  profile: { name?: string; avatar?: string },
): GameState {
  const next = cloneState(state);
  const player = next.players.find((p) => p.id === playerId);
  if (!player) {
    throw new GameError('PLAYER_NOT_FOUND', 'Player not found in room.');
  }
  if (profile.name !== undefined) {
    player.name = profile.name;
  }
  if (profile.avatar !== undefined) {
    player.avatar = profile.avatar;
  }
  return next;
}

export function updateRoomSettings(
  state: GameState,
  requesterId: string,
  partial: Partial<RoomSettings>,
): GameState {
  const next = cloneState(state);
  const requester = next.players.find((p) => p.id === requesterId);
  if (!requester || !requester.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can update room settings.');
  }

  if (!isLobbyPhase(next.phase) && next.phase !== 'GAME_RESULTS') {
    throw new GameError('INVALID_PHASE', 'Settings can only be changed before a game starts.');
  }

  const merged: RoomSettings = {
    ...next.settings,
    ...partial,
  };

  validateRoomSettings(merged);
  assertPremiumSettingsAllowed(merged, requester);

  if (merged.maxPlayers < getActivePlayers(next).length) {
    throw new GameError(
      'INVALID_SETTINGS',
      'maxPlayers cannot be smaller than the current number of players.',
    );
  }

  next.settings = merged;
  next.deck = cardsInDeck(next.allCardIds, merged);
  return next;
}

export function kickPlayer(
  state: GameState,
  hostId: string,
  targetPlayerId: string,
  options: EngineOptions = {},
): GameState {
  const host = state.players.find((p) => p.id === hostId);
  if (!host || !host.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can kick players.');
  }
  if (hostId === targetPlayerId) {
    throw new GameError('CANNOT_KICK_SELF', 'Host cannot kick themselves.');
  }
  return removePlayer(state, targetPlayerId, options);
}

export function addBot(
  state: GameState,
  hostId: string,
  bot: { id: string; name: string; avatar: string },
): GameState {
  const host = state.players.find((p) => p.id === hostId);
  if (!host || !host.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can add bots.');
  }
  if (!isLobbyPhase(state.phase)) {
    throw new GameError(
      'INVALID_PHASE',
      'Bots can only be added in the lobby before the game starts.',
    );
  }
  return addPlayer(state, { ...bot, isBot: true });
}

export function removeBot(state: GameState, hostId: string, botPlayerId: string): GameState {
  const host = state.players.find((p) => p.id === hostId);
  if (!host || !host.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can remove bots.');
  }
  if (!isLobbyPhase(state.phase)) {
    throw new GameError(
      'INVALID_PHASE',
      'Bots can only be removed in the lobby before the game starts.',
    );
  }
  const target = state.players.find((p) => p.id === botPlayerId);
  if (!target) {
    throw new GameError('PLAYER_NOT_FOUND', 'Bot not found in room.');
  }
  if (!target.isBot) {
    throw new GameError('NOT_A_BOT', 'Only bot seats can be removed this way.');
  }
  return removePlayer(state, botPlayerId);
}

function dealInitialHands(state: GameState, rng: RngFn): void {
  const activePlayers = getActivePlayers(state);
  const handSize = getHandSize(activePlayers.length);
  const totalNeeded = activePlayers.length * handSize;

  const shuffledDeck = shuffleArray(cardsInDeck(deduplicateCardIds(state.allCardIds), state.settings), rng);
  if (shuffledDeck.length < totalNeeded) {
    throw new GameError(
      'INSUFFICIENT_CARDS',
      `At least ${totalNeeded} unique cards are required for ${activePlayers.length} players (got ${shuffledDeck.length}).`,
    );
  }

  state.deck = shuffledDeck;
  state.discardPile = [];

  for (const player of activePlayers) {
    player.hand = state.deck.splice(0, handSize);
    player.score = 0;
  }
}

function beginNextRoundInternal(state: GameState, now: number): void {
  const activePlayers = getActivePlayers(state);
  state.roundNumber += 1;
  clearRoundState(state);

  state.storytellerIndex = (state.storytellerIndex + 1) % activePlayers.length;
  state.storytellerId = activePlayers[state.storytellerIndex]!.id;

  transitionTo(state, 'CLUE_SUBMISSION');
  state.phaseDeadlineAt = computeDeadline(state.settings, now);
}

export function startGame(
  state: GameState,
  requesterId: string,
  options: EngineOptions = {},
): GameState {
  const next = cloneState(state);
  const rng = options.rng ?? defaultRng;
  const now = options.now ?? Date.now();

  const requester = next.players.find((p) => p.id === requesterId);
  if (!requester || !requester.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can start the game.');
  }

  if (next.phase !== 'LOBBY') {
    throw new GameError(
      'INVALID_PHASE',
      `Cannot start game from phase ${next.phase}. At least ${MIN_PLAYERS} players are required.`,
    );
  }

  promoteSpectatorsUpToLimit(next);

  const activePlayers = getActivePlayers(next);
  if (activePlayers.length < MIN_PLAYERS || activePlayers.length > next.settings.maxPlayers) {
    throw new GameError(
      'INVALID_PLAYER_COUNT',
      `Need between ${MIN_PLAYERS} and ${next.settings.maxPlayers} players to start.`,
    );
  }
  if (next.settings.teams && !canFormTeams(activePlayers.length)) {
    throw new GameError('INVALID_PLAYER_COUNT', 'Teams of 2 need an even number of players (at least 4).');
  }

  next.roundNumber = 0;
  next.storytellerIndex = -1;
  next.storytellerId = null;
  next.lastRoundSummary = null;
  next.roundHistory = [];
  next.winnerIds = [];
  next.gameEndReason = null;
  next.teams = [];
  if (next.settings.teams) {
    const shuffled = shuffleArray(activePlayers, rng);
    for (let i = 0; i < shuffled.length; i += 2) {
      next.teams.push({ playerIds: [shuffled[i]!.id, shuffled[i + 1]!.id], score: 0 });
    }
  }

  dealInitialHands(next, rng);
  beginNextRoundInternal(next, now);

  return next;
}

export function submitClue(
  state: GameState,
  playerId: string,
  cardId: string,
  clue: string,
  options: EngineOptions = {},
): GameState {
  const next = cloneState(state);
  const now = options.now ?? Date.now();

  if (next.phase !== 'CLUE_SUBMISSION') {
    throw new GameError('INVALID_PHASE', 'Clue can only be submitted during CLUE_SUBMISSION.');
  }

  if (next.storytellerId !== playerId) {
    throw new GameError('NOT_STORYTELLER', 'Only the storyteller can submit a clue.');
  }

  const trimmedClue = clue.trim();
  if (trimmedClue.length === 0) {
    throw new GameError('EMPTY_CLUE', 'Clue cannot be empty.');
  }

  const storyteller = next.players.find((p) => p.id === playerId && isSeated(p));
  if (!storyteller) {
    throw new GameError('PLAYER_NOT_FOUND', 'Storyteller not found.');
  }

  const cardIdx = storyteller.hand.indexOf(cardId);
  if (cardIdx === -1) {
    throw new GameError('CARD_NOT_IN_HAND', 'Selected card is not in your hand.');
  }

  storyteller.hand.splice(cardIdx, 1);
  next.storytellerCardId = cardId;
  next.clue = trimmedClue;
  next.submissions[playerId] = [cardId];

  transitionTo(next, 'CARD_SUBMISSION');
  next.phaseDeadlineAt = computeDeadline(next.settings, now);

  return next;
}

function buildRevealedSubmissions(state: GameState, rng: RngFn): InternalRevealedSubmission[] {
  const entries: Array<{ cardId: string; ownerId: string; isStoryteller: boolean }> = [];

  for (const [ownerId, cardIds] of Object.entries(state.submissions)) {
    const isStoryteller = ownerId === state.storytellerId;
    for (const cardId of cardIds) {
      entries.push({ cardId, ownerId, isStoryteller });
    }
  }

  const shuffled = shuffleArray(entries, rng);
  return shuffled.map((entry, idx) => ({
    submissionId: `sub_${idx + 1}`,
    cardId: entry.cardId,
    ownerId: entry.ownerId,
    isStoryteller: entry.isStoryteller,
  }));
}

export function beginVoting(state: GameState, options: EngineOptions = {}): GameState {
  const next = cloneState(state);
  const now = options.now ?? Date.now();

  if (next.phase !== 'CARD_REVEAL') {
    throw new GameError('INVALID_PHASE', 'Can only begin voting from CARD_REVEAL.');
  }

  transitionTo(next, 'VOTING');
  next.phaseDeadlineAt = computeDeadline(next.settings, now);
  return next;
}

export function submitCards(
  state: GameState,
  playerId: string,
  cardIds: readonly string[],
  options: EngineOptions = {},
): GameState {
  const next = cloneState(state);
  const rng = options.rng ?? defaultRng;
  const now = options.now ?? Date.now();
  const autoAdvanceReveal = options.autoAdvanceReveal ?? true;

  if (next.phase !== 'CARD_SUBMISSION') {
    throw new GameError('INVALID_PHASE', 'Cards can only be submitted during CARD_SUBMISSION.');
  }

  if (next.storytellerId === playerId) {
    throw new GameError(
      'STORYTELLER_CANNOT_SUBMIT_CARDS',
      'The storyteller has already submitted their card.',
    );
  }

  const activePlayers = getActivePlayers(next);
  const player = activePlayers.find((p) => p.id === playerId);
  if (!player) {
    if (isWatcher(next.players.find((p) => p.id === playerId))) {
      throw new GameError('SPECTATOR_CANNOT_ACT', 'Spectators cannot submit cards.');
    }
    throw new GameError('PLAYER_NOT_FOUND', 'Active player not found.');
  }

  if (next.submissions[playerId]) {
    throw new GameError('ALREADY_SUBMITTED', 'You have already submitted your card(s) this round.');
  }

  const required = getRequiredSubmissions(activePlayers.length, false);
  if (cardIds.length !== required) {
    throw new GameError(
      'INVALID_CARD_COUNT',
      `You must submit exactly ${required} card${required === 1 ? '' : 's'}.`,
    );
  }

  if (new Set(cardIds).size !== cardIds.length) {
    throw new GameError('DUPLICATE_CARD_SUBMISSION', 'Cannot submit the same card twice.');
  }

  for (const cardId of cardIds) {
    if (!player.hand.includes(cardId)) {
      throw new GameError('CARD_NOT_IN_HAND', `Card ${cardId} is not in your hand.`);
    }
  }

  player.hand = player.hand.filter((id) => !cardIds.includes(id));
  next.submissions[playerId] = [...cardIds];

  const nonStorytellers = activePlayers.filter((p) => p.id !== next.storytellerId);
  const allSubmitted = nonStorytellers.every((p) => Boolean(next.submissions[p.id]));

  if (allSubmitted) {
    next.revealedSubmissions = buildRevealedSubmissions(next, rng);
    transitionTo(next, 'CARD_REVEAL');
    if (autoAdvanceReveal) {
      transitionTo(next, 'VOTING');
      next.phaseDeadlineAt = computeDeadline(next.settings, now);
    } else {
      next.phaseDeadlineAt = null;
    }
  }

  return next;
}

function calculateRoundScores(state: GameState): void {
  const activePlayers = getActivePlayers(state);
  const storytellerId = state.storytellerId!;
  const nonStorytellers = activePlayers.filter((p) => p.id !== storytellerId);
  const storytellerSubmission = state.revealedSubmissions.find((s) => s.isStoryteller);

  if (!storytellerSubmission) {
    throw new GameError('CORRUPT_STATE', 'Storyteller submission missing during scoring.');
  }

  const votersBySubmission: Record<string, string[]> = {};
  for (const sub of state.revealedSubmissions) {
    votersBySubmission[sub.submissionId] = [];
  }

  for (const [voterId, submissionId] of Object.entries(state.votes)) {
    votersBySubmission[submissionId]?.push(voterId);
  }

  const correctVoterIds = new Set(votersBySubmission[storytellerSubmission.submissionId] ?? []);
  const allGuessed = correctVoterIds.size === nonStorytellers.length;
  const noneGuessed = correctVoterIds.size === 0;

  let outcome: ScoringOutcome;
  if (allGuessed) {
    outcome = 'ALL_GUESSED';
  } else if (noneGuessed) {
    outcome = 'NONE_GUESSED';
  } else {
    outcome = 'SOME_GUESSED';
  }

  const bonusByPlayer: Record<string, number> = {};
  for (const p of activePlayers) {
    bonusByPlayer[p.id] = 0;
  }

  for (const sub of state.revealedSubmissions) {
    if (sub.isStoryteller) {
      // Storyteller NEVER receives bonus points for votes on their own card
      continue;
    }
    const voteCount = votersBySubmission[sub.submissionId]?.length ?? 0;
    bonusByPlayer[sub.ownerId] = (bonusByPlayer[sub.ownerId] ?? 0) + voteCount;
  }

  const scoreBreakdowns: RoundScoreBreakdown[] = [];

  for (const player of activePlayers) {
    let basePoints = 0;
    let reason = '';

    if (player.id === storytellerId) {
      if (outcome === 'SOME_GUESSED') {
        basePoints = 3;
        reason = 'Storyteller: some players found your card (+3)';
      } else if (outcome === 'ALL_GUESSED') {
        basePoints = 0;
        reason = 'Storyteller: everyone guessed your card (+0)';
      } else {
        basePoints = 0;
        reason = 'Storyteller: nobody guessed your card (+0)';
      }
    } else {
      if (outcome === 'ALL_GUESSED' || outcome === 'NONE_GUESSED') {
        basePoints = 2;
        reason =
          outcome === 'ALL_GUESSED'
            ? 'Everyone guessed the storyteller (+2)'
            : 'Nobody guessed the storyteller (+2)';
      } else if (correctVoterIds.has(player.id)) {
        basePoints = 3;
        reason = 'Guessed the storyteller card (+3)';
      } else {
        basePoints = 0;
        reason = 'Missed the storyteller card (+0)';
      }
    }

    const bonusPoints = player.id === storytellerId ? 0 : (bonusByPlayer[player.id] ?? 0);
    if (bonusPoints > 0) {
      reason += `, +${bonusPoints} decoy bonus`;
    }

    const totalDelta = basePoints + bonusPoints;
    player.score += totalDelta;
    const team = state.teams.find((t) => t.playerIds.includes(player.id));
    if (team) team.score += totalDelta;

    scoreBreakdowns.push({
      playerId: player.id,
      basePoints,
      bonusPoints,
      totalDelta,
      newScore: player.score,
      reason,
    });
  }

  const fullRevealed: RevealedSubmission[] = state.revealedSubmissions.map((sub) => ({
    submissionId: sub.submissionId,
    cardId: sub.cardId,
    ownerId: sub.ownerId,
    isStoryteller: sub.isStoryteller,
    voterIds: [...(votersBySubmission[sub.submissionId] ?? [])],
  }));

  const summary: RoundSummary = {
    roundNumber: state.roundNumber,
    storytellerId,
    clue: state.clue ?? '',
    storytellerSubmissionId: storytellerSubmission.submissionId,
    storytellerCardId: storytellerSubmission.cardId,
    outcome,
    revealedSubmissions: fullRevealed,
    scoreBreakdowns,
  };

  // Move played cards into discard pile and clear submissions so a later leave cannot re-discard them.
  for (const sub of state.revealedSubmissions) {
    state.discardPile.push(sub.cardId);
  }
  state.submissions = {};

  state.lastRoundSummary = summary;
  state.roundHistory.push(summary);

  transitionTo(state, 'ROUND_RESULTS');
  state.phaseDeadlineAt = null;
}

export function castVote(state: GameState, playerId: string, submissionId: string): GameState {
  const next = cloneState(state);

  if (next.phase !== 'VOTING') {
    throw new GameError('INVALID_PHASE', 'Votes can only be cast during VOTING.');
  }

  if (next.storytellerId === playerId) {
    throw new GameError('STORYTELLER_CANNOT_VOTE', 'The storyteller cannot vote.');
  }

  const activePlayers = getActivePlayers(next);
  const player = activePlayers.find((p) => p.id === playerId);
  if (!player) {
    if (isWatcher(next.players.find((p) => p.id === playerId))) {
      throw new GameError('SPECTATOR_CANNOT_ACT', 'Spectators cannot cast votes.');
    }
    throw new GameError('PLAYER_NOT_FOUND', 'Active player not found.');
  }

  if (next.votes[playerId]) {
    throw new GameError('ALREADY_VOTED', 'You have already voted this round.');
  }

  const submission = next.revealedSubmissions.find((s) => s.submissionId === submissionId);
  if (!submission) {
    throw new GameError('INVALID_SUBMISSION', 'Selected submission does not exist.');
  }

  if (submission.ownerId === playerId) {
    throw new GameError('CANNOT_VOTE_OWN_CARD', 'You cannot vote for your own card.');
  }

  next.votes[playerId] = submissionId;

  const nonStorytellers = activePlayers.filter((p) => p.id !== next.storytellerId);
  const allVoted = nonStorytellers.every((p) => Boolean(next.votes[p.id]));

  if (allVoted) {
    calculateRoundScores(next);
  }

  return next;
}

function countCardsNeededForHands(state: GameState): number {
  const activePlayers = getActivePlayers(state);
  const handSize = getHandSize(activePlayers.length);
  return activePlayers.reduce((sum, p) => sum + Math.max(0, handSize - p.hand.length), 0);
}

export function checkGameEndCondition(
  state: GameState,
  options: { reshuffleDiscards?: boolean } = {},
): GameEndReason {
  const activePlayers = getActivePlayers(state);
  if (activePlayers.length === 0) {
    return 'MANUAL';
  }
  if (activePlayers.length < MIN_PLAYERS) {
    return 'NOT_ENOUGH_PLAYERS';
  }

  const scores = state.teams.length > 0 ? state.teams : activePlayers;
  if (scores.some((s) => s.score >= state.settings.winningScore)) {
    return 'WINNING_SCORE';
  }

  if (state.settings.maxRounds !== null && state.roundNumber >= state.settings.maxRounds) {
    return 'MAX_ROUNDS';
  }

  const cardsNeeded = countCardsNeededForHands(state);
  const available = options.reshuffleDiscards
    ? state.deck.length + state.discardPile.length
    : state.deck.length;

  if (available < cardsNeeded) {
    return 'DECK_EXHAUSTED';
  }

  return null;
}

function finalizeGame(state: GameState, reason: GameEndReason): void {
  const activePlayers = getActivePlayers(state);
  if (state.teams.length > 0) {
    const activeIds = new Set(activePlayers.map((p) => p.id));
    const highestTeamScore = Math.max(...state.teams.map((t) => t.score));
    state.winnerIds = state.teams
      .filter((t) => t.score === highestTeamScore)
      .flatMap((t) => t.playerIds.filter((id) => activeIds.has(id)));
  } else {
    const highestScore = activePlayers.reduce((max, p) => Math.max(max, p.score), -Infinity);
    state.winnerIds = activePlayers.filter((p) => p.score === highestScore).map((p) => p.id);
  }
  state.gameEndReason = reason;
  transitionTo(state, 'GAME_RESULTS');
  state.phaseDeadlineAt = null;
}

function replenishHands(state: GameState, rng: RngFn, reshuffleDiscards: boolean): void {
  const activePlayers = getActivePlayers(state);
  const handSize = getHandSize(activePlayers.length);

  for (const player of activePlayers) {
    const needed = Math.max(0, handSize - player.hand.length);
    for (let i = 0; i < needed; i += 1) {
      if (state.deck.length === 0 && reshuffleDiscards && state.discardPile.length > 0) {
        state.deck = shuffleArray(state.discardPile, rng);
        state.discardPile = [];
      }
      const card = state.deck.shift();
      if (!card) {
        throw new GameError('DECK_EXHAUSTED', 'Deck ran out while replenishing hands.');
      }
      player.hand.push(card);
    }
  }
}

export function nextRound(
  state: GameState,
  requesterId?: string,
  options: EngineOptions = {},
): GameState {
  const next = cloneState(state);
  const rng = options.rng ?? defaultRng;
  const now = options.now ?? Date.now();
  const reshuffleDiscards = options.reshuffleDiscards ?? false;

  if (next.phase !== 'ROUND_RESULTS') {
    throw new GameError('INVALID_PHASE', 'Can only advance to next round from ROUND_RESULTS.');
  }

  if (requesterId !== undefined) {
    const requester = next.players.find((p) => p.id === requesterId);
    if (!requester || !requester.isHost) {
      throw new GameError('NOT_HOST', 'Only the host can advance to the next round.');
    }
  }

  const endReason = checkGameEndCondition(next, { reshuffleDiscards });
  if (endReason !== null) {
    finalizeGame(next, endReason);
    return next;
  }

  replenishHands(next, rng, reshuffleDiscards);
  beginNextRoundInternal(next, now);
  return next;
}

export function endGame(state: GameState): GameState {
  if (isLobbyPhase(state.phase) || state.phase === 'GAME_RESULTS') {
    throw new GameError('INVALID_PHASE', 'Can only end a game that is currently in progress.');
  }
  const next = cloneState(state);
  if (isMidRoundPhase(next.phase)) {
    abortMidRound(next);
  }
  finalizeGame(next, 'MANUAL');
  return next;
}

export function playAgain(
  state: GameState,
  requesterId: string,
  newDeckCardIds?: string[],
): GameState {
  const next = cloneState(state);
  const requester = next.players.find((p) => p.id === requesterId);
  if (!requester || !requester.isHost) {
    throw new GameError('NOT_HOST', 'Only the host can reset the game.');
  }

  if (next.phase !== 'GAME_RESULTS') {
    throw new GameError('INVALID_PHASE', 'Can only play again from GAME_RESULTS.');
  }

  const deckSource = newDeckCardIds ? deduplicateCardIds(newDeckCardIds) : [...next.allCardIds];
  next.allCardIds = deckSource;
  next.deck = cardsInDeck(deckSource, next.settings);
  next.discardPile = [];
  next.roundNumber = 0;
  next.storytellerIndex = -1;
  clearRoundState(next);
  next.lastRoundSummary = null;
  next.roundHistory = [];
  next.winnerIds = [];
  next.gameEndReason = null;
  next.phaseDeadlineAt = null;
  next.teams = [];

  for (const player of next.players) {
    player.score = 0;
    player.hand = [];
    player.isReady = isWatcher(player) ? false : player.isHost || player.isBot;
  }
  promoteSpectatorsUpToLimit(next);
  reindexSeats(next.players);

  const targetPhase: GamePhase =
    getActivePlayers(next).length >= MIN_PLAYERS ? 'LOBBY' : 'WAITING_FOR_PLAYERS';
  transitionTo(next, targetPhase);

  return next;
}

/**
 * Deterministic safe fallback when a phase timer expires and AFK/disconnected players
 * have not acted yet. Never leaks secrets or corrupts state.
 */
export function handleTimeoutAction(
  state: GameState,
  options: EngineOptions = {},
): GameState {
  const rng = options.rng ?? defaultRng;

  if (state.phase === 'CLUE_SUBMISSION') {
    const storyteller = state.players.find((p) => p.id === state.storytellerId && isSeated(p));
    if (!storyteller || storyteller.hand.length === 0) {
      return state;
    }
    const cardIdx = Math.floor(rng() * storyteller.hand.length);
    const clueIdx = Math.floor(rng() * FALLBACK_CLUES.length);
    const chosenCard = storyteller.hand[cardIdx]!;
    const fallbackClue = FALLBACK_CLUES[clueIdx]!;
    return submitClue(state, storyteller.id, chosenCard, fallbackClue, options);
  }

  if (state.phase === 'CARD_SUBMISSION') {
    let current = state;
    const activePlayers = getActivePlayers(current);
    const required = getRequiredSubmissions(activePlayers.length, false);
    const pendingPlayers = activePlayers.filter(
      (p) => p.id !== current.storytellerId && !current.submissions[p.id],
    );

    for (const pending of pendingPlayers) {
      const livePlayer = current.players.find((p) => p.id === pending.id);
      if (!livePlayer || livePlayer.hand.length < required) {
        continue;
      }
      const shuffledHand = shuffleArray(livePlayer.hand, rng);
      const chosen = shuffledHand.slice(0, required);
      current = submitCards(current, pending.id, chosen, options);
      if (current.phase !== 'CARD_SUBMISSION') {
        break;
      }
    }
    return current;
  }

  if (state.phase === 'VOTING') {
    let current = state;
    const activePlayers = getActivePlayers(current);
    const pendingVoters = activePlayers.filter(
      (p) => p.id !== current.storytellerId && !current.votes[p.id],
    );

    for (const voter of pendingVoters) {
      const eligibleSubmissions = current.revealedSubmissions.filter(
        (sub) => sub.ownerId !== voter.id,
      );
      if (eligibleSubmissions.length === 0) {
        continue;
      }
      const pickIdx = Math.floor(rng() * eligibleSubmissions.length);
      const chosenSub = eligibleSubmissions[pickIdx]!;
      current = castVote(current, voter.id, chosenSub.submissionId);
      if (current.phase !== 'VOTING') {
        break;
      }
    }
    return current;
  }

  return state;
}

/**
 * Projects the authoritative server state into a strictly sanitized per-player view.
 * NEVER leaks:
 * - Other players' hands
 * - Secret storyteller card before reveal
 * - Submission owners before ROUND_RESULTS / GAME_RESULTS
 * - Other players' votes before ROUND_RESULTS / GAME_RESULTS
 */
export function getPlayerView(
  state: GameState,
  playerId: string,
  options: PlayerViewOptions = {},
): SanitizedGameState {
  const viewer = state.players.find((p) => p.id === playerId);
  const activePlayers = getActivePlayers(state);
  const inResults = isResultsPhase(state.phase);
  const isRevealOrLater =
    state.phase === 'CARD_REVEAL' || state.phase === 'VOTING' || inResults;

  const players: PlayerPublicState[] = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar,
    isHost: p.isHost,
    isReady: p.isReady,
    isConnected: p.isConnected,
    score: p.score,
    handCount: p.hand.length,
    hasSubmitted: Boolean(state.submissions[p.id]),
    hasVoted: Boolean(state.votes[p.id]),
    seatIndex: p.seatIndex,
    isSpectator: p.isSpectator || undefined,
    isWatcher: p.isWatcher || undefined,
    isBot: p.isBot || undefined,
    isPremium: p.isPremium || undefined,
  }));

  let revealedSubmissions: RevealedSubmission[] = [];
  if (inResults && state.lastRoundSummary) {
    revealedSubmissions = state.lastRoundSummary.revealedSubmissions.map((sub) => ({
      submissionId: sub.submissionId,
      cardId: sub.cardId,
      ownerId: sub.ownerId,
      isStoryteller: sub.isStoryteller,
      voterIds: sub.voterIds ? [...sub.voterIds] : [],
    }));
  } else if (isRevealOrLater) {
    // Strictly anonymous during CARD_REVEAL and VOTING — no ownerId, isStoryteller, or voterIds
    revealedSubmissions = state.revealedSubmissions.map((sub) => ({
      submissionId: sub.submissionId,
      cardId: sub.cardId,
    }));
  }

  const isStoryteller = state.storytellerId === playerId;
  const requiredSubmissions =
    activePlayers.length >= MIN_PLAYERS
      ? getRequiredSubmissions(activePlayers.length, isStoryteller)
      : 1;

  return {
    roomId: state.roomId,
    roomCode: state.roomCode,
    phase: state.phase,
    settings: { ...state.settings },
    roundNumber: state.roundNumber,
    storytellerId: state.storytellerId,
    storytellerCardId: options.includeStorytellerCard ? state.storytellerCardId : null,
    clue: state.clue,
    players,
    myPlayerId: playerId,
    myHand: viewer ? [...viewer.hand] : [],
    mySubmittedCardIds: state.submissions[playerId] ? [...state.submissions[playerId]!] : [],
    myVotedSubmissionId: state.votes[playerId] ?? null,
    isHost: viewer?.isHost ?? false,
    isDev: Boolean(options.isDev),
    isStoryteller,
    requiredSubmissions,
    revealedSubmissions,
    lastRoundSummary: state.lastRoundSummary
      ? {
          ...state.lastRoundSummary,
          revealedSubmissions: state.lastRoundSummary.revealedSubmissions.map((s) => ({
            ...s,
            voterIds: s.voterIds ? [...s.voterIds] : undefined,
          })),
          scoreBreakdowns: state.lastRoundSummary.scoreBreakdowns.map((b) => ({ ...b })),
        }
      : null,
    roundHistory: state.roundHistory.map((r) => ({
      ...r,
      revealedSubmissions: r.revealedSubmissions.map((s) => ({
        ...s,
        voterIds: s.voterIds ? [...s.voterIds] : undefined,
      })),
      scoreBreakdowns: r.scoreBreakdowns.map((b) => ({ ...b })),
    })),
    winnerIds: [...state.winnerIds],
    gameEndReason: state.gameEndReason,
    deckRemaining: state.deck.length,
    phaseDeadlineAt: state.phaseDeadlineAt,
    teams: state.teams.map((t) => ({ playerIds: [...t.playerIds], score: t.score })),
  };
}

export function getPublicRoomSummary(state: GameState): PublicRoomSummary {
  const host = state.players.find((p) => p.isHost) ?? state.players[0];
  const inProgress = !isLobbyPhase(state.phase) && state.phase !== 'GAME_RESULTS';

  return {
    roomId: state.roomId,
    roomCode: state.roomCode,
    roomName: state.settings.roomName,
    hostName: host?.name ?? 'Unknown',
    playerCount: getActivePlayers(state).length,
    maxPlayers: state.settings.maxPlayers,
    watcherCount: getWatchers(state).length,
    phase: state.phase,
    inProgress,
    allowLateJoin: state.settings.allowLateJoin,
    winningScore: state.settings.winningScore,
    blitz: state.settings.blitz,
    teams: state.settings.teams,
    deck: state.settings.deck,
  };
}

export function getDevRoomSummary(state: GameState): DevRoomSummary {
  return {
    ...getPublicRoomSummary(state),
    visibility: state.settings.visibility,
    playerNames: state.players.map((p) => p.name),
  };
}
