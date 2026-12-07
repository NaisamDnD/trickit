import { expect, type BrowserContext, type Page } from '@playwright/test';
import { STORAGE_KEYS } from '../src/lib/storage';
import { DATA_ATTRS, TEST_IDS } from '../src/lib/test-ids';

export function attachErrorCollector(page: Page): { errors: string[] } {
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

// The first-game guide is a modal; specs act as returning players so it doesn't block clicks.
export async function skipFirstGameGuide(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript((key) => {
    window.localStorage.setItem(key, '1');
  }, STORAGE_KEYS.firstGameGuide);
}

export async function createTableFromHome(
  page: Page,
  nickname: string,
  beforeCreate?: () => Promise<void>,
): Promise<string> {
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await page.locator('#home-nickname').fill(nickname);
  if (beforeCreate) {
    await beforeCreate();
  }
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);
  return page.url().split('/room/')[1]!;
}

export async function addBotsUntilSeated(page: Page, seatedCounts: readonly number[]): Promise<void> {
  const addBot = page.getByRole('button', { name: 'Add bot' });
  for (const seated of seatedCounts) {
    await addBot.click();
    await expect(page.getByText(`Seated Players (${seated} /`)).toBeVisible();
  }
}

export async function getHandCardIds(page: Page): Promise<string[]> {
  const tiles = page.getByTestId(TEST_IDS.cardTile);
  const count = await tiles.count();
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = await tiles.nth(i).getAttribute(DATA_ATTRS.cardId);
    if (id) {
      ids.push(id.trim());
    }
  }
  return ids;
}

export async function assertNoHorizontalOverflow(page: Page, routeLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `${routeLabel} has horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}
