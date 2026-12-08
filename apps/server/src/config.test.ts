import { afterEach, describe, expect, it } from 'vitest';
import { isDevUser, loadConfig } from './config.js';

describe('ServerConfig devUserIds', () => {
  const originalDevUserIds = process.env.DEV_USER_IDS;

  afterEach(() => {
    if (originalDevUserIds === undefined) {
      delete process.env.DEV_USER_IDS;
    } else {
      process.env.DEV_USER_IDS = originalDevUserIds;
    }
  });

  it('parses comma-separated DEV_USER_IDS and checks membership via isDevUser', () => {
    delete process.env.DEV_USER_IDS;
    const empty = loadConfig();
    expect(empty.devUserIds.size).toBe(0);
    expect(isDevUser(empty, 'user-1')).toBe(false);
    expect(isDevUser(empty, undefined)).toBe(false);

    process.env.DEV_USER_IDS = ' user-1 , , user-2, ';
    const parsed = loadConfig();
    expect([...parsed.devUserIds]).toEqual(['user-1', 'user-2']);
    expect(isDevUser(parsed, 'user-1')).toBe(true);
    expect(isDevUser(parsed, 'user-2')).toBe(true);
    expect(isDevUser(parsed, 'user-3')).toBe(false);
  });
});
