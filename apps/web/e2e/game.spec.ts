import { expect, test, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/lib/storage';

function attachErrorCollector(page: Page): { errors: string[] } {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return { errors };
}

async function getHandCardIds(page: Page): Promise<string[]> {
  const tiles = page.locator('[data-testid="card-tile"]');
  const count = await tiles.count();
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = await tiles.nth(i).getAttribute('data-card-id');
    if (id) {
      ids.push(id.trim());
    }
  }
  return ids;
}

async function assertNoHorizontalOverflow(page: Page, routeLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${routeLabel} has horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

// The first-game guide is a modal; tests act as returning players so it doesn't block clicks.
function skipFirstGameGuide(key: string) {
  window.localStorage.setItem(key, '1');
}

test.describe('LICK IT End-to-End Browser Suite', () => {
  test('1. Landing page, How to Play modal, and primary navigation render with zero errors', async ({
    page,
  }) => {
    const { errors } = attachErrorCollector(page);

    await page.goto('/');
    await expect(page.getByAltText('LICK IT', { exact: true })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();

    // Sample fanned illustrated cards on landing page
    const showcaseCards = page.locator('img[alt^="LICK IT illustrated card "]');
    await expect(showcaseCards).toHaveCount(5);

    // Open & close How to Play modal
    await page.getByRole('button', { name: 'How to Play' }).first().click();
    const modal = page.getByRole('dialog', { name: 'How to Play LICK IT' });
    await expect(modal).toBeVisible();
    await page.getByRole('button', { name: 'Close How to Play' }).click();
    await expect(modal).toBeHidden();

    // Navigate to Public Rooms
    await page.getByRole('link', { name: 'Public Rooms' }).first().click();
    await expect(page).toHaveURL(/\/rooms$/);
    await expect(page.getByRole('heading', { name: 'Public Game Rooms' })).toBeVisible();

    // Navigate to Account
    await page.getByRole('link', { name: 'Account' }).first().click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByRole('heading', { name: /Account|Profile|Tabletop/i }).first()).toBeVisible();

    // Navigate to Settings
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
      await ctx.addInitScript(skipFirstGameGuide, STORAGE_KEYS.firstGameGuide);
    }

    const p1 = await ctx1.newPage();
    const p2 = await ctx2.newPage();
    const p3 = await ctx3.newPage();

    const err1 = attachErrorCollector(p1);
    const err2 = attachErrorCollector(p2);
    const err3 = attachErrorCollector(p3);

    try {
      // Player 1 creates a room
      await p1.goto('/');
      await expect(p1.getByRole('status', { name: 'Connected to server' })).toBeVisible();
      await p1.locator('#home-nickname').fill('Alice');
      await p1.getByRole('button', { name: 'Create table' }).click();

      await expect(p1).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
      const roomUrl = p1.url();
      const roomCode = roomUrl.split('/room/')[1]!;
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

      // Player 2 & Player 3 join via /room/[code] with their own nicknames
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

      // All 3 see each other in the lobby
      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Seated Players (3 /')).toBeVisible();
        await expect(page.getByText('Alice')).toBeVisible();
        await expect(page.getByText('Bob')).toBeVisible();
        await expect(page.getByText('Charlie')).toBeVisible();
      }

      // Host starts the game
      const startBtn = p1.getByRole('button', { name: 'Start Game' });
      await expect(startBtn).toBeEnabled();
      await startBtn.click();

      // Verify private hand isolation: each session has 7 cards and zero overlap
      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Your Hand (7)')).toBeVisible();
        await expect(page.locator('[data-testid="card-tile"]')).toHaveCount(7);
      }

      // Verify illustrated game board renders with 31 spaces (0-30) and one token per player
      const gameBoard = p1.getByTestId('lantern-trail-board').first();
      await expect(gameBoard).toBeVisible();
      await expect(gameBoard.locator('[data-board-space]')).toHaveCount(31);
      await expect(gameBoard.locator('[data-board-token]')).toHaveCount(3);

      const [hand1, hand2, hand3] = await Promise.all([
        getHandCardIds(p1),
        getHandCardIds(p2),
        getHandCardIds(p3),
      ]);

      expect(hand1).toHaveLength(7);
      expect(hand2).toHaveLength(7);
      expect(hand3).toHaveLength(7);
      expect(new Set([...hand1, ...hand2, ...hand3]).size).toBe(21);

      // Identify storyteller & non-storytellers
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

      // Storyteller selects 1 card, enters a clue, submits
      const stPage = storytellerSession!.page;
      await stPage.locator('[data-testid="card-tile"] button[aria-pressed]').first().click();
      await stPage
        .getByPlaceholder(/Type your clue/i)
        .fill('Starlit carousel at midnight');
      await stPage.getByRole('button', { name: 'Lock Clue & Card' }).click();

      // Both non-storytellers simultaneously select 2 cards (3-player rule) and submit
      await Promise.all(
        nonStorytellers.map(async ({ page }) => {
          await expect(page.getByText('Select 2 cards (3-player rules)')).toBeVisible();
          const handCards = page.locator('[data-testid="card-tile"] button[aria-pressed]');
          await expect(handCards).toHaveCount(7);
          await handCards.nth(0).click();
          await handCards.nth(1).click();
          const submitBtn = page.getByRole('button', { name: 'Submit 2 Cards' });
          await expect(submitBtn).toBeEnabled();
          await submitBtn.click();
        }),
      );

      // Cards reveal (5 cards total) and transition to VOTING
      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Time to Vote')).toBeVisible();
        await expect(page.locator('[data-testid="card-tile"]')).toHaveCount(5);
      }

      // Both non-storytellers vote for a card that is NOT their own
      await Promise.all(
        nonStorytellers.map(async ({ page }) => {
          const votableCards = page.locator('[data-testid="card-tile"] button[aria-pressed]');
          // In 3-player mode, 5 cards revealed, 2 are own -> exactly 3 votable cards
          await expect(votableCards).toHaveCount(3);
          await votableCards.first().click();
          const confirmBtn = page.getByRole('button', { name: 'Confirm Vote' });
          await expect(confirmBtn).toBeEnabled();
          await confirmBtn.click();
        }),
      );

      // Round results appear with Storyteller badge, voter attribution, updated scores, and no duplicate sidebar board
      for (const page of [p1, p2, p3]) {
        await expect(page.getByText('Round 1 Results')).toBeVisible();
        await expect(page.getByText('Storyteller', { exact: true }).first()).toBeVisible();
        await expect(page.getByText('Votes:').first()).toBeVisible();
        await expect(page.getByText('Points Earned This Round')).toBeVisible();
        await expect(page.getByTestId('lantern-trail-board')).toHaveCount(1);
        // Verify at least one positive score delta (+2, +3, +4) is displayed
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
    await context.addInitScript(skipFirstGameGuide, STORAGE_KEYS.firstGameGuide);
    const page = await context.newPage();
    const { errors } = attachErrorCollector(page);

    try {
      // Landing page
      await page.goto('/');
      await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Landing (/)');

      // Mobile nav button is visible & touch-friendly (>= 44px)
      const menuBtn = page.getByRole('button', { name: 'Toggle navigation menu' });
      await expect(menuBtn).toBeVisible();
      const menuBox = await menuBtn.boundingBox();
      expect(menuBox).not.toBeNull();
      expect(menuBox!.height).toBeGreaterThanOrEqual(44);
      expect(menuBox!.width).toBeGreaterThanOrEqual(44);

      // Primary CTA button is touch-friendly (>= 44px)
      const createBtn = page.getByRole('button', { name: 'Create table' });
      const createBox = await createBtn.boundingBox();
      expect(createBox).not.toBeNull();
      expect(createBox!.height).toBeGreaterThanOrEqual(44);

      // Public rooms page
      await page.goto('/rooms');
      await expect(page.getByRole('heading', { name: 'Public Game Rooms' })).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Public Rooms (/rooms)');

      // Create an active room on mobile, check lobby chat reachability and zero horizontal overflow
      await page.goto('/');
      await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
      await page.locator('#home-nickname').fill('MobileHost');
      await page.getByRole('button', { name: 'Create table' }).click();
      await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
      await expect(page.getByText('Seated Players (1 /')).toBeVisible();
      await assertNoHorizontalOverflow(page, 'Active Room (/room/[code])');

      // Lobby chat is reachable on mobile via portaled dialog
      const chatToggle = page.getByRole('button', { name: 'Toggle chat' });
      await expect(chatToggle).toBeVisible();
      await chatToggle.click();
      const chatDialog = page.getByRole('dialog', { name: 'Table Whispers' });
      await expect(chatDialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(chatDialog).toBeHidden();

      // Unknown room code renders dedicated not-found state instead of invite form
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
