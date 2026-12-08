import { z } from 'zod';
import {
  BOT_DIFFICULTIES,
  CHAT_MAX_LENGTH,
  CLUE_MAX_LENGTH,
  DECK_IDS,
  DEFAULT_AVATAR_ID,
  DISPLAY_NAME_MAX_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_CODE_PATTERN,
  ROOM_NAME_MAX_LENGTH,
  SETTINGS_LIMITS,
} from './rules.js';
import { AVATAR_PRESETS } from './types.js';

/**
 * Strips ASCII control characters (except spaces) and invisible/bidi formatting characters,
 * collapses repeated whitespace, and trims.
 */
export function sanitizeText(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const VALID_AVATAR_IDS = new Set<string>(AVATAR_PRESETS.map((preset) => preset.id));

const sanitizedString = (min: number, max: number, label: string) => {
  // Enforce a raw length cap before regex sanitization to prevent oversized whitespace/unicode payloads.
  const rawMax = Math.max(max * 4, 64);
  return z
    .string()
    .max(rawMax, { message: `${label} is too long.` })
    .transform((val) => sanitizeText(val))
    .refine((val) => val.length >= min, {
      message: `${label} must be at least ${min} character${min === 1 ? '' : 's'}.`,
    })
    .refine((val) => val.length <= max, {
      message: `${label} must be at most ${max} characters.`,
    });
};

export const playerNameSchema = sanitizedString(1, DISPLAY_NAME_MAX_LENGTH, 'Display name');

export const avatarSchema = z
  .string()
  .max(64, { message: 'Avatar must be a valid preset id.' })
  .transform((val) => sanitizeText(val))
  .refine((val) => val.length >= 1 && val.length <= 32, {
    message: 'Avatar must be a valid preset id.',
  })
  .refine((val) => VALID_AVATAR_IDS.has(val) || [...val].length <= 4, {
    message: 'Avatar must be a recognized preset id or emoji.',
  });

export const roomCodeSchema = z
  .string()
  .max(32, { message: 'Room code must be 4-8 alphanumeric characters.' })
  .transform((val) => sanitizeText(val).toUpperCase())
  .refine((val) => ROOM_CODE_PATTERN.test(val), {
    message: 'Room code must be 4-8 alphanumeric characters.',
  });

const roomSettingsPartialSchema = z.object({
  roomName: sanitizedString(1, ROOM_NAME_MAX_LENGTH, 'Room name').optional(),
  visibility: z.enum(['public', 'private']).optional(),
  maxPlayers: z.number().int().min(MIN_PLAYERS).max(MAX_PLAYERS).optional(),
  winningScore: z
    .number()
    .int()
    .min(SETTINGS_LIMITS.winningScore.min)
    .max(SETTINGS_LIMITS.winningScore.max)
    .optional(),
  maxRounds: z
    .number()
    .int()
    .min(SETTINGS_LIMITS.maxRounds.min)
    .max(SETTINGS_LIMITS.maxRounds.max)
    .nullable()
    .optional(),
  allowLateJoin: z.boolean().optional(),
  turnTimeoutSeconds: z
    .number()
    .int()
    .min(SETTINGS_LIMITS.turnTimeoutSeconds.min)
    .max(SETTINGS_LIMITS.turnTimeoutSeconds.max)
    .optional(),
  botDifficulty: z.enum(BOT_DIFFICULTIES).optional(),
  blitz: z.boolean().optional(),
  teams: z.boolean().optional(),
  deck: z.enum(DECK_IDS).optional(),
});

export const createRoomSchema = z.object({
  playerName: playerNameSchema,
  avatar: avatarSchema.default(DEFAULT_AVATAR_ID),
  settings: roomSettingsPartialSchema.optional(),
});

export const joinRoomSchema = z.object({
  roomCode: roomCodeSchema,
  playerName: playerNameSchema,
  avatar: avatarSchema.default(DEFAULT_AVATAR_ID),
  reconnectToken: z.string().max(256).trim().min(8).max(128).optional(),
  asSpectator: z.boolean().default(false),
});

export const setWatcherSchema = z.object({
  isWatcher: z.boolean(),
});

export const updateSettingsSchema = roomSettingsPartialSchema;

export const readySchema = z.object({
  isReady: z.boolean(),
});

export const submitClueSchema = z.object({
  cardId: z.string().max(256).trim().min(1, 'Card id is required.').max(128),
  clue: sanitizedString(1, CLUE_MAX_LENGTH, 'Clue'),
});

export const submitCardsSchema = z.object({
  cardIds: z
    .array(z.string().max(256).trim().min(1).max(128))
    .min(1, 'At least one card must be selected.')
    .max(2, 'At most two cards can be selected.')
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'Duplicate cards cannot be submitted.',
    }),
});

export const castVoteSchema = z.object({
  submissionId: z.string().max(128).trim().min(1, 'Submission id is required.').max(64),
});

export const kickPlayerSchema = z.object({
  targetPlayerId: z.string().max(256).trim().min(1, 'Target player id is required.').max(128),
});

export const devActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('take_host') }),
  z.object({ type: z.literal('skip_phase') }),
  z.object({ type: z.literal('end_game') }),
  z.object({ type: z.literal('kick'), targetPlayerId: kickPlayerSchema.shape.targetPlayerId }),
]);

export const removeBotSchema = z.object({
  playerId: z.string().max(256).trim().min(1, 'Bot player id is required.').max(128),
});

export const chatMessageSchema = z.object({
  text: sanitizedString(1, CHAT_MAX_LENGTH, 'Message'),
});

export const updateProfileSchema = z
  .object({
    playerName: playerNameSchema.optional(),
    avatar: avatarSchema.optional(),
  })
  .refine((data) => data.playerName !== undefined || data.avatar !== undefined, {
    message: 'At least one profile field must be provided.',
  });

export type CreateRoomPayload = z.input<typeof createRoomSchema>;
export type JoinRoomPayload = z.input<typeof joinRoomSchema>;
export type SetWatcherPayload = z.input<typeof setWatcherSchema>;
export type UpdateSettingsPayload = z.input<typeof updateSettingsSchema>;
export type ReadyPayload = z.input<typeof readySchema>;
export type SubmitCluePayload = z.input<typeof submitClueSchema>;
export type SubmitCardsPayload = z.input<typeof submitCardsSchema>;
export type CastVotePayload = z.input<typeof castVoteSchema>;
export type KickPlayerPayload = z.input<typeof kickPlayerSchema>;
export type DevAction = z.input<typeof devActionSchema>;
export type RemoveBotPayload = z.input<typeof removeBotSchema>;
export type ChatMessagePayload = z.input<typeof chatMessageSchema>;
export type UpdateProfilePayload = z.input<typeof updateProfileSchema>;
