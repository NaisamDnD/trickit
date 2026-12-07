import { expect, test, type Page } from '@playwright/test';
import { BOARD_TRACK_SPACES } from '../src/components/board/boardMath';
import { DATA_ATTRS, TEST_IDS } from '../src/lib/test-ids';
import {
  assertNoHorizontalOverflow,
  attachErrorCollector,
  createTableFromHome,
  getHandCardIds,
  skipFirstGameGuide,
} from './helpers';

const THREE_PLAYER_HAND_SIZE = 7;

test.describe('Trick It End-to-End Browser Suite', () => {
  test('1. Landing page, How to Play modal, and primary navigation render with zero errors', async ({
    page,
  }) => {
    const { errors } = attachErrorCollector(page);

    await page.goto('/');
    await expect(page.getByAltText('Trick It', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();

    const showcaseCards = page.locator('img[alt^="Trick It illustrated card "]');
    await expect(showcaseCards).toHaveCount(5);

    await page.getByRole('button', { name: 'How to Play' }).first().click();
    const modal = page.getByRole('dialog', { name: 'How to Play Trick It' });
    await expect(modal).toBeVisible();
    await page.getByRole('button', { name: 'Close How to Play' }).click();
    await expect(modal).toBeHidden();

    await page.getByRole('link', { name: 'Public Rooms' }).first().click();
    await expect(page).toHaveURL(/\/rooms$/);
    await expect(page.getByRole('heading', { name: 'Public Game Rooms' })).toBeVisible();

    await page.getByRole('link', { name: 'Account' }).first().click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: 'Your Chronicler Profile' })).toBeVisible();

    await page.getByRole('link', { name: 'Settings' }).first().click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('heading', { name: 'Tabletop Settings' })).toBeVisible();

    expect(errors, `Unexpected browser errors:\n${errors.join('\n')}`).toEqual([]);
  });

  test('2. Full 3-player multiplayer browser game with private hand isolation, 2-card rule, voting, and round results', async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const ctx3 = await browser.newContext();
    for (const ctx of [ctx1, ctx2, ctx3]) {
      await skipFirstGameGuide(ctx);
    }

    const p1 = await ctx1.newPage();
    const p2 = await ctx2.newPage();
    const p3 = await ctx3.newPage();

    const err1 = attachErrorCollector(p1);
    const err2 = attachErrorCollector(p2);
    const err3 = attachErrorCollector(p3);

    try {
      const roomCode = await createTableFromHome(p1, 'Alice');
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

      await Promise.all([
        (async () => {
          await p2.goto(`/room/${roomCode}`);
          await expect(p2.locator('#invite-nickname')).toBeVisible();
          await p2.locator('#invite-nickname').fill('Bob');
          const joinBtn = p2.getByRole('button', { name: 'Join Table' });
          await expect(joinBtn).toBeEnabled();
          await joinBtn.click();
        })(),
        (async () => {
          await p3.goto(`/room/${roomCode}`);
          await expect(p3.locator('#invite-nickname')).toBeVisible();
          await p3.locator('#invite-nickname').fill('Charlie');
          const joinBtn = p3.getByRole('button', { name: 'Join Table' });
          await expect(joinBtn).toBeEnabled();
          await joinBtn.click();
        })(),
      ]);

      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Seated Players (3 /')).toBeVisible();
        await expect(page.getByText('Alice')).toBeVisible();
        await expect(page.getByText('Bob')).toBeVisible();
        await expect(page.getByText('Charlie')).toBeVisible();
      }

      const startBtn = p1.getByRole('button', { name: 'Start Game' });
      await expect(startBtn).toBeEnabled();
      await startBtn.click();

      for (const page of [p1, p2, p3]) {
        await expect(page.getByText(`Your Hand (${THREE_PLAYER_HAND_SIZE})`)).toBeVisible();
        await expect(page.getByTestId(TEST_IDS.cardTile)).toHaveCount(THREE_PLAYER_HAND_SIZE);
      }

      const gameBoard = p1.getByTestId(TEST_IDS.lanternTrailBoard).first();
      await expect(gameBoard).toBeVisible();
      await expect(gameBoard.locator(`[${DATA_ATTRS.boardSpace}]`)).toHaveCount(
        BOARD_TRACK_SPACES + 1,
      );
      await expect(gameBoard.locator(`[${DATA_ATTRS.boardToken}]`)).toHaveCount(3);

      const [hand1, hand2, hand3] = await Promise.all([
        getHandCardIds(p1),
        getHandCardIds(p2),
        getHandCardIds(p3),
      ]);

      expect(hand1).toHaveLength(THREE_PLAYER_HAND_SIZE);
      expect(hand2).toHaveLength(THREE_PLAYER_HAND_SIZE);
      expect(hand3).toHaveLength(THREE_PLAYER_HAND_SIZE);
      expect(new Set([...hand1, ...hand2, ...hand3]).size).toBe(THREE_PLAYER_HAND_SIZE * 3);

      const sessions = [
        { name: 'Alice', page: p1 },
        { name: 'Bob', page: p2 },
        { name: 'Charlie', page: p3 },
      ];

      let storytellerSession: { name: string; page: Page } | null = null;
      const nonStorytellers: { name: string; page: Page }[] = [];

      for (const s of sessions) {
        const isSt = await s.page.getByText('You Are the Storyteller!').isVisible();
        if (isSt) {
          storytellerSession = s;
        } else {
          nonStorytellers.push(s);
        }
      }

      expect(storytellerSession).not.toBeNull();
      expect(nonStorytellers).toHaveLength(2);

      const stPage = storytellerSession!.page;
      await stPage.getByTestId(TEST_IDS.cardTile).locator('button[aria-pressed]').first().click();
      await stPage
        .getByPlaceholder(/Type your clue/i)
        .fill('Starlit carousel at midnight');
      await stPage.getByRole('button', { name: 'Lock Clue & Card' }).click();

      await Promise.all(
        nonStorytellers.map(async ({ page }) => {
          await expect(page.getByText('Select 2 cards (3-player rules)')).toBeVisible();
          const handCards = page.getByTestId(TEST_IDS.cardTile).locator('button[aria-pressed]');
          await expect(handCards).toHaveCount(THREE_PLAYER_HAND_SIZE);
          await handCards.nth(0).click();
          await handCards.nth(1).click();
          const submitBtn = page.getByRole('button', { name: 'Submit 2 Cards' });
          await expect(submitBtn).toBeEnabled();
          await submitBtn.click();
        }),
      );

      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Time to Vote')).toBeVisible();
        await expect(page.getByTestId(TEST_IDS.cardTile)).toHaveCount(5);
      }

      await Promise.all(
        nonStorytellers.map(async ({ page }) => {
          const votableCards = page.getByTestId(TEST_IDS.cardTile).locator('button[aria-pressed]');
          // In 3-player mode, 5 cards revealed, 2 are own -> exactly 3 votable cards
          await expect(votableCards).toHaveCount(3);
          await votableCards.first().click();
          const confirmBtn = page.getByRole('button', { name: 'Confirm Vote' });
          await expect(confirmBtn).toBeEnabled();
          await confirmBtn.click();
        }),
      );

      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Round 1 Results')).toBeVisible();
        await expect(page.getByText('Storyteller', { exact: true }).first()).toBeVisible();
        await expect(page.getByText('Votes:').first()).toBeVisible();
        await expect(page.getByText('Points Earned This Round')).toBeVisible();
        await expect(page.getByTestId(TEST_IDS.lanternTrailBoard)).toHaveCount(1);
        await expect(page.getByText(/^\+[1-9]\d*$/).first()).toBeVisible();
      }

      expect(err1.errors).toEqual([]);
      expect(err2.errors).toEqual([]);
      expect(err3.errors).toEqual([]);
    } finally {
      await Promise.all([ctx1.close(), ctx2.close(), ctx3.close()]);
    }
  });

  test('3. Mobile viewport (390x844) has zero horizontal overflow and touch-friendly controls', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    await skipFirstGameGuide(context);
    const page = await context.newPage();
    const { errors } = attachErrorCollector(page);

    try {
      await page.goto('/');
      await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Landing (/)');

      const menuBtn = page.getByRole('button', { name: 'Toggle navigation menu' });
      await expect(menuBtn).toBeVisible();
      const menuBox = await menuBtn.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.height).toBeGreaterThanOrEqual(44);
      expect(menuBox!.width).toBeGreaterThanOrEqual(44);

      const createBtn = page.getByRole('button', { name: 'Create table' });
      const createBox = await createBtn.boundingBox();
      expect(createBox).not.toBeNull();
      expect(createBox!.height).toBeGreaterThanOrEqual(44);

      await page.goto('/rooms');
      await expect(page.getByRole('heading', { name: 'Public Game Rooms' })).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Public Rooms (/rooms)');

      await createTableFromHome(page, 'MobileHost');
      await expect(page.getByText('Seated Players (1 /')).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Active Room (/room/[code])');

      const chatToggle = page.getByRole('button', { name: 'Toggle chat' });
      await expect(chatToggle).toBeVisible();
      await chatToggle.click();
      const chatDialog = page.getByRole('dialog', { name: 'Table Whispers' });
      await expect(chatDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(chatDialog).toBeHidden();

      await page.goto('/room/NOPE99');
      await expect(page.getByRole('heading', { name: 'Table Not Found' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Create table' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Browse tables' })).toBeVisible();

      expect(errors, `Unexpected mobile errors:\n${errors.join('\n')}`).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
