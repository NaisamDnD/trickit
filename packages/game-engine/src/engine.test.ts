import { describe, expect, it } from 'vitest';
import { isPendingSeat, isSeated, isWatcher, MAX_SPECTATORS } from '@trickit/shared';
import {
  addBot,
  addPlayer,
  beginVoting,
  castVote,
  checkGameEndCondition,
  createGameState,
  endGame,
  GameError,
  getActivePlayers,
  getDevRoomSummary,
  getPlayerView,
  getPublicRoomSummary,
  getWatchers,
  handleTimeoutAction,
  kickPlayer,
  nextRound,
  playAgain,
  removeBot,
  removePlayer,
  setPlayerConnected,
  setPlayerReady,
  setPlayerWatcher,
  startGame,
  submitCards,
  submitClue,
  updateRoomSettings,
  type GameState,
  type RngFn,
} from './engine.js';

function createSeededRng(seed = 42): RngFn {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeDeck(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `card_${String(i + 1).padStart(3, '0')}`);
}

function setupLobby(
  playerCount: number,
  deckSize = 120,
  settingsOverrides: Parameters<typeof createGameState>[0]['settings'] = {},
): GameState {
  let state = createGameState({
    roomId: 'room_1',
    roomCode: 'LICK42',
    host: { id: 'p1', name: 'Player 1', avatar: 'fox', isPremium: playerCount > 8 },
    settings: {
      maxPlayers: Math.max(8, playerCount),
      ...settingsOverrides,
    },
    deckCardIds: makeDeck(deckSize),
  });

  for (let i = 2; i <= playerCount; i += 1) {
    state = addPlayer(state, {
      id: `p${i}`,
      name: `Player ${i}`,
      avatar: 'owl',
    });
  }

  return state;
}

describe('Trick It Game Engine', () => {
  describe('Lobby & Phase Transitions', () => {
    it('transitions from WAITING_FOR_PLAYERS to LOBBY at 3 players and back when below 3', () => {
      let state = createGameState({
        roomId: 'r1',
        roomCode: 'ABCD',
        host: { id: 'p1', name: 'Host', avatar: 'fox' },
        deckCardIds: makeDeck(60),
      });
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');

      state = addPlayer(state, { id: 'p2', name: 'Two', avatar: 'owl' });
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');

      state = addPlayer(state, { id: 'p3', name: 'Three', avatar: 'moon' });
      expect(state.phase).toBe('LOBBY');

      state = removePlayer(state, 'p3');
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');
    });

    it('migrates host when the host leaves and supports kicking non-host players', () => {
      let state = setupLobby(4);
      state = kickPlayer(state, 'p1', 'p4');
      expect(state.players.map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);

      expect(() => kickPlayer(state, 'p2', 'p3')).toThrow(GameError);
      expect(() => kickPlayer(state, 'p1', 'p1')).toThrow(GameError);

      state = removePlayer(state, 'p1');
      expect(state.players[0]?.id).toBe('p2');
      expect(state.players[0]?.isHost).toBe(true);
    });
  });

  describe('Card Dealing Rules', () => {
    it.each([
      [3, 7],
      [4, 6],
      [6, 6],
      [8, 6],
      [12, 6],
    ])('deals %i players exactly %i unique cards each with zero duplicates', (count, expectedHand) => {
      const rng = createSeededRng(100 + count);
      const lobby = setupLobby(count, 120);
      const started = startGame(lobby, 'p1', { rng });

      expect(started.phase).toBe('CLUE_SUBMISSION');
      expect(started.roundNumber).toBe(1);
      expect(started.storytellerId).toBe('p1');

      const seen = new Set<string>();
      for (const player of started.players) {
        expect(player.hand).toHaveLength(expectedHand);
        for (const cardId of player.hand) {
          expect(seen.has(cardId)).toBe(false);
          seen.add(cardId);
        }
      }

      for (const deckCard of started.deck) {
        expect(seen.has(deckCard)).toBe(false);
        seen.add(deckCard);
      }

      expect(seen.size).toBe(120);
      expect(started.deck.length).toBe(120 - count * expectedHand);
    });
  });

  describe('Storyteller Rotation', () => {
    it('rotates storyteller strictly clockwise each round', () => {
      const rng = createSeededRng(7);
      let state = startGame(setupLobby(4, 100), 'p1', { rng });

      const observedStorytellers: string[] = [];
      for (let r = 0; r < 5; r += 1) {
        observedStorytellers.push(state.storytellerId!);
        state = handleTimeoutAction(state, { rng }); // clue
        state = handleTimeoutAction(state, { rng }); // cards -> voting
        state = handleTimeoutAction(state, { rng }); // voting -> round results
        expect(state.phase).toBe('ROUND_RESULTS');
        state = nextRound(state, 'p1', { rng });
      }

      expect(observedStorytellers).toEqual(['p1', 'p2', 'p3', 'p4', 'p1']);
    });
  });

  describe('Clue & Card Submission Validation', () => {
    it('validates phase, storyteller identity, card ownership, count, duplicates, and double-submission', () => {
      const rng = createSeededRng(11);
      let state = startGame(setupLobby(4, 80), 'p1', { rng });

      const p1Card = state.players[0]!.hand[0]!;
      const p2Card = state.players[1]!.hand[0]!;
      const p3Card = state.players[2]!.hand[0]!;

      expect(() => submitClue(state, 'p2', p2Card, 'Moonlight')).toThrow(/storyteller/i);

      expect(() => submitClue(state, 'p1', p2Card, 'Moonlight')).toThrow(/not in your hand/i);

      expect(() => submitClue(state, 'p1', p1Card, '   ')).toThrow(/empty/i);

      expect(() => submitCards(state, 'p2', [p2Card], { rng })).toThrow(/CARD_SUBMISSION/i);

      state = submitClue(state, 'p1', p1Card, 'Velvet horizon');
      expect(state.phase).toBe('CARD_SUBMISSION');
      expect(state.clue).toBe('Velvet horizon');

      expect(() => submitCards(state, 'p1', [state.players[0]!.hand[0]!], { rng })).toThrow(
        /storyteller/i,
      );

      expect(() => submitCards(state, 'p2', [p3Card], { rng })).toThrow(/not in your hand/i);

      // Wrong card count rejected (2 cards in 4-player mode)
      expect(() =>
        submitCards(state, 'p2', [state.players[1]!.hand[0]!, state.players[1]!.hand[1]!], { rng }),
      ).toThrow(/exactly 1 card/i);

      state = submitCards(state, 'p2', [p2Card], { rng });

      expect(() => submitCards(state, 'p2', [state.players[1]!.hand[0]!], { rng })).toThrow(
        /already submitted/i,
      );
    });

    it('rejects duplicate cards and wrong count in 3-player mode', () => {
      const rng = createSeededRng(12);
      let state = startGame(setupLobby(3, 80), 'p1', { rng });
      state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'Two mirrors');

      const p2Card0 = state.players[1]!.hand[0]!;
      expect(() => submitCards(state, 'p2', [p2Card0], { rng })).toThrow(/exactly 2 cards/i);
      expect(() => submitCards(state, 'p2', [p2Card0, p2Card0], { rng })).toThrow(
        /same card twice/i,
      );
    });
  });

  describe('Reveal Anonymization & Shuffling', () => {
    it('supports explicit CARD_REVEAL pause, assigns anonymous submissionIds, and shuffles order', () => {
      const rng = createSeededRng(99);
      let state = startGame(setupLobby(4, 80), 'p1', { rng });
      const p1Card = state.players[0]!.hand[0]!;
      const p2Card = state.players[1]!.hand[0]!;
      const p3Card = state.players[2]!.hand[0]!;
      const p4Card = state.players[3]!.hand[0]!;

      state = submitClue(state, 'p1', p1Card, 'Starlight');
      state = submitCards(state, 'p2', [p2Card], { rng, autoAdvanceReveal: false });
      state = submitCards(state, 'p3', [p3Card], { rng, autoAdvanceReveal: false });
      state = submitCards(state, 'p4', [p4Card], { rng, autoAdvanceReveal: false });

      expect(state.phase).toBe('CARD_REVEAL');
      expect(state.revealedSubmissions).toHaveLength(4);
      expect(state.revealedSubmissions.map((s) => s.submissionId)).toEqual([
        'sub_1',
        'sub_2',
        'sub_3',
        'sub_4',
      ]);
      expect(new Set(state.revealedSubmissions.map((s) => s.cardId))).toEqual(
        new Set([p1Card, p2Card, p3Card, p4Card]),
      );

      expect(() => castVote(state, 'p2', 'sub_1')).toThrow(/VOTING/i);

      state = beginVoting(state);
      expect(state.phase).toBe('VOTING');
    });
  });

  describe('Voting Validation & Classic Dixit Scoring', () => {
    function setupVotingRound4Players(seed = 21): GameState {
      const rng = createSeededRng(seed);
      let state = startGame(setupLobby(4, 80), 'p1', { rng });
      state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'Lanterns');
      state = submitCards(state, 'p2', [state.players[1]!.hand[0]!], { rng });
      state = submitCards(state, 'p3', [state.players[2]!.hand[0]!], { rng });
      state = submitCards(state, 'p4', [state.players[3]!.hand[0]!], { rng });
      expect(state.phase).toBe('VOTING');
      return state;
    }

    it('blocks storyteller voting, self-voting, double voting, and invalid submissionIds', () => {
      let state = setupVotingRound4Players();
      const p1Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p1')!;
      const p2Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p2')!;

      expect(() => castVote(state, 'p1', p2Sub.submissionId)).toThrow(/storyteller/i);
      expect(() => castVote(state, 'p2', p2Sub.submissionId)).toThrow(/own card/i);
      expect(() => castVote(state, 'p2', 'sub_999')).toThrow(/does not exist/i);

      state = castVote(state, 'p2', p1Sub.submissionId);
      expect(() => castVote(state, 'p2', p1Sub.submissionId)).toThrow(/already voted/i);
    });

    it('Case 1 (ALL_GUESSED): storyteller gets 0, every other player gets +2, no storyteller bonus', () => {
      let state = setupVotingRound4Players();
      const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;

      state = castVote(state, 'p2', p1Sub.submissionId);
      state = castVote(state, 'p3', p1Sub.submissionId);
      state = castVote(state, 'p4', p1Sub.submissionId);

      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.lastRoundSummary?.outcome).toBe('ALL_GUESSED');

      const scores = Object.fromEntries(state.players.map((p) => [p.id, p.score]));
      expect(scores).toEqual({ p1: 0, p2: 2, p3: 2, p4: 2 });
    });

    it('Case 2 (NONE_GUESSED): storyteller gets 0, others get +2 plus +1 per decoy vote received', () => {
      let state = setupVotingRound4Players();
      const p2Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p2')!;
      const p3Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p3')!;

      // Nobody votes for storyteller p1:
      // p2 votes for p3 (+1 bonus to p3)
      // p3 votes for p2 (+1 bonus to p2)
      // p4 votes for p2 (+1 bonus to p2)
      state = castVote(state, 'p2', p3Sub.submissionId);
      state = castVote(state, 'p3', p2Sub.submissionId);
      state = castVote(state, 'p4', p2Sub.submissionId);

      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.lastRoundSummary?.outcome).toBe('NONE_GUESSED');

      const scores = Object.fromEntries(state.players.map((p) => [p.id, p.score]));
      // p1: 0
      // p2: 2 base + 2 bonus = 4
      // p3: 2 base + 1 bonus = 3
      // p4: 2 base + 0 bonus = 2
      expect(scores).toEqual({ p1: 0, p2: 4, p3: 3, p4: 2 });
    });

    it('Case 3 (SOME_GUESSED): storyteller +3 (no bonus), correct guessers +3, decoy owners +1 per vote', () => {
      let state = setupVotingRound4Players();
      const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
      const p2Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p2')!;

      // p2 guesses p1 (+3)
      // p3 guesses p2 (0 base, +1 bonus to p2)
      // p4 guesses p2 (0 base, +1 bonus to p2)
      state = castVote(state, 'p2', p1Sub.submissionId);
      state = castVote(state, 'p3', p2Sub.submissionId);
      state = castVote(state, 'p4', p2Sub.submissionId);

      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.lastRoundSummary?.outcome).toBe('SOME_GUESSED');

      const scores = Object.fromEntries(state.players.map((p) => [p.id, p.score]));
      // p1: 3 base + 0 bonus = 3 (storyteller NEVER gets bonus votes)
      // p2: 3 base + 2 bonus = 5
      // p3: 0
      // p4: 0
      expect(scores).toEqual({ p1: 3, p2: 5, p3: 0, p4: 0 });

      const p1Breakdown = state.lastRoundSummary?.scoreBreakdowns.find((b) => b.playerId === 'p1');
      expect(p1Breakdown?.bonusPoints).toBe(0);
    });
  });

  describe('3-Player Variant Full Round', () => {
    it('deals 7 cards, reveals 5 cards, blocks voting on BOTH owned cards, and awards bonus across both decoys', () => {
      const rng = createSeededRng(33);
      let state = startGame(setupLobby(3, 60), 'p1', { rng });

      expect(state.players.every((p) => p.hand.length === 7)).toBe(true);

      state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'Three moons');
      state = submitCards(state, 'p2', [state.players[1]!.hand[0]!, state.players[1]!.hand[1]!], {
        rng,
      });
      state = submitCards(state, 'p3', [state.players[2]!.hand[0]!, state.players[2]!.hand[1]!], {
        rng,
      });

      expect(state.phase).toBe('VOTING');
      expect(state.revealedSubmissions).toHaveLength(5);

      const p2Subs = state.revealedSubmissions.filter((s) => s.ownerId === 'p2');
      const p3Subs = state.revealedSubmissions.filter((s) => s.ownerId === 'p3');
      const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;

      expect(p2Subs).toHaveLength(2);
      expect(p3Subs).toHaveLength(2);

      // Both of p2's own cards are blocked from self-voting
      expect(() => castVote(state, 'p2', p2Subs[0]!.submissionId)).toThrow(/own card/i);
      expect(() => castVote(state, 'p2', p2Subs[1]!.submissionId)).toThrow(/own card/i);

      // p2 guesses p1 (+3), p3 votes for p2's second decoy (+1 bonus to p2)
      state = castVote(state, 'p2', p1Sub.submissionId);
      state = castVote(state, 'p3', p2Subs[1]!.submissionId);

      expect(state.phase).toBe('ROUND_RESULTS');
      const scores = Object.fromEntries(state.players.map((p) => [p.id, p.score]));
      expect(scores).toEqual({ p1: 3, p2: 4, p3: 0 });

      // Next round replenishes everyone back to 7 cards (1 for p1, 2 for p2, 2 for p3 = 5 cards drawn)
      const deckBefore = state.deck.length;
      state = nextRound(state, 'p1', { rng });
      expect(state.phase).toBe('CLUE_SUBMISSION');
      expect(state.storytellerId).toBe('p2');
      expect(state.players.every((p) => p.hand.length === 7)).toBe(true);
      expect(state.deck.length).toBe(deckBefore - 5);
    });
  });

  describe('12-Player Full Round', () => {
    it('supports a full 12-player round with 12 revealed cards and replenishment', () => {
      const rng = createSeededRng(120);
      let state = startGame(setupLobby(12, 120), 'p1', { rng });
      expect(state.players).toHaveLength(12);
      expect(state.players.every((p) => p.hand.length === 6)).toBe(true);

      state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'Grand masquerade');
      for (let i = 2; i <= 12; i += 1) {
        const player = state.players.find((p) => p.id === `p${i}`)!;
        state = submitCards(state, player.id, [player.hand[0]!], { rng });
      }

      expect(state.phase).toBe('VOTING');
      expect(state.revealedSubmissions).toHaveLength(12);

      const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
      const p2Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p2')!;

      // p2..p6 guess storyteller (5 players), p7..p12 vote for p2 (6 players)
      for (let i = 2; i <= 6; i += 1) {
        state = castVote(state, `p${i}`, p1Sub.submissionId);
      }
      for (let i = 7; i <= 12; i += 1) {
        state = castVote(state, `p${i}`, p2Sub.submissionId);
      }

      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.players.find((p) => p.id === 'p1')?.score).toBe(3);
      expect(state.players.find((p) => p.id === 'p2')?.score).toBe(3 + 6);
      expect(state.players.find((p) => p.id === 'p3')?.score).toBe(3);
      expect(state.players.find((p) => p.id === 'p7')?.score).toBe(0);

      state = nextRound(state, 'p1', { rng });
      expect(state.phase).toBe('CLUE_SUBMISSION');
      expect(state.storytellerId).toBe('p2');
      expect(state.players.every((p) => p.hand.length === 6)).toBe(true);
    });
  });

  describe('Game Completion Conditions', () => {
    it('ends when players reach winningScore through play and supports tied winners', () => {
      const rng = createSeededRng(55);
      let state = startGame(setupLobby(4, 150, { winningScore: 6 }), 'p1', { rng });

      // Round 1 (storyteller p1): p2 guesses p1 (+3 each), p3 and p4 vote for each other (+1 each).
      state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'First lantern');
      state = submitCards(state, 'p2', [state.players[1]!.hand[0]!], { rng });
      state = submitCards(state, 'p3', [state.players[2]!.hand[0]!], { rng });
      state = submitCards(state, 'p4', [state.players[3]!.hand[0]!], { rng });

      const r1P1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
      const r1P3Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p3')!;
      const r1P4Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p4')!;
      state = castVote(state, 'p2', r1P1Sub.submissionId);
      state = castVote(state, 'p3', r1P4Sub.submissionId);
      state = castVote(state, 'p4', r1P3Sub.submissionId);
      expect(state.phase).toBe('ROUND_RESULTS');

      // Top score is 3 (< 6), so game continues into Round 2 with storyteller p2.
      state = nextRound(state, 'p1', { rng });
      expect(state.phase).toBe('CLUE_SUBMISSION');
      expect(state.storytellerId).toBe('p2');

      // Round 2 (storyteller p2): p1 guesses p2 (+3 each -> p1=6, p2=6 tie), p3 & p4 swap votes.
      state = submitClue(state, 'p2', state.players[1]!.hand[0]!, 'Final bell');
      state = submitCards(state, 'p1', [state.players[0]!.hand[0]!], { rng });
      state = submitCards(state, 'p3', [state.players[2]!.hand[0]!], { rng });
      state = submitCards(state, 'p4', [state.players[3]!.hand[0]!], { rng });

      const r2P2Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
      const r2P3Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p3')!;
      const r2P4Sub = state.revealedSubmissions.find((s) => s.ownerId === 'p4')!;
      state = castVote(state, 'p1', r2P2Sub.submissionId);
      state = castVote(state, 'p3', r2P4Sub.submissionId);
      state = castVote(state, 'p4', r2P3Sub.submissionId);
      expect(state.phase).toBe('ROUND_RESULTS');

      state = nextRound(state, 'p1', { rng });
      expect(state.phase).toBe('GAME_RESULTS');
      expect(state.gameEndReason).toBe('WINNING_SCORE');
      expect(state.winnerIds).toEqual(['p1', 'p2']);

      state = playAgain(state, 'p1');
      expect(state.phase).toBe('LOBBY');
      expect(state.roundNumber).toBe(0);
      expect(state.players.every((p) => p.score === 0 && p.hand.length === 0)).toBe(true);
    });

    it('ends when optional maxRounds limit is reached', () => {
      const rng = createSeededRng(66);
      let state = startGame(setupLobby(4, 100, { maxRounds: 2, winningScore: 50 }), 'p1', { rng });

      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      state = nextRound(state, 'p1', { rng });
      expect(state.roundNumber).toBe(2);

      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      state = nextRound(state, 'p1', { rng });

      expect(state.phase).toBe('GAME_RESULTS');
      expect(state.gameEndReason).toBe('MAX_ROUNDS');
      expect(state.winnerIds.length).toBeGreaterThanOrEqual(1);
    });

    it('ends cleanly on deck exhaustion when players cannot be replenished', () => {
      const rng = createSeededRng(77);
      // 4 players * 6 cards = 24 cards initial deal. With 26 cards total, only 2 cards remain (< 4 needed to replenish).
      let state = startGame(setupLobby(4, 26, { winningScore: 50 }), 'p1', { rng });
      expect(state.deck.length).toBe(2);

      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      state = handleTimeoutAction(state, { rng });
      expect(state.phase).toBe('ROUND_RESULTS');

      state = nextRound(state, 'p1', { rng });
      expect(state.phase).toBe('GAME_RESULTS');
      expect(state.gameEndReason).toBe('DECK_EXHAUSTED');
      expect(state.winnerIds.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Anti-Cheat Sanitization (getPlayerView)', () => {
    it('never leaks private hands, storyteller secret card, submission owners, or votes before ROUND_RESULTS', () => {
      const rng = createSeededRng(88);
      let state = startGame(setupLobby(4, 80), 'p1', { rng });

      const p1Card = state.players[0]!.hand[0]!;
      const p2Card = state.players[1]!.hand[0]!;
      const p3Card = state.players[2]!.hand[0]!;
      const p4Card = state.players[3]!.hand[0]!;

      const p2ViewClue = getPlayerView(state, 'p2');
      expect(p2ViewClue.myHand).toEqual(state.players[1]!.hand);
      expect(p2ViewClue.myHand).not.toContain(p1Card);
      expect(p2ViewClue.revealedSubmissions).toEqual([]);

      state = submitClue(state, 'p1', p1Card, 'Secret garden');

      // Fail-closed: storytellerCardId is null unless explicitly requested via options.
      const p2ViewSubmit = getPlayerView(state, 'p2');
      expect(p2ViewSubmit.storytellerCardId).toBeNull();
      expect(getPlayerView(state, 'p1').storytellerCardId).toBeNull();
      expect(getPlayerView(state, 'p2', { includeStorytellerCard: true }).storytellerCardId).toBe(
        p1Card,
      );
      expect(p2ViewSubmit.revealedSubmissions).toEqual([]);

      state = submitCards(state, 'p2', [p2Card], { rng });
      state = submitCards(state, 'p3', [p3Card], { rng });
      state = submitCards(state, 'p4', [p4Card], { rng });
      expect(state.phase).toBe('VOTING');

      const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
      state = castVote(state, 'p2', p1Sub.submissionId);

      // During VOTING: p3 sees anonymous revealedSubmissions with NO ownerId, isStoryteller, or voterIds
      const p3ViewVoting = getPlayerView(state, 'p3');
      expect(p3ViewVoting.revealedSubmissions).toHaveLength(4);
      for (const sub of p3ViewVoting.revealedSubmissions) {
        expect('ownerId' in sub).toBe(false);
        expect('isStoryteller' in sub).toBe(false);
        expect('voterIds' in sub).toBe(false);
        expect(sub.ownerId).toBeUndefined();
        expect(sub.isStoryteller).toBeUndefined();
        expect(sub.voterIds).toBeUndefined();
      }
      // p3 knows p2 hasVoted, but does NOT know which submission p2 voted for
      expect(p3ViewVoting.players.find((p) => p.id === 'p2')?.hasVoted).toBe(true);
      expect(p3ViewVoting.myVotedSubmissionId).toBeNull();

      state = castVote(state, 'p3', p1Sub.submissionId);
      state = castVote(state, 'p4', p1Sub.submissionId);
      expect(state.phase).toBe('ROUND_RESULTS');

      // In ROUND_RESULTS: ownerId, isStoryteller, and voterIds ARE revealed
      const p3ViewResults = getPlayerView(state, 'p3');
      expect(p3ViewResults.revealedSubmissions.every((s) => typeof s.ownerId === 'string')).toBe(
        true,
      );
      expect(
        p3ViewResults.revealedSubmissions.some(
          (s) => s.isStoryteller === true && s.ownerId === 'p1' && s.voterIds?.length === 3,
        ),
      ).toBe(true);
    });
  });

  describe('Timeout / AFK Auto-Resolution', () => {
    it('safely auto-resolves CLUE_SUBMISSION, partial CARD_SUBMISSION, and partial VOTING without self-votes', () => {
      const rng = createSeededRng(101);
      let state = startGame(setupLobby(3, 60), 'p1', { rng });

      state = handleTimeoutAction(state, { rng });
      expect(state.phase).toBe('CARD_SUBMISSION');
      expect(state.clue).toBeTruthy();
      expect(state.storytellerCardId).toBeTruthy();

      state = submitCards(state, 'p2', [state.players[1]!.hand[0]!, state.players[1]!.hand[1]!], {
        rng,
      });
      state = handleTimeoutAction(state, { rng });
      expect(state.phase).toBe('VOTING');
      expect(state.revealedSubmissions).toHaveLength(5);

      state = handleTimeoutAction(state, { rng });
      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.lastRoundSummary).not.toBeNull();

      for (const sub of state.lastRoundSummary!.revealedSubmissions) {
        expect(sub.voterIds).not.toContain(sub.ownerId);
      }
    });

    it('updates room settings only for host in lobby', () => {
      let state = setupLobby(4);
      expect(state.settings.botDifficulty).toBe('normal');

      state = updateRoomSettings(state, 'p1', {
        winningScore: 40,
        roomName: 'Twilight Hall',
        botDifficulty: 'hard',
      });
      expect(state.settings.winningScore).toBe(40);
      expect(state.settings.roomName).toBe('Twilight Hall');
      expect(state.settings.botDifficulty).toBe('hard');
      expect(getPlayerView(state, 'p2').settings.botDifficulty).toBe('hard');

      state = updateRoomSettings(state, 'p1', { botDifficulty: 'easy' });
      expect(state.settings.botDifficulty).toBe('easy');

      expect(() =>
        updateRoomSettings(state, 'p1', {
          botDifficulty: 'impossible' as unknown as 'normal',
        }),
      ).toThrow(/botDifficulty/i);

      expect(() => updateRoomSettings(state, 'p2', { winningScore: 20 })).toThrow(/host/i);
    });
  });

  describe('Bot Seats & Host Migration', () => {
    it('allows host to add and remove bots in lobby, counts them toward MIN_PLAYERS, and exposes isBot in player view', () => {
      let state = createGameState({
        roomId: 'r_bot',
        roomCode: 'BOT123',
        host: { id: 'h1', name: 'Alice', avatar: 'fox' },
        settings: { maxPlayers: 3 },
        deckCardIds: makeDeck(60),
      });
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');

      state = addBot(state, 'h1', { id: 'b1', name: 'Bramble', avatar: 'owl' });
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');
      expect(state.players[1]).toMatchObject({
        id: 'b1',
        name: 'Bramble',
        isBot: true,
        isReady: true,
        isConnected: true,
      });

      state = addBot(state, 'h1', { id: 'b2', name: 'Wisp', avatar: 'moon' });
      expect(state.phase).toBe('LOBBY');

      expect(() => addBot(state, 'h1', { id: 'b3', name: 'Thimble', avatar: 'cat' })).toThrow(
        /full/i,
      );

      const view = getPlayerView(state, 'h1');
      expect(view.players.find((p) => p.id === 'h1')?.isBot).toBeUndefined();
      expect(view.players.find((p) => p.id === 'b1')?.isBot).toBe(true);
      expect(view.players.find((p) => p.id === 'b2')?.isBot).toBe(true);

      state = setPlayerConnected(state, 'b1', false);
      expect(state.players.find((p) => p.id === 'b1')?.isConnected).toBe(true);

      state = removeBot(state, 'h1', 'b2');
      expect(state.phase).toBe('WAITING_FOR_PLAYERS');
      expect(state.players.map((p) => p.id)).toEqual(['h1', 'b1']);

      expect(() => removeBot(state, 'h1', 'h1')).toThrow(/not a bot|only bot/i);
    });

    it('rejects non-host bot actions and blocks adding or removing bots after game starts', () => {
      let state = setupLobby(2, 60);
      expect(() => addBot(state, 'p2', { id: 'b1', name: 'Bramble', avatar: 'moon' })).toThrow(
        /host/i,
      );

      state = addBot(state, 'p1', { id: 'b1', name: 'Bramble', avatar: 'moon' });
      expect(state.phase).toBe('LOBBY');
      expect(() => removeBot(state, 'p2', 'b1')).toThrow(/host/i);

      const started = startGame(state, 'p1', { rng: createSeededRng(17) });
      expect(started.phase).toBe('CLUE_SUBMISSION');
      expect(() => addBot(started, 'p1', { id: 'b2', name: 'Wisp', avatar: 'cat' })).toThrow(
        /lobby/i,
      );
      expect(() => removeBot(started, 'p1', 'b1')).toThrow(/lobby/i);
    });

    it('migrates host to a human (never a bot) when the host leaves, and keeps bots ready after playAgain', () => {
      let state = createGameState({
        roomId: 'r_mig',
        roomCode: 'MIG123',
        host: { id: 'h1', name: 'Host', avatar: 'fox' },
        settings: { maxRounds: 1 },
        deckCardIds: makeDeck(60),
      });
      // Seat order: h1 (human host), b1 (bot), h2 (human)
      state = addBot(state, 'h1', { id: 'b1', name: 'Bramble', avatar: 'owl' });
      state = addPlayer(state, { id: 'h2', name: 'SecondHuman', avatar: 'cat' });

      const afterHostLeaves = removePlayer(state, 'h1');
      expect(afterHostLeaves.players.find((p) => p.id === 'b1')?.isHost).toBe(false);
      expect(afterHostLeaves.players.find((p) => p.id === 'h2')?.isHost).toBe(true);

      // If the last human leaves, no bot becomes host
      const botsOnly = removePlayer(afterHostLeaves, 'h2');
      expect(botsOnly.players).toHaveLength(1);
      expect(botsOnly.players[0]?.isBot).toBe(true);
      expect(botsOnly.players[0]?.isHost).toBe(false);

      const rng = createSeededRng(29);
      let played = startGame(state, 'h1', { rng });
      played = handleTimeoutAction(played, { rng });
      played = handleTimeoutAction(played, { rng });
      played = handleTimeoutAction(played, { rng });
      played = nextRound(played, 'h1', { rng });
      expect(played.phase).toBe('GAME_RESULTS');

      const reset = playAgain(played, 'h1');
      expect(reset.phase).toBe('LOBBY');
      expect(reset.players.find((p) => p.id === 'b1')?.isReady).toBe(true);
      expect(reset.players.find((p) => p.id === 'h2')?.isReady).toBe(false);
    });
  });
});

describe('A seated player leaving mid-round', () => {
  const rng = createSeededRng(7);

  function inCardSubmission(playerCount: number): GameState {
    let state = startGame(setupLobby(playerCount), 'p1', { rng });
    const teller = state.players.find((p) => p.id === state.storytellerId)!;
    state = submitClue(state, teller.id, teller.hand[0]!, 'Quiet tide', { rng });
    const other = state.players.find((p) => p.id !== state.storytellerId)!;
    const required = playerCount === 3 ? 2 : 1;
    return submitCards(state, other.id, other.hand.slice(0, required), { rng });
  }

  it('replays the round with the same storyteller and returns submitted cards when a guesser leaves', () => {
    const state = inCardSubmission(5);
    const teller = state.storytellerId!;
    const leaver = state.players.find((p) => p.id !== teller && !state.submissions[p.id])!;

    const next = removePlayer(state, leaver.id);

    expect(next.phase).toBe('CLUE_SUBMISSION');
    expect(next.storytellerId).toBe(teller);
    expect(next.roundNumber).toBe(state.roundNumber);
    expect(next.submissions).toEqual({});
    expect(next.players.every((p) => p.hand.length === 6)).toBe(true);
  });

  it('passes the story to the next seat when the storyteller leaves', () => {
    const state = inCardSubmission(4);
    const seats = state.players.map((p) => p.id);
    const tellerSeat = seats.indexOf(state.storytellerId!);

    const next = removePlayer(state, state.storytellerId!);

    expect(next.phase).toBe('CLUE_SUBMISSION');
    expect(next.storytellerId).toBe(seats[(tellerSeat + 1) % seats.length]);
  });

  it('ends the game when fewer than 3 players remain and clears aborted round fields', () => {
    let state = startGame(setupLobby(3, 60), 'p1', { rng });
    state = submitClue(state, 'p1', state.players[0]!.hand[0]!, 'Aborted clue', { rng });
    state = submitCards(state, 'p2', [state.players[1]!.hand[0]!, state.players[1]!.hand[1]!], {
      rng,
    });
    state = submitCards(state, 'p3', [state.players[2]!.hand[0]!, state.players[2]!.hand[1]!], {
      rng,
    });
    const p1Sub = state.revealedSubmissions.find((s) => s.isStoryteller)!;
    state = castVote(state, 'p2', p1Sub.submissionId);

    const next = removePlayer(state, 'p1');

    expect(next.phase).toBe('GAME_RESULTS');
    expect(next.gameEndReason).toBe('NOT_ENOUGH_PLAYERS');
    expect(next.storytellerId).toBeNull();
    expect(next.clue).toBeNull();
    expect(next.storytellerCardId).toBeNull();
    expect(next.submissions).toEqual({});
    expect(next.revealedSubmissions).toEqual([]);
    expect(next.votes).toEqual({});

    const p2View = getPlayerView(next, 'p2');
    expect(p2View.storytellerId).toBeNull();
    expect(p2View.clue).toBeNull();
    expect(p2View.revealedSubmissions).toEqual([]);
    expect(p2View.myVotedSubmissionId).toBeNull();
    expect(p2View.players.every((p) => !p.hasVoted && !p.hasSubmitted)).toBe(true);
  });

  it('tops hands up to 7 on 4->3 mid-round replay and ends with DECK_EXHAUSTED if impossible', () => {
    // Enough cards in deck: 24 dealt + 6 in deck -> topping up 3 remaining players draws 3 cards.
    const rngTopUp = createSeededRng(50);
    let state = startGame(setupLobby(4, 30, { winningScore: 50 }), 'p1', { rng: rngTopUp });
    expect(state.deck).toHaveLength(6);
    state = removePlayer(state, 'p4', { rng: rngTopUp, now: 5_000 });
    expect(state.phase).toBe('CLUE_SUBMISSION');
    expect(state.players.map((p) => p.hand.length)).toEqual([7, 7, 7]);
    expect(state.deck).toHaveLength(3);
    const totalCards =
      state.deck.length +
      state.discardPile.length +
      state.players.reduce((sum, p) => sum + p.hand.length, 0);
    expect(totalCards).toBe(30);

    // Not enough cards in deck (only 2 left, reshuffleDiscards false) -> DECK_EXHAUSTED with clean round fields.
    const rngExhaust = createSeededRng(51);
    let tight = startGame(setupLobby(4, 26, { winningScore: 50 }), 'p1', { rng: rngExhaust });
    tight = submitClue(tight, 'p1', tight.players[0]!.hand[0]!, 'Tight deck', { rng: rngExhaust });
    const ended = removePlayer(tight, 'p4', { rng: rngExhaust });
    expect(ended.phase).toBe('GAME_RESULTS');
    expect(ended.gameEndReason).toBe('DECK_EXHAUSTED');
    expect(ended.clue).toBeNull();
    expect(ended.storytellerId).toBeNull();
    expect(ended.storytellerCardId).toBeNull();
    expect(ended.submissions).toEqual({});

    // With reshuffleDiscards: true, discards from the departed player can cover the 3 cards.
    const reshuffled = removePlayer(tight, 'p4', {
      rng: rngExhaust,
      now: 9_000,
      reshuffleDiscards: true,
    });
    expect(reshuffled.phase).toBe('CLUE_SUBMISSION');
    expect(reshuffled.players.map((p) => p.hand.length)).toEqual([7, 7, 7]);
  });

  it('uses options.now for phaseDeadlineAt in removePlayer and kickPlayer', () => {
    const rngNow = createSeededRng(70);
    const state = startGame(setupLobby(4, 60), 'p1', { rng: rngNow, now: 1_000_000 });
    const expectedDeadline = 2_500_000 + state.settings.turnTimeoutSeconds * 1000;

    const afterRemove = removePlayer(state, 'p4', { rng: rngNow, now: 2_500_000 });
    expect(afterRemove.phaseDeadlineAt).toBe(expectedDeadline);

    const afterKick = kickPlayer(state, 'p1', 'p4', { rng: rngNow, now: 2_500_000 });
    expect(afterKick.phaseDeadlineAt).toBe(expectedDeadline);
  });
});

describe('Edge-Case Regression Tests', () => {
  function playRoundToResults(state: GameState, rng: RngFn): GameState {
    let s = handleTimeoutAction(state, { rng, now: 1000 });
    s = handleTimeoutAction(s, { rng, now: 2000 });
    s = handleTimeoutAction(s, { rng, now: 3000 });
    expect(s.phase).toBe('ROUND_RESULTS');
    return s;
  }

  it('leaving during ROUND_RESULTS never double-discards scored submissions', () => {
    const rng = createSeededRng(1);
    let state = startGame(setupLobby(4, 24, { winningScore: 50 }), 'p1', { rng });
    state = playRoundToResults(state, rng);
    expect(state.submissions).toEqual({});
    expect(state.discardPile).toHaveLength(4);

    // p4 had 5 cards left in hand; 4 already discarded + 5 from p4 = 9 unique cards.
    state = removePlayer(state, 'p4', { rng });
    expect(state.discardPile).toHaveLength(9);
    expect(new Set(state.discardPile).size).toBe(9);

    state = nextRound(state, 'p1', { rng, reshuffleDiscards: true });
    const allLive = [...state.players.flatMap((p) => p.hand), ...state.deck, ...state.discardPile];
    expect(allLive).toHaveLength(24);
    expect(new Set(allLive).size).toBe(24);
  });

  it('leaving during ROUND_RESULTS preserves clockwise storyteller rotation across single and multiple leaves', () => {
    const rng = createSeededRng(10);

    // Case A: storyteller (seat 0) leaves -> seat 1 (p2) tells next.
    let s1 = startGame(setupLobby(4, 80), 'p1', { rng });
    s1 = playRoundToResults(s1, rng);
    s1 = removePlayer(s1, 'p1');
    s1 = nextRound(s1, 'p2', { rng });
    expect(s1.storytellerId).toBe('p2');

    // Case B: player before storyteller leaves -> next player after storyteller tells next.
    let s2 = startGame(setupLobby(4, 80), 'p1', { rng });
    s2 = playRoundToResults(s2, rng);
    s2 = nextRound(s2, 'p1', { rng });
    expect(s2.storytellerId).toBe('p2');
    s2 = playRoundToResults(s2, rng);
    s2 = removePlayer(s2, 'p1');
    s2 = nextRound(s2, 'p2', { rng });
    expect(s2.storytellerId).toBe('p3');

    // Case C: last-seat storyteller leaves -> wraps to seat 0 (p1).
    let s3 = startGame(setupLobby(4, 80), 'p1', { rng });
    for (let r = 1; r <= 3; r += 1) {
      s3 = playRoundToResults(s3, rng);
      s3 = nextRound(s3, 'p1', { rng });
    }
    expect(s3.storytellerId).toBe('p4');
    s3 = playRoundToResults(s3, rng);
    s3 = removePlayer(s3, 'p4');
    s3 = nextRound(s3, 'p1', { rng });
    expect(s3.storytellerId).toBe('p1');

    // Case D: multiple leaves in ROUND_RESULTS (storyteller p1 and next seat p2 both leave -> p3 tells next).
    let s4 = startGame(setupLobby(5, 80), 'p1', { rng });
    s4 = playRoundToResults(s4, rng);
    s4 = removePlayer(s4, 'p1');
    s4 = removePlayer(s4, 'p2');
    s4 = nextRound(s4, 'p3', { rng });
    expect(s4.storytellerId).toBe('p3');
  });

  it('caps late-join spectators at maxPlayers and promotes spectators only up to maxPlayers', () => {
    const rng = createSeededRng(30);
    let state = setupLobby(4, 80, { maxPlayers: 4, allowLateJoin: true, maxRounds: 1 });
    state = startGame(state, 'p1', { rng });

    // Room is already at maxPlayers=4 -> late-join spectator rejected with ROOM_FULL.
    expect(() => addPlayer(state, { id: 's1', name: 'Spec1', avatar: 'cat' })).toThrowError(
      expect.objectContaining({ code: 'ROOM_FULL' }),
    );

    // Room with 3 seated + 1 spectator in maxPlayers=4: host lowers maxPlayers to 3 in GAME_RESULTS.
    let state2 = setupLobby(3, 80, { maxPlayers: 4, allowLateJoin: true, maxRounds: 1 });
    state2 = startGame(state2, 'p1', { rng });
    state2 = addPlayer(state2, { id: 's1', name: 'Spec1', avatar: 'cat' });
    expect(state2.players.find((p) => p.id === 's1')?.isSpectator).toBe(true);
    expect(() => addPlayer(state2, { id: 's2', name: 'Spec2', avatar: 'dog' })).toThrowError(
      expect.objectContaining({ code: 'ROOM_FULL' }),
    );

    state2 = playRoundToResults(state2, rng);
    state2 = nextRound(state2, 'p1', { rng });
    expect(state2.phase).toBe('GAME_RESULTS');

    state2 = updateRoomSettings(state2, 'p1', { maxPlayers: 3 });
    state2 = playAgain(state2, 'p1');
    expect(getActivePlayers(state2)).toHaveLength(3);
    expect(state2.players.find((p) => p.id === 's1')?.isSpectator).toBe(true);

    // startGame also respects maxPlayers and does not brick the room.
    const started = startGame(state2, 'p1', { rng });
    expect(started.phase).toBe('CLUE_SUBMISSION');
    expect(getActivePlayers(started)).toHaveLength(3);
    expect(started.players.find((p) => p.id === 's1')?.isSpectator).toBe(true);
  });

  it('checkGameEndCondition returns NOT_ENOUGH_PLAYERS for 1-2 active players instead of throwing', () => {
    const rng = createSeededRng(60);
    let state = startGame(setupLobby(3, 60), 'p1', { rng });
    state = removePlayer(state, 'p3');
    expect(getActivePlayers(state)).toHaveLength(2);
    expect(checkGameEndCondition(state)).toBe('NOT_ENOUGH_PLAYERS');

    state = removePlayer(state, 'p2');
    expect(getActivePlayers(state)).toHaveLength(1);
    expect(checkGameEndCondition(state)).toBe('NOT_ENOUGH_PLAYERS');
  });

  it('addPlayer promotes an incoming human to host when the room has no host', () => {
    let state = createGameState({
      roomId: 'r_hostless',
      roomCode: 'HOST01',
      host: { id: 'h1', name: 'Human1', avatar: 'fox' },
      deckCardIds: makeDeck(60),
    });
    state = addBot(state, 'h1', { id: 'b1', name: 'Bot1', avatar: 'owl' });
    state = addBot(state, 'h1', { id: 'b2', name: 'Bot2', avatar: 'cat' });
    state = removePlayer(state, 'h1');
    expect(state.players.some((p) => p.isHost)).toBe(false);

    state = addPlayer(state, { id: 'h2', name: 'Human2', avatar: 'moon' });
    const h2 = state.players.find((p) => p.id === 'h2');
    expect(h2?.isHost).toBe(true);
    expect(h2?.isReady).toBe(true);
    expect(state.players.filter((p) => p.isHost)).toHaveLength(1);
  });

  it('validates settings in both createGameState and updateRoomSettings', () => {
    const invalidCases: Array<Partial<GameState['settings']>> = [
      { maxPlayers: 2 },
      { maxPlayers: 13 },
      { maxPlayers: 4.5 },
      { maxPlayers: Number.NaN },
      { winningScore: 0 },
      { winningScore: -5 },
      { winningScore: 10.5 },
      { maxRounds: 0 },
      { maxRounds: -1 },
      { maxRounds: 2.5 },
      { turnTimeoutSeconds: 0 },
      { turnTimeoutSeconds: -10 },
      { turnTimeoutSeconds: Number.NaN },
      { turnTimeoutSeconds: Number.POSITIVE_INFINITY },
    ];

    const lobby = setupLobby(3);
    for (const bad of invalidCases) {
      expect(() =>
        createGameState({
          roomId: 'r_bad',
          roomCode: 'BAD001',
          host: { id: 'p1', name: 'P1', avatar: 'fox' },
          settings: bad,
          deckCardIds: makeDeck(60),
        }),
      ).toThrowError(expect.objectContaining({ code: 'INVALID_SETTINGS' }));

      expect(() => updateRoomSettings(lobby, 'p1', bad)).toThrowError(
        expect.objectContaining({ code: 'INVALID_SETTINGS' }),
      );
    }
  });
});

describe('Premium room size', () => {
  const base = { roomId: 'room_1', roomCode: 'LICK42', deckCardIds: makeDeck(120) };

  it('lets free and premium hosts open full tables and shows the premium flag', () => {
    const free = createGameState({ ...base, host: { id: 'p1', name: 'Free', avatar: 'fox' } });
    expect(updateRoomSettings(free, 'p1', { maxPlayers: 12 }).settings.maxPlayers).toBe(12);

    const premium = createGameState({
      ...base,
      host: { id: 'p1', name: 'Gold', avatar: 'fox', isPremium: true },
      settings: { maxPlayers: 12 },
    });
    expect(premium.settings.maxPlayers).toBe(12);
    expect(getPlayerView(premium, 'p1').players[0].isPremium).toBe(true);
  });
});

describe('Card decks', () => {
  const catalog = [...makeDeck(60), ...Array.from({ length: 60 }, (_, i) => `clay_${String(i + 1).padStart(3, '0')}`)];
  const base = { roomId: 'room_1', roomCode: 'LICK42', host: { id: 'p1', name: 'Host', avatar: 'fox' } };

  it('deals only from the chosen deck, and switching deck in the lobby swaps the draw pile', () => {
    let state = createGameState({ ...base, deckCardIds: catalog, settings: { deck: 'claydreams' } });
    expect(state.deck.every((id) => id.startsWith('clay_'))).toBe(true);
    for (const id of ['p2', 'p3', 'p4']) state = addPlayer(state, { id, name: id, avatar: 'owl' });

    const clay = startGame(state, 'p1', { rng: createSeededRng(), now: 0 });
    expect(clay.players.every((p) => p.hand.every((id) => id.startsWith('clay_')))).toBe(true);

    const classic = updateRoomSettings(state, 'p1', { deck: 'classic' });
    expect(classic.deck.every((id) => id.startsWith('card_'))).toBe(true);
    const started = startGame(classic, 'p1', { rng: createSeededRng(), now: 0 });
    expect(started.players.every((p) => p.hand.every((id) => id.startsWith('card_')))).toBe(true);
  });
});

describe('Game modes', () => {
  function playRound(state: GameState, rng: RngFn): GameState {
    let s = handleTimeoutAction(state, { rng, now: 1000 });
    s = handleTimeoutAction(s, { rng, now: 2000 });
    return handleTimeoutAction(s, { rng, now: 3000 });
  }

  it('Blitz uses 20-second turns regardless of turnTimeoutSeconds', () => {
    const state = startGame(setupLobby(4, 120, { blitz: true, turnTimeoutSeconds: 90 }), 'p1', {
      rng: createSeededRng(),
      now: 0,
    });
    expect(state.phaseDeadlineAt).toBe(20_000);
  });

  it('Teams of 2 needs an even player count of at least 4', () => {
    expect(() => startGame(setupLobby(5, 120, { teams: true }), 'p1')).toThrow(
      expect.objectContaining({ code: 'INVALID_PLAYER_COUNT' }),
    );
    expect(() => startGame(setupLobby(3, 120, { teams: true }), 'p1')).toThrow(
      expect.objectContaining({ code: 'INVALID_PLAYER_COUNT' }),
    );
  });

  it('pairs every player once, sums partner points and lets the top team win', () => {
    const rng = createSeededRng(7);
    let state = startGame(setupLobby(6, 120, { teams: true, winningScore: 5 }), 'p1', { rng });
    expect(state.teams).toHaveLength(3);
    expect(state.teams.flatMap((t) => t.playerIds).sort()).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);

    while (state.phase !== 'GAME_RESULTS') {
      state = playRound(state, rng);
      for (const team of state.teams) {
        const sum = team.playerIds.reduce((n, id) => n + state.players.find((p) => p.id === id)!.score, 0);
        expect(team.score).toBe(sum);
      }
      state = nextRound(state, 'p1', { rng, reshuffleDiscards: true });
    }

    const best = Math.max(...state.teams.map((t) => t.score));
    expect(best).toBeGreaterThanOrEqual(5);
    expect(state.winnerIds.sort()).toEqual(
      state.teams.filter((t) => t.score === best).flatMap((t) => t.playerIds).sort(),
    );
    expect(getPlayerView(state, 'p2').teams).toEqual(state.teams);

    state = playAgain(state, 'p1');
    expect(state.teams).toEqual([]);
  });
});

describe('Spectator mode (watchers)', () => {
  it('allows watchers to join any phase regardless of allowLateJoin or maxPlayers, caps at MAX_SPECTATORS, and keeps seats intact', () => {
    const rng = createSeededRng(101);
    let state = setupLobby(3, 120, { maxPlayers: 3, allowLateJoin: false, maxRounds: 2 });

    // Watcher can join a full lobby without blocking seated cap or shifting seatIndex.
    state = addPlayer(state, { id: 'w1', name: 'Watcher 1', avatar: 'owl', asSpectator: true });
    expect(getActivePlayers(state)).toHaveLength(3);
    expect(getWatchers(state)).toHaveLength(1);
    const w1 = state.players.find((p) => p.id === 'w1')!;
    expect(isWatcher(w1)).toBe(true);
    expect(isSeated(w1)).toBe(false);
    expect(isPendingSeat(w1)).toBe(false);
    expect(w1.seatIndex).toBe(-1);
    expect(getActivePlayers(state).map((p) => p.seatIndex)).toEqual([0, 1, 2]);
    expect(getPublicRoomSummary(state)).toMatchObject({ playerCount: 3, watcherCount: 1 });

    // Start game: watcher is NOT promoted, NOT dealt cards, NOT storyteller.
    state = startGame(state, 'p1', { rng, now: 1000 });
    expect(getActivePlayers(state)).toHaveLength(3);
    expect(state.players.find((p) => p.id === 'w1')!.hand).toEqual([]);
    expect(state.storytellerId).not.toBe('w1');

    // Second watcher joins mid-game even though allowLateJoin=false and maxPlayers=3 is full.
    state = addPlayer(state, { id: 'w2', name: 'Watcher 2', avatar: 'cat', asSpectator: true });
    expect(getWatchers(state)).toHaveLength(2);
    expect(getPublicRoomSummary(state)).toMatchObject({ playerCount: 3, watcherCount: 2 });

    // Sanitized view hides hands and private submissions; view-key contract is preserved.
    const watcherView = getPlayerView(state, 'w2');
    expect(watcherView.myHand).toEqual([]);
    expect(watcherView.revealedSubmissions).toEqual([]);
    expect(watcherView.storytellerCardId).toBeNull();
    expect(watcherView.isHost).toBe(false);
    expect(watcherView.isStoryteller).toBe(false);

    // Fill watcher capacity up to MAX_SPECTATORS and reject beyond it.
    for (let i = 3; i <= MAX_SPECTATORS; i++) {
      state = addPlayer(state, { id: `w${i}`, name: `Watcher ${i}`, avatar: 'fox', asSpectator: true });
    }
    expect(getWatchers(state)).toHaveLength(MAX_SPECTATORS);
    expect(() =>
      addPlayer(state, { id: 'w_overflow', name: 'Too Many', avatar: 'fox', asSpectator: true }),
    ).toThrowError(expect.objectContaining({ code: 'SPECTATORS_FULL' }));
  });

  it('excludes watchers from minPlayers, teams, storyteller rotation, AFK timeouts, actions, and playAgain promotion', () => {
    const rng = createSeededRng(202);
    let state = setupLobby(2, 120, { teams: true, maxPlayers: 4, maxRounds: 2 });
    state = addPlayer(state, { id: 'w1', name: 'Watcher', avatar: 'cat', asSpectator: true });
    // Still only 2 seated players -> remains WAITING_FOR_PLAYERS.
    expect(state.phase).toBe('WAITING_FOR_PLAYERS');

    // Add 2 more seated players so teams (4) can form despite 1 watcher present.
    state = addPlayer(state, { id: 'p3', name: 'P3', avatar: 'moon' });
    state = addPlayer(state, { id: 'p4', name: 'P4', avatar: 'star' });
    expect(state.phase).toBe('LOBBY');
    expect(() => setPlayerReady(state, 'w1', true)).toThrowError(
      expect.objectContaining({ code: 'SPECTATOR_CANNOT_ACT' }),
    );

    state = startGame(state, 'p1', { rng, now: 1000 });
    expect(state.teams).toHaveLength(2);
    expect(state.teams.flatMap((t) => t.playerIds)).not.toContain('w1');

    // Play through 2 full rounds via timeouts; watcher never acts, never tells, never scores.
    const storytellers = new Set<string>();
    for (let r = 0; r < 2; r++) {
      storytellers.add(state.storytellerId!);
      // Watcher cannot submit clue.
      expect(() => submitClue(state, 'w1', 'card_001', 'nope')).toThrowError(
        expect.objectContaining({ code: 'NOT_STORYTELLER' }),
      );
      state = handleTimeoutAction(state, { rng, now: 2000 + r * 1000 });
      expect(state.phase).toBe('CARD_SUBMISSION');
      // View-key contract: watcher gets storytellerCardId ONLY with includeStorytellerCard.
      expect(getPlayerView(state, 'w1').storytellerCardId).toBeNull();
      expect(getPlayerView(state, 'w1', { includeStorytellerCard: true }).storytellerCardId).toBe(
        state.storytellerCardId,
      );
      // Watcher cannot submit decoy cards.
      expect(() => submitCards(state, 'w1', ['card_001'])).toThrowError(
        expect.objectContaining({ code: 'SPECTATOR_CANNOT_ACT' }),
      );

      state = handleTimeoutAction(state, { rng, now: 3000 + r * 1000 });
      expect(state.phase).toBe('VOTING');
      // Watcher sees anonymous revealed cards during VOTING, and cannot vote.
      const voteView = getPlayerView(state, 'w1');
      expect(voteView.revealedSubmissions).toHaveLength(4);
      expect(voteView.revealedSubmissions.every((s) => s.ownerId === undefined)).toBe(true);
      expect(() => castVote(state, 'w1', voteView.revealedSubmissions[0]!.submissionId)).toThrowError(
        expect.objectContaining({ code: 'SPECTATOR_CANNOT_ACT' }),
      );

      state = handleTimeoutAction(state, { rng, now: 4000 + r * 1000 });
      expect(state.phase).toBe('ROUND_RESULTS');
      expect(state.lastRoundSummary!.scoreBreakdowns.some((b) => b.playerId === 'w1')).toBe(false);

      state = nextRound(state, 'p1', { rng, now: 5000 + r * 1000 });
    }

    expect(state.phase).toBe('GAME_RESULTS');
    expect(storytellers.has('w1')).toBe(false);
    expect(state.winnerIds).not.toContain('w1');

    // Play again: late-joiners promote, watchers NEVER promote.
    state = playAgain(state, 'p1');
    expect(state.phase).toBe('LOBBY');
    expect(isWatcher(state.players.find((p) => p.id === 'w1'))).toBe(true);
    expect(getActivePlayers(state)).toHaveLength(4);
  });

  it('does not disrupt an active round when a watcher leaves and never promotes a watcher to host', () => {
    const rng = createSeededRng(303);
    let state = setupLobby(3, 120, { allowLateJoin: true });
    state = addPlayer(state, { id: 'w1', name: 'Watcher', avatar: 'owl', asSpectator: true });
    state = startGame(state, 'p1', { rng, now: 1000 });
    const storyteller = state.storytellerId!;
    const card = state.players.find((p) => p.id === storyteller)!.hand[0]!;
    state = submitClue(state, storyteller, card, 'A quiet moon', { now: 2000 });
    expect(state.phase).toBe('CARD_SUBMISSION');

    // Removing a watcher mid-round keeps the round and clue untouched.
    const afterWatcherLeave = removePlayer(state, 'w1', { now: 3000 });
    expect(afterWatcherLeave.phase).toBe('CARD_SUBMISSION');
    expect(afterWatcherLeave.clue).toBe('A quiet moon');
    expect(afterWatcherLeave.storytellerId).toBe(storyteller);

    // Host leaves when only bots + watcher remain -> watcher MUST NOT become host.
    let solo = createGameState({
      roomId: 'r_solo',
      roomCode: 'SOLO01',
      host: { id: 'h1', name: 'Host', avatar: 'fox' },
      deckCardIds: makeDeck(60),
    });
    solo = addBot(solo, 'h1', { id: 'b1', name: 'Bot1', avatar: 'owl' });
    solo = addPlayer(solo, { id: 'w1', name: 'Watcher', avatar: 'cat', asSpectator: true });
    solo = removePlayer(solo, 'h1');
    expect(solo.players.find((p) => p.id === 'w1')?.isHost).toBe(false);
    expect(solo.players.some((p) => p.isHost)).toBe(false);
  });

  it('supports lobby switching between seated and watching with host transfer and capacity checks', () => {
    const rng = createSeededRng(404);
    let state = setupLobby(3, 120, { maxPlayers: 3 });
    expect(state.phase).toBe('LOBBY');

    // Non-host seated player switches to watching -> drops below MIN_PLAYERS -> WAITING_FOR_PLAYERS.
    state = setPlayerWatcher(state, 'p2', true);
    expect(state.phase).toBe('WAITING_FOR_PLAYERS');
    expect(isWatcher(state.players.find((p) => p.id === 'p2'))).toBe(true);
    expect(getActivePlayers(state).map((p) => p.id)).toEqual(['p1', 'p3']);

    // Host switches to watching -> host transfers to seated human p3.
    state = setPlayerWatcher(state, 'p1', true);
    expect(isWatcher(state.players.find((p) => p.id === 'p1'))).toBe(true);
    expect(state.players.find((p) => p.id === 'p1')?.isHost).toBe(false);
    expect(state.players.find((p) => p.id === 'p3')?.isHost).toBe(true);

    // Now p3 is the only seated human -> cannot switch to watching.
    expect(() => setPlayerWatcher(state, 'p3', true)).toThrowError(
      expect.objectContaining({ code: 'HOST_CANNOT_WATCH' }),
    );

    // Watchers take seats back -> returns to LOBBY.
    state = setPlayerWatcher(state, 'p1', false);
    state = setPlayerWatcher(state, 'p2', false);
    expect(state.phase).toBe('LOBBY');
    expect(getActivePlayers(state)).toHaveLength(3);

    // Another watcher cannot take a seat when maxPlayers is full.
    state = addPlayer(state, { id: 'w1', name: 'Watcher', avatar: 'star', asSpectator: true });
    expect(() => setPlayerWatcher(state, 'w1', false)).toThrowError(
      expect.objectContaining({ code: 'ROOM_FULL' }),
    );

    // Mid-game switching is rejected.
    state = startGame(state, 'p3', { rng, now: 1000 });
    expect(() => setPlayerWatcher(state, 'p1', true)).toThrowError(
      expect.objectContaining({ code: 'INVALID_PHASE' }),
    );
    expect(() => setPlayerWatcher(state, 'w1', false)).toThrowError(
      expect.objectContaining({ code: 'INVALID_PHASE' }),
    );
  });

  it('keeps late-join-until-next-game behavior unchanged alongside permanent watchers', () => {
    const rng = createSeededRng(505);
    let state = setupLobby(3, 120, { maxPlayers: 4, allowLateJoin: true, maxRounds: 1 });
    state = addPlayer(state, { id: 'w1', name: 'Watcher', avatar: 'owl', asSpectator: true });
    state = startGame(state, 'p1', { rng, now: 1000 });

    // Normal late-joiner takes the 4th seat as pending spectator even with w1 watching.
    state = addPlayer(state, { id: 'late1', name: 'Late Joiner', avatar: 'cat' });
    const late1 = state.players.find((p) => p.id === 'late1')!;
    expect(isPendingSeat(late1)).toBe(true);
    expect(isWatcher(late1)).toBe(false);

    // Finish game and playAgain -> late1 is promoted to seated, w1 stays a watcher.
    state = handleTimeoutAction(state, { rng, now: 2000 });
    state = handleTimeoutAction(state, { rng, now: 3000 });
    state = handleTimeoutAction(state, { rng, now: 4000 });
    state = nextRound(state, 'p1', { rng, now: 5000 });
    expect(state.phase).toBe('GAME_RESULTS');

    state = playAgain(state, 'p1');
    expect(isSeated(state.players.find((p) => p.id === 'late1'))).toBe(true);
    expect(isWatcher(state.players.find((p) => p.id === 'w1'))).toBe(true);
    expect(getActivePlayers(state)).toHaveLength(4);
  });

  it('endGame transitions active phases to GAME_RESULTS with MANUAL reason and rejects lobby/results', () => {
    const rng = createSeededRng(606);
    const lobby = setupLobby(3, 120);
    expect(() => endGame(lobby)).toThrowError(expect.objectContaining({ code: 'INVALID_PHASE' }));

    let state = startGame(lobby, 'p1', { rng, now: 1000 });
    const storyteller = state.storytellerId!;
    const card = state.players.find((p) => p.id === storyteller)!.hand[0]!;
    state = submitClue(state, storyteller, card, 'Distant harbor', { now: 2000 });
    expect(state.phase).toBe('CARD_SUBMISSION');

    const ended = endGame(state);
    expect(ended.phase).toBe('GAME_RESULTS');
    expect(ended.gameEndReason).toBe('MANUAL');
    expect(ended.phaseDeadlineAt).toBeNull();
    expect(ended.storytellerId).toBeNull();
    expect(ended.winnerIds).toEqual(['p1', 'p2', 'p3']);

    expect(() => endGame(ended)).toThrowError(expect.objectContaining({ code: 'INVALID_PHASE' }));
    expect(playAgain(ended, 'p1').phase).toBe('LOBBY');
  });

  it('sets isDev only for the viewer and builds DevRoomSummary from PublicRoomSummary', () => {
    const state = setupLobby(3, 120, { visibility: 'private', roomName: 'Secret Table' });
    const normalView = getPlayerView(state, 'p1');
    const devView = getPlayerView(state, 'p2', { isDev: true });

    expect(normalView.isDev).toBe(false);
    expect(devView.isDev).toBe(true);
    expect(devView.players.every((p) => !('isDev' in p))).toBe(true);

    expect(getDevRoomSummary(state)).toEqual({
      ...getPublicRoomSummary(state),
      visibility: 'private',
      playerNames: ['Player 1', 'Player 2', 'Player 3'],
    });
  });
});
