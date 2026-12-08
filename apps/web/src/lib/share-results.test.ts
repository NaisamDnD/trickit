import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ROOM_SETTINGS,
  type PlayerPublicState,
  type RoundSummary,
  type ScoringOutcome,
} from '@trickit/shared';
import { buildShareResultsModel, pickBestClue } from './share-results-model';
import {
  canShareResults,
  copyResultsImage,
  prepareShareResults,
  shareResults,
} from './share-results';
import { makePlayer } from './test-fixtures';

function makeRound(
  roundNumber: number,
  outcome: ScoringOutcome,
  overrides: Partial<RoundSummary> = {},
): RoundSummary {
  return {
    roundNumber,
    storytellerId: 'p1',
    clue: `Clue for round ${roundNumber}`,
    storytellerSubmissionId: `sub_${roundNumber}`,
    storytellerCardId: `card_${String(roundNumber).padStart(3, '0')}`,
    outcome,
    revealedSubmissions: [],
    scoreBreakdowns: [],
    ...overrides,
  };
}

describe('pickBestClue', () => {
  it('returns null when roundHistory is empty', () => {
    expect(pickBestClue([])).toBeNull();
  });

  it('picks the most recent SOME_GUESSED round when multiple sweet-spot rounds exist', () => {
    const history: RoundSummary[] = [
      makeRound(1, 'SOME_GUESSED', { clue: 'First sweet spot', storytellerId: 'p1' }),
      makeRound(2, 'ALL_GUESSED', { clue: 'Too obvious', storytellerId: 'p2' }),
      makeRound(3, 'SOME_GUESSED', { clue: 'Latest sweet spot', storytellerId: 'p3' }),
      makeRound(4, 'NONE_GUESSED', { clue: 'Too cryptic', storytellerId: 'p1' }),
    ];

    const best = pickBestClue(history);
    expect(best?.roundNumber).toBe(3);
    expect(best?.clue).toBe('Latest sweet spot');
    expect(best?.storytellerId).toBe('p3');
  });

  it('falls back to the last round when no round had SOME_GUESSED', () => {
    const history: RoundSummary[] = [
      makeRound(1, 'ALL_GUESSED', { clue: 'Opening clue' }),
      makeRound(2, 'NONE_GUESSED', { clue: 'Final riddle', storytellerId: 'p2' }),
    ];

    const best = pickBestClue(history);
    expect(best?.roundNumber).toBe(2);
    expect(best?.clue).toBe('Final riddle');
  });
});

describe('buildShareResultsModel', () => {
  it('caps standings at top 6 non-spectator players, resolves ties, and picks best clue storyteller', () => {
    const players: PlayerPublicState[] = [
      makePlayer({ id: 'p1', name: 'Alice', score: 31, seatIndex: 0 }),
      makePlayer({ id: 'p2', name: 'Bob', score: 31, seatIndex: 1 }),
      makePlayer({ id: 'p3', name: 'Clara', score: 26, seatIndex: 2 }),
      makePlayer({ id: 'p4', name: 'Dorian', score: 22, seatIndex: 3 }),
      makePlayer({ id: 'p5', name: 'Elena', score: 19, seatIndex: 4 }),
      makePlayer({ id: 'p6', name: 'Felix', score: 15, seatIndex: 5 }),
      makePlayer({ id: 'p7', name: 'Greta', score: 12, seatIndex: 6 }),
      makePlayer({ id: 'spec', name: 'Watcher', score: 99, seatIndex: 7, isSpectator: true }),
    ];

    const history: RoundSummary[] = [
      makeRound(1, 'SOME_GUESSED', {
        storytellerId: 'p3',
        clue: 'Lanterns drifting over quiet glass',
        storytellerCardId: 'card_042',
      }),
      makeRound(2, 'ALL_GUESSED', {
        storytellerId: 'p1',
        clue: 'Moonlight',
        storytellerCardId: 'card_010',
      }),
    ];

    const model = buildShareResultsModel({
      roomName: '  Moonlit Salon  ',
      players,
      winnerIds: ['p1', 'p2'],
      roundHistory: history,
    });

    expect(model.roomName).toBe('Moonlit Salon');
    expect(model.totalPlayers).toBe(7);
    expect(model.winners.map((w) => `${w.name}:${w.score}`)).toEqual(['Alice:31', 'Bob:31']);
    expect(model.standings).toHaveLength(6);
    expect(model.standings.map((s) => `${s.rank}.${s.name}`)).toEqual([
      '1.Alice',
      '1.Bob',
      '3.Clara',
      '4.Dorian',
      '5.Elena',
      '6.Felix',
    ]);
    expect(model.bestClue).toEqual({
      roundNumber: 1,
      clue: 'Lanterns drifting over quiet glass',
      storytellerId: 'p3',
      storytellerName: 'Clara',
      storytellerCardId: 'card_042',
      isSweetSpot: true,
    });
  });

  it('handles missing storyteller and empty room name gracefully', () => {
    const players: PlayerPublicState[] = [
      makePlayer({ id: 'p1', name: 'Alice', score: 30, seatIndex: 0 }),
    ];

    const model = buildShareResultsModel({
      roomName: '   ',
      players,
      winnerIds: [],
      roundHistory: [makeRound(1, 'NONE_GUESSED', { storytellerId: 'departed', clue: 'Echoes' })],
    });

    expect(model.roomName).toBe(DEFAULT_ROOM_SETTINGS.roomName);
    expect(model.winners.map((w) => w.name)).toEqual(['Alice']);
    expect(model.bestClue?.storytellerName).toBe('Storyteller');
    expect(model.bestClue?.isSweetSpot).toBe(false);
  });
});

describe('sharing the results card', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const sampleInput = {
    roomName: 'Moonlit Salon',
    players: [makePlayer({ id: 'p1', name: 'Alice', score: 30, seatIndex: 0 })],
    winnerIds: ['p1'],
    roundHistory: [],
  };
  const prepare = () =>
    prepareShareResults(sampleInput, async () => new Blob(['png'], { type: 'image/png' }));

  it('opens the share sheet straight away, while the click still counts as a user gesture', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { canShare: () => true, share });
    const prepared = await prepare();

    expect(canShareResults(prepared)).toBe(true);
    const pending = shareResults(prepared);

    expect(share).toHaveBeenCalledWith({
      files: [prepared.file],
      title: 'Trick It — Moonlit Salon',
      text: expect.stringContaining('Alice won in Moonlit Salon with 30 pts!'),
    });
    await expect(pending).resolves.toBe('shared');
  });

  it('treats a dismissed share sheet as cancelled and a refused one as a failure', async () => {
    const abortErr = Object.assign(new Error('User dismissed'), { name: 'AbortError' });
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(abortErr) });
    await expect(shareResults(await prepare())).resolves.toBe('cancelled');

    const refused = Object.assign(new Error('Share target blocked'), { name: 'NotAllowedError' });
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(refused) });
    await expect(shareResults(await prepare())).rejects.toBe(refused);
  });

  it('offers no share sheet when the browser cannot share files', async () => {
    vi.stubGlobal('navigator', {});
    expect(canShareResults(await prepare())).toBe(false);
  });

  it('copies the PNG to the clipboard', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { write } });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly items: Record<string, Blob>) {}
      },
    );
    const prepared = await prepare();

    await copyResultsImage(prepared);

    expect(write.mock.calls[0]![0][0].items).toEqual({ 'image/png': prepared.file });
  });
});
