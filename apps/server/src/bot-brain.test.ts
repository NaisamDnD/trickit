import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import {
  BOT_SYSTEM_PROMPT,
  BotBrain,
  HEURISTIC_CLUE_TEMPLATE_COUNT,
  VOTE_MISREAD_CHANCE_BY_DIFFICULTY,
  chooseClueHeuristic,
  chooseDecoysHeuristic,
  chooseVoteHeuristic,
  createGeminiClient,
  lightStem,
  scoreCardAgainstClue,
  type BotAnthropicClient,
} from './bot-brain.js';
import { computeStaggeredBotDelaysMs } from './bots.js';
import { loadCardDescriptions, type CardDescriptionsCatalog } from './cards.js';
import {
  DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM,
  DEFAULT_BOT_AI_MODEL,
  DEFAULT_BOT_CLUE_DELAY_MAX_MS,
  DEFAULT_BOT_CLUE_DELAY_MIN_MS,
  DEFAULT_BOT_DEADLINE_BUFFER_MS,
  DEFAULT_BOT_DECOY_DELAY_MAX_MS,
  DEFAULT_BOT_DECOY_DELAY_MIN_MS,
  DEFAULT_BOT_VOTE_DELAY_MAX_MS,
  DEFAULT_BOT_VOTE_DELAY_MIN_MS,
  loadConfig,
} from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const FIXTURE_PATH = resolve(__dirname, '__fixtures__', 'descriptions.fixture.json');

function loadFixtureDescriptions(): CardDescriptionsCatalog {
  const catalog = loadCardDescriptions(undefined, FIXTURE_PATH);
  if (!catalog) {
    throw new Error(`Expected fixture descriptions at ${FIXTURE_PATH}`);
  }
  return catalog;
}

const ALL_FIXTURE_IDS = [
  'card_001',
  'card_002',
  'card_003',
  'card_004',
  'card_005',
  'card_006',
  'card_007',
  'card_008',
  'card_009',
  'card_010',
] as const;

// rng above the misread chance: the voter always takes its best match.
const noMisread = () => 0.99;

describe('loadCardDescriptions', () => {
  it('loads and validates the fixture descriptions catalog', () => {
    const catalog = loadFixtureDescriptions();
    expect(Object.keys(catalog)).toHaveLength(10);
    expect(catalog.card_001?.mood).toBe('wistful timeless stillness');
    expect(catalog.card_002?.themes).toContain('voyage');
  });

  it('tolerates a missing descriptions file by returning null', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'lickit-missing-desc-'));
    try {
      const fakeManifest = join(tempDir, 'manifest.json');
      writeFileSync(fakeManifest, '{}', 'utf8');
      expect(loadCardDescriptions(fakeManifest)).toBeNull();
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('tolerates a malformed descriptions file by warning and returning null', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'lickit-bad-desc-'));
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const badFile = join(tempDir, 'descriptions.json');
      writeFileSync(badFile, '{ not valid json', 'utf8');
      expect(loadCardDescriptions(undefined, badFile)).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
    } finally {
      warnSpy.mockRestore();
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('BotBrain heuristic decisions', () => {
  const descriptions = loadFixtureDescriptions();

  it('performs light stemming consistently across common word forms', () => {
    expect(lightStem('memories')).toBe(lightStem('memory'));
    expect(lightStem('deceptions')).toBe(lightStem('deception'));
    expect(lightStem('lanterns')).toBe(lightStem('lantern'));
    expect(lightStem('dreaming')).toBe(lightStem('dream'));
  });

  it('picks the decoy whose themes match the clue (1-card and 2-card modes)', () => {
    const hand = ['card_001', 'card_003', 'card_005', 'card_007', 'card_009', 'card_010'];

    const timeDecoy = chooseDecoysHeuristic(
      hand,
      'Echoes of fleeting time and nostalgia',
      1,
      descriptions,
    );
    expect(timeDecoy).toEqual(['card_001']);

    const romanceDecoy = chooseDecoysHeuristic(
      hand,
      'A fragile temptation of secret love',
      1,
      descriptions,
    );
    expect(romanceDecoy).toEqual(['card_003']);

    // 3-player mode asks for 2 distinct decoys: combine themes from card_005 & card_009
    const twoDecoys = chooseDecoysHeuristic(
      hand,
      'Hidden identity in sorrow, yet resilience and rebirth',
      2,
      descriptions,
    );
    expect(twoDecoys).toHaveLength(2);
    expect(new Set(twoDecoys).size).toBe(2);
    expect(twoDecoys).toEqual(expect.arrayContaining(['card_005', 'card_009']));
    for (const id of twoDecoys) {
      expect(hand).toContain(id);
    }
  });

  it('votes for the best-matching card among eligible candidates', () => {
    const candidates = ['card_002', 'card_004', 'card_006', 'card_008'];

    expect(
      chooseVoteHeuristic(candidates, 'Boundless imagination and escapism in the clouds', descriptions, noMisread),
    ).toBe('card_006');

    expect(
      chooseVoteHeuristic(candidates, 'Solitude on an endless midnight voyage', descriptions, noMisread),
    ).toBe('card_002');

    expect(
      chooseVoteHeuristic(candidates, 'Haunting past and faded joy at dusk', descriptions, noMisread),
    ).toBe('card_008');

    expect(
      scoreCardAgainstClue(descriptions.card_004!, 'Childhood wonder at a new threshold'),
    ).toBeGreaterThan(
      scoreCardAgainstClue(descriptions.card_008!, 'Childhood wonder at a new threshold'),
    );
  });

  it('never returns card IDs outside the allowed hand or candidate set', () => {
    const allowedHand = ['card_002', 'card_004', 'card_009'];
    const allowedCandidates = ['card_001', 'card_005', 'card_007'];

    for (let i = 0; i < 25; i += 1) {
      const clueChoice = chooseClueHeuristic(allowedHand, descriptions, []);
      expect(allowedHand).toContain(clueChoice.cardId);
      expect(clueChoice.clue.trim().length).toBeGreaterThan(0);
      expect(clueChoice.clue.length).toBeLessThanOrEqual(140);

      const decoys = chooseDecoysHeuristic(allowedHand, 'Unrelated abstract prompt', 2, descriptions);
      expect(decoys).toHaveLength(2);
      expect(new Set(decoys).size).toBe(2);
      for (const id of decoys) {
        expect(allowedHand).toContain(id);
      }

      const vote = chooseVoteHeuristic(allowedCandidates, 'Another abstract prompt', descriptions);
      expect(allowedCandidates).toContain(vote);
    }
  });

  it('never repeats a clue already used in the room across many rounds', () => {
    const usedClues: string[] = [];
    const seenNormalized = new Set<string>();
    const smallHand = ['card_001', 'card_002'];

    // Run 40 rounds on just 2 cards to exhaust templates and verify uniqueness holds throughout
    for (let round = 0; round < 40; round += 1) {
      const choice = chooseClueHeuristic(smallHand, descriptions, usedClues);
      const normalized = choice.clue.trim().toLowerCase();
      expect(smallHand).toContain(choice.cardId);
      expect(normalized.length).toBeGreaterThan(0);
      expect(seenNormalized.has(normalized)).toBe(false);
      seenNormalized.add(normalized);
      usedClues.push(choice.clue);
    }
  });

  it('falls back cleanly to random play when descriptions are missing and still avoids duplicate clues', () => {
    const hand = [...ALL_FIXTURE_IDS.slice(0, 6)];
    const usedClues: string[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < 30; i += 1) {
      const clueChoice = chooseClueHeuristic(hand, null, usedClues);
      expect(hand).toContain(clueChoice.cardId);
      const key = clueChoice.clue.trim().toLowerCase();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      usedClues.push(clueChoice.clue);
    }

    const decoys = chooseDecoysHeuristic(hand, 'Anything', 2, null);
    expect(decoys).toHaveLength(2);
    expect(new Set(decoys).size).toBe(2);
    for (const id of decoys) {
      expect(hand).toContain(id);
    }

    const vote = chooseVoteHeuristic(hand.slice(0, 3), 'Anything', null);
    expect(hand.slice(0, 3)).toContain(vote);
  });

  it('has at least 150 varied heuristic clue templates and links clues to the chosen card', () => {
    expect(HEURISTIC_CLUE_TEMPLATE_COUNT).toBeGreaterThanOrEqual(150);

    const realDescriptionsPath = resolve(__dirname, '..', '..', '..', 'assets', 'cards', 'descriptions.json');
    const realCatalog = loadCardDescriptions(undefined, realDescriptionsPath);
    expect(realCatalog).not.toBeNull();
    if (!realCatalog) return;

    const allCardIds = Object.keys(realCatalog);
    const usedClues: string[] = [];
    const seen = new Set<string>();
    let foundByVoter = 0;

    let seed = 1337;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    for (let i = 0; i < 40; i += 1) {
      const start = (i * 5) % (allCardIds.length - 6);
      const hand = allCardIds.slice(start, start + 6);
      const choice = chooseClueHeuristic(hand, realCatalog, usedClues, seededRng);
      expect(hand).toContain(choice.cardId);
      expect(choice.clue.length).toBeGreaterThan(0);
      expect(choice.clue.length).toBeLessThanOrEqual(140);
      const key = choice.clue.toLowerCase();
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      usedClues.push(choice.clue);

      const chosenDesc = realCatalog[choice.cardId]!;
      expect(scoreCardAgainstClue(chosenDesc, choice.clue)).toBeGreaterThan(0);

      const decoys = allCardIds.filter((id) => id !== choice.cardId).slice(i * 3, i * 3 + 3);
      const voted = chooseVoteHeuristic([choice.cardId, ...decoys], choice.clue, realCatalog, noMisread);
      if (voted === choice.cardId) {
        foundByVoter += 1;
      }
    }

    expect(foundByVoter).toBeGreaterThanOrEqual(25);
  });

  it('applies difficulty-specific vote misread chances (easy 0.5, normal 0.35, hard 0.15)', () => {
    expect(VOTE_MISREAD_CHANCE_BY_DIFFICULTY).toEqual({
      easy: 0.5,
      normal: 0.35,
      hard: 0.15,
    });

    const candidates = ['card_002', 'card_004', 'card_006', 'card_008'];
    const clue = 'Boundless imagination and escapism in the clouds';
    // card_006 is the unambiguous top match. Use fixed rng to test misread thresholds.
    const makeFixedRng = (val: number) => () => val;

    // 0.10 < 0.15: all difficulties misread (pick 2nd-ranked card, not card_006)
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.1), 'hard')).not.toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.1), 'normal')).not.toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.1), 'easy')).not.toBe('card_006');

    // 0.25: hard (>=0.15) finds card_006; normal (<0.35) and easy (<0.5) misread
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.25), 'hard')).toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.25), 'normal')).not.toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.25), 'easy')).not.toBe('card_006');

    // 0.42: hard & normal find card_006; easy (<0.5) still misreads
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.42), 'hard')).toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.42), 'normal')).toBe('card_006');
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.42), 'easy')).not.toBe('card_006');

    // 0.60: all difficulties pick card_006
    expect(chooseVoteHeuristic(candidates, clue, descriptions, makeFixedRng(0.6), 'easy')).toBe('card_006');
  });
});

describe('BotBrain AI path (mocked Anthropic client)', () => {
  const descriptions = loadFixtureDescriptions();

  it('uses valid AI output for clue, decoys, and vote with Opus 5.5 rules and single-line logging', async () => {
    const logs: string[] = [];
    const parseMock = vi
      .fn<BotAnthropicClient['messages']['parse']>()
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_004', clue: 'Before the first step' },
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardIds: ['card_002', 'card_006'] },
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_010' },
      });

    const brain = new BotBrain({
      rng: noMisread,
      descriptions,
      client: { messages: { parse: parseMock } },
      model: 'claude-opus-5-5',
      timeoutMs: 25_000,
      logger: (line) => logs.push(line),
    });

    const hand = ['card_002', 'card_004', 'card_006', 'card_008'];
    const clueRes = await brain.chooseClue({
      hand,
      usedClues: ['Old clue'],
      botName: 'Bramble',
      roomId: 'room-1',
    });
    expect(clueRes).toEqual({ cardId: 'card_004', clue: 'Before the first step' });

    const decoyRes = await brain.chooseDecoys({
      hand,
      clue: 'Chasing distant horizons',
      count: 2,
      usedClues: ['Old clue'],
      botName: 'Wisp',
      roomId: 'room-1',
    });
    expect(decoyRes).toEqual(['card_002', 'card_006']);

    const voteRes = await brain.chooseVote({
      candidates: ['card_001', 'card_009', 'card_010'],
      clue: 'Written in the stars',
      botName: 'Quill',
      roomId: 'room-1',
    });
    expect(voteRes).toBe('card_010');

    expect(parseMock).toHaveBeenCalledTimes(3);

    // Verify claude-opus-5-5 parameters & forbidden parameter omissions on every call
    const [clueParams, clueOpts] = parseMock.mock.calls[0]!;
    expect(clueParams.model).toBe('claude-opus-5-5');
    expect(clueParams.max_tokens).toBe(16_000);
    expect(clueParams.output_config?.effort).toBe('medium');
    expect(clueParams.output_config?.format?.type).toBe('json_schema');
    expect(clueParams.system).toEqual([
      { type: 'text', text: BOT_SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
    ]);
    expect(clueParams.messages).toHaveLength(1);
    expect(clueParams.messages[0]?.role).toBe('user');
    expect(typeof clueParams.messages[0]?.content).toBe('string');
    expect(clueParams.messages[0]?.content).toContain('Old clue');
    expect(clueParams.messages[0]?.content).toContain('card_004');
    expect('thinking' in clueParams).toBe(false);
    expect('temperature' in clueParams).toBe(false);
    expect('top_p' in clueParams).toBe(false);
    expect('top_k' in clueParams).toBe(false);
    expect(clueOpts).toMatchObject({ timeout: 25_000, maxRetries: 1 });

    // Decoy and vote calls use low effort
    expect(parseMock.mock.calls[1]![0].output_config?.effort).toBe('low');
    expect(parseMock.mock.calls[2]![0].output_config?.effort).toBe('low');

    // One log line per AI decision
    expect(logs).toHaveLength(3);
    expect(logs[0]).toMatch(/\[bot-brain\] bot=Bramble decision=clue ms=\d+ outcome=ok/);
    expect(logs[1]).toMatch(/\[bot-brain\] bot=Wisp decision=decoy ms=\d+ outcome=ok/);
    expect(logs[2]).toMatch(/\[bot-brain\] bot=Quill decision=vote ms=\d+ outcome=ok/);
  });

  it('falls back to heuristics on refusal, null parsed_output, invalid IDs, duplicate clue, and thrown SDK errors', async () => {
    const logs: string[] = [];
    const hand = ['card_001', 'card_002', 'card_003', 'card_005'];
    const candidates = ['card_001', 'card_002', 'card_006'];

    const parseMock = vi
      .fn<BotAnthropicClient['messages']['parse']>()
      // 1. Refusal on vote -> heuristic should pick card_006 for imagination/clouds
      .mockResolvedValueOnce({
        stop_reason: 'refusal',
        parsed_output: null,
      })
      // 2. Null parsed_output on decoy -> heuristic should pick card_001 for fleeting time
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: null,
      })
      // 3. Invalid card ID on vote -> heuristic should pick card_002 for voyage/solitude
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_999' },
      })
      // 4. Duplicate clue on clue -> heuristic must pick a non-duplicate clue from hand
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_001', clue: 'Already Used Clue' },
      })
      // 5. RateLimitError on decoy -> heuristic picks card_003 for secret love/thorns
      .mockRejectedValueOnce(
        new Anthropic.RateLimitError(429, { error: 'rate limited' }, 'Too many requests', new Headers()),
      )
      // 6. APIConnectionTimeoutError on vote -> heuristic picks card_001 for nostalgia
      .mockRejectedValueOnce(new Anthropic.APIConnectionTimeoutError({ message: 'Timed out' }))
      // 7. InternalServerError (500) on decoy -> heuristic picks card_005 for melancholy/mask
      .mockRejectedValueOnce(
        new Anthropic.InternalServerError(500, { error: 'boom' }, 'Server error', new Headers()),
      )
      // 8. Invalid decoy count / duplicate cardIds -> heuristic picks 2 distinct cards
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardIds: ['card_001', 'card_001'] },
      });

    const brain = new BotBrain({
      rng: noMisread,
      descriptions,
      client: { messages: { parse: parseMock } },
      logger: (line) => logs.push(line),
    });

    const v1 = await brain.chooseVote({
      candidates,
      clue: 'Imagination above the storm clouds',
      botName: 'Bramble',
      roomId: 'room-fallback',
    });
    expect(v1).toBe('card_006');

    const d1 = await brain.chooseDecoys({
      hand,
      clue: 'Fleeting time and nostalgia',
      count: 1,
      botName: 'Wisp',
      roomId: 'room-fallback',
    });
    expect(d1).toEqual(['card_001']);

    const v2 = await brain.chooseVote({
      candidates,
      clue: 'Solitude on an endless voyage',
      botName: 'Thimble',
      roomId: 'room-fallback',
    });
    expect(v2).toBe('card_002');

    const c1 = await brain.chooseClue({
      hand,
      usedClues: ['already used clue'],
      botName: 'Marrow',
      roomId: 'room-fallback',
    });
    expect(hand).toContain(c1.cardId);
    expect(c1.clue.toLowerCase()).not.toBe('already used clue');

    const d2 = await brain.chooseDecoys({
      hand,
      clue: 'Secret love and fragility',
      count: 1,
      botName: 'Fennick',
      roomId: 'room-fallback',
    });
    expect(d2).toEqual(['card_003']);

    const v3 = await brain.chooseVote({
      candidates,
      clue: 'Nostalgia and hidden wisdom',
      botName: 'Juniper',
      roomId: 'room-fallback',
    });
    expect(v3).toBe('card_001');

    const d3 = await brain.chooseDecoys({
      hand,
      clue: 'Melancholy masked performance',
      count: 1,
      botName: 'Quill',
      roomId: 'room-fallback',
    });
    expect(d3).toEqual(['card_005']);

    const d4 = await brain.chooseDecoys({
      hand,
      clue: 'Voyage into fleeting time',
      count: 2,
      botName: 'Sorrel',
      roomId: 'room-fallback',
    });
    expect(d4).toHaveLength(2);
    expect(new Set(d4).size).toBe(2);
    expect(d4).toEqual(expect.arrayContaining(['card_001', 'card_002']));

    expect(logs).toEqual([
      expect.stringMatching(/outcome=fallback:refusal$/),
      expect.stringMatching(/outcome=fallback:null_output$/),
      expect.stringMatching(/outcome=fallback:invalid_card_id$/),
      expect.stringMatching(/outcome=fallback:duplicate_clue$/),
      expect.stringMatching(/outcome=fallback:rate_limit$/),
      expect.stringMatching(/outcome=fallback:timeout$/),
      expect.stringMatching(/outcome=fallback:server_error_500$/),
      expect.stringMatching(/outcome=fallback:invalid_card_ids$/),
    ]);
  });

  it('enforces the per-room AI call cap and falls back to heuristics afterwards', async () => {
    const logs: string[] = [];
    const parseMock = vi.fn<BotAnthropicClient['messages']['parse']>().mockResolvedValue({
      stop_reason: 'end_turn',
      parsed_output: { cardId: 'card_002' },
    });

    const brain = new BotBrain({
      rng: noMisread,
      descriptions,
      client: { messages: { parse: parseMock } },
      maxAiCallsPerRoom: 2,
      logger: (line) => logs.push(line),
    });

    const candidates = ['card_001', 'card_002', 'card_003'];
    await brain.chooseVote({ candidates, clue: 'Nostalgia', roomId: 'room-cap', botName: 'Pip' });
    await brain.chooseVote({ candidates, clue: 'Nostalgia', roomId: 'room-cap', botName: 'Pip' });
    expect(parseMock).toHaveBeenCalledTimes(2);

    // 3rd call in same room exceeds cap -> skipped AI, heuristic picks card_001 for Nostalgia
    const third = await brain.chooseVote({
      candidates,
      clue: 'Fleeting time and nostalgia',
      roomId: 'room-cap',
      botName: 'Pip',
    });
    expect(third).toBe('card_001');
    expect(parseMock).toHaveBeenCalledTimes(2);
    expect(logs[2]).toMatch(/outcome=fallback:room_cap$/);

    // A different room has its own independent quota
    const otherRoom = await brain.chooseVote({
      candidates,
      clue: 'Nostalgia',
      roomId: 'room-other',
      botName: 'Pip',
    });
    expect(otherRoom).toBe('card_002');
    expect(parseMock).toHaveBeenCalledTimes(3);

    brain.clearRoom('room-cap');
    expect(brain.getRoomAiCallCount('room-cap')).toBe(0);
  });

  it('disables AI completely when enabled=false', async () => {
    const parseMock = vi.fn<BotAnthropicClient['messages']['parse']>();
    const brain = new BotBrain({
      rng: noMisread,
      descriptions,
      client: { messages: { parse: parseMock } },
      enabled: false,
    });

    expect(brain.isAiEnabled()).toBe(false);
    const vote = await brain.chooseVote({
      candidates: ['card_001', 'card_006'],
      clue: 'Imagination and adventure',
    });
    expect(vote).toBe('card_006');
    expect(parseMock).not.toHaveBeenCalled();
  });

  it('catches AnthropicError from structured output parse failure and never logs API keys', async () => {
    const logs: string[] = [];
    const fakeSecretKey = 'sk-ant-secret-do-not-log-123456';
    const parseMock = vi
      .fn<BotAnthropicClient['messages']['parse']>()
      .mockRejectedValueOnce(
        new Anthropic.AnthropicError(`Failed to parse structured output (${fakeSecretKey})`),
      );

    const brain = new BotBrain({
      rng: noMisread,
      descriptions,
      apiKey: fakeSecretKey,
      client: { messages: { parse: parseMock } },
      logger: (line) => logs.push(line),
    });

    const vote = await brain.chooseVote({
      candidates: ['card_001', 'card_009'],
      clue: 'Resilience and rebirth in the desert',
      botName: 'Clover',
    });
    expect(vote).toBe('card_009');
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/\[bot-brain\] bot=Clover decision=vote ms=\d+ outcome=fallback:anthropic_error/);
    expect(logs[0]).not.toContain(fakeSecretKey);

    // Also verify the zodOutputFormat helper passed in params actually parses valid JSON
    const sentFormat = parseMock.mock.calls[0]![0].output_config?.format as
      | { type: string; parse?: (content: string) => unknown }
      | undefined;
    expect(sentFormat?.type).toBe('json_schema');
    expect(typeof sentFormat?.parse).toBe('function');
    expect(sentFormat?.parse?.(JSON.stringify({ cardId: 'card_009' }))).toEqual({
      cardId: 'card_009',
    });
  });

  it('adds a difficulty guidance line to AI prompts and threads difficulty into vote fallback', async () => {
    const parseMock = vi
      .fn<BotAnthropicClient['messages']['parse']>()
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_004', clue: 'Open door' },
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_004', clue: 'Where roots keep secrets' },
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardIds: ['card_002'] },
      })
      .mockResolvedValueOnce({
        stop_reason: 'end_turn',
        parsed_output: { cardId: 'card_006' },
      })
      .mockResolvedValueOnce({
        stop_reason: 'refusal',
        parsed_output: null,
      })
      .mockResolvedValueOnce({
        stop_reason: 'refusal',
        parsed_output: null,
      });

    const brain = new BotBrain({
      rng: () => 0.25,
      descriptions,
      client: { messages: { parse: parseMock } },
      logger: () => {},
    });

    await brain.chooseClue({ hand: ['card_002', 'card_004'], usedClues: [], difficulty: 'easy' });
    await brain.chooseClue({ hand: ['card_002', 'card_004'], usedClues: [], difficulty: 'hard' });
    await brain.chooseDecoys({
      hand: ['card_002', 'card_004'],
      clue: 'Longing',
      count: 1,
      difficulty: 'hard',
    });
    await brain.chooseVote({
      candidates: ['card_002', 'card_006'],
      clue: 'Imagination in the clouds',
      difficulty: 'easy',
    });

    const easyCluePrompt = String(parseMock.mock.calls[0]![0].messages[0]?.content);
    const hardCluePrompt = String(parseMock.mock.calls[1]![0].messages[0]?.content);
    const hardDecoyPrompt = String(parseMock.mock.calls[2]![0].messages[0]?.content);
    const easyVotePrompt = String(parseMock.mock.calls[3]![0].messages[0]?.content);

    expect(easyCluePrompt).toMatch(/Difficulty:\s*Easy/i);
    expect(easyCluePrompt).toMatch(/literal/i);
    expect(hardCluePrompt).toMatch(/Difficulty:\s*Hard/i);
    expect(hardCluePrompt).toMatch(/subtle/i);
    expect(hardDecoyPrompt).toMatch(/Difficulty:\s*Hard/i);
    expect(easyVotePrompt).toMatch(/Difficulty:\s*Easy/i);

    // Fallback on refusal respects difficulty with rng = 0.25: hard finds card_006, easy misreads
    const fallbackHard = await brain.chooseVote({
      candidates: ['card_002', 'card_004', 'card_006', 'card_008'],
      clue: 'Boundless imagination and escapism in the clouds',
      difficulty: 'hard',
    });
    const fallbackEasy = await brain.chooseVote({
      candidates: ['card_002', 'card_004', 'card_006', 'card_008'],
      clue: 'Boundless imagination and escapism in the clouds',
      difficulty: 'easy',
    });
    expect(fallbackHard).toBe('card_006');
    expect(fallbackEasy).not.toBe('card_006');
  });
});

describe('Gemini free-tier client', () => {
  const descriptions = loadFixtureDescriptions();

  it('sends an OpenAI-compatible request and parses the JSON reply', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: '{"cardId":"card_004","clue":"Before dawn"}' } }],
        }),
      ),
    );
    const brain = new BotBrain({
      descriptions,
      client: createGeminiClient('free-key', fetchMock),
      logger: () => {},
    });

    const res = await brain.chooseClue({ hand: ['card_002', 'card_004'], usedClues: [] });

    expect(res).toEqual({ cardId: 'card_004', clue: 'Before dawn' });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('generativelanguage.googleapis.com');
    expect((init?.headers as Record<string, string>).authorization).toBe('Bearer free-key');
    const body = JSON.parse(String(init?.body));
    expect(body.messages[0]).toEqual({ role: 'system', content: BOT_SYSTEM_PROMPT });
    expect(body.response_format.type).toBe('json_schema');
  });

  it('falls back to heuristics when the free quota is exhausted', async () => {
    const logs: string[] = [];
    const brain = new BotBrain({
      descriptions,
      client: createGeminiClient('free-key', async () => new Response('quota', { status: 429 })),
      logger: (line) => logs.push(line),
    });

    const vote = await brain.chooseVote({ candidates: ['card_002', 'card_004'], clue: 'Before dawn' });

    expect(['card_002', 'card_004']).toContain(vote);
    expect(logs.join('\n')).toContain('fallback:rate_limit');
  });

  it('retries once when Gemini is briefly overloaded (503)', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"cardId":"card_004"}' } }] })),
      );
    const brain = new BotBrain({ descriptions, client: createGeminiClient('k', fetchMock), logger: () => {} });

    const vote = await brain.chooseVote({ candidates: ['card_002', 'card_004'], clue: 'Before dawn' });

    expect(vote).toBe('card_004');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses Gemini only when no Anthropic key is set', () => {
    expect(new BotBrain({ descriptions, geminiApiKey: 'g' }).modelName).toBe('gemini-3.8-flash');
    expect(new BotBrain({ descriptions, apiKey: 'a', geminiApiKey: 'g' }).modelName).toBe(DEFAULT_BOT_AI_MODEL);
  });
});

describe('Bot thinking delays and configuration defaults', () => {
  it('configures human-like thinking ranges, Opus 5.5 default model, and room cap', () => {
    const prevEnabled = process.env.BOT_AI_ENABLED;
    const prevModel = process.env.BOT_AI_MODEL;
    try {
      delete process.env.BOT_AI_ENABLED;
      delete process.env.BOT_AI_MODEL;
      const cfg = loadConfig({ anthropicApiKey: undefined });

      expect(cfg.botAiEnabled).toBe(true);
      expect(cfg.botAiModel).toBe(DEFAULT_BOT_AI_MODEL);
      expect(cfg.botAiModel).toBe('claude-opus-5-5');
      expect(cfg.botAiMaxCallsPerRoom).toBe(DEFAULT_BOT_AI_MAX_CALLS_PER_ROOM);
      expect(cfg.botClueDelayMinMs).toBe(DEFAULT_BOT_CLUE_DELAY_MIN_MS);
      expect(cfg.botClueDelayMaxMs).toBe(DEFAULT_BOT_CLUE_DELAY_MAX_MS);
      expect(cfg.botDecoyDelayMinMs).toBe(DEFAULT_BOT_DECOY_DELAY_MIN_MS);
      expect(cfg.botDecoyDelayMaxMs).toBe(DEFAULT_BOT_DECOY_DELAY_MAX_MS);
      expect(cfg.botVoteDelayMinMs).toBe(DEFAULT_BOT_VOTE_DELAY_MIN_MS);
      expect(cfg.botVoteDelayMaxMs).toBe(DEFAULT_BOT_VOTE_DELAY_MAX_MS);
      expect(cfg.botDeadlineBufferMs).toBe(DEFAULT_BOT_DEADLINE_BUFFER_MS);

      process.env.BOT_AI_ENABLED = 'false';
      process.env.BOT_AI_MODEL = 'claude-custom-test';
      const overridden = loadConfig();
      expect(overridden.botAiEnabled).toBe(false);
      expect(overridden.botAiModel).toBe('claude-custom-test');
    } finally {
      if (prevEnabled === undefined) delete process.env.BOT_AI_ENABLED;
      else process.env.BOT_AI_ENABLED = prevEnabled;
      if (prevModel === undefined) delete process.env.BOT_AI_MODEL;
      else process.env.BOT_AI_MODEL = prevModel;
    }
  });

  it('computes staggered bot delays within range and clamps cleanly to phase deadlines', () => {
    const delays = computeStaggeredBotDelaysMs(4, 6_000, 15_000, 85_000);
    expect(delays).toHaveLength(4);
    for (const d of delays) {
      expect(d).toBeGreaterThanOrEqual(6_000);
      expect(d).toBeLessThanOrEqual(15_000);
    }

    // Tight deadline (e.g., 15s turn timer - 5s buffer = 10s max wait for 10-25s clue range)
    const clampedClue = computeStaggeredBotDelaysMs(1, 10_000, 25_000, 10_000);
    expect(clampedClue).toEqual([10_000]);

    // Very tight deadline (e.g., 8s remaining -> 3s max wait for 6-15s decoy range)
    const compressed = computeStaggeredBotDelaysMs(3, 6_000, 15_000, 3_000);
    expect(compressed).toHaveLength(3);
    for (const d of compressed) {
      expect(d).toBeGreaterThanOrEqual(1_800);
      expect(d).toBeLessThanOrEqual(3_000);
    }
  });
});
