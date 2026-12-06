import { expect, test } from '@playwright/test';
import { STORAGE_KEYS } from '../src/lib/storage';

test('Blitz + Teams of 2: odd seats block start, even seats show team scores', async ({ page }) => {
  await page.addInitScript((key) => window.localStorage.setItem(key, '1'), STORAGE_KEYS.firstGameGuide);
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await page.locator('#home-nickname').fill('TeamHost');
  await page.getByRole('button', { name: /^Blitz/ }).click();
  await page.getByRole('button', { name: /^Teams of 2/ }).click();
  if (process.env.MODES_SHOTS) await page.screenshot({ path: `${process.env.MODES_SHOTS}/create.png` });
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);

  const addBot = page.getByRole('button', { name: 'Add bot' });
  for (const seated of [2, 3]) {
    await addBot.click();
    await expect(page.getByText(`Seated Players (${seated} /`)).toBeVisible();
  }
  await expect(page.getByRole('button', { name: /Teams need an even number/ })).toBeDisabled();
  if (process.env.MODES_SHOTS) await page.screenshot({ path: `${process.env.MODES_SHOTS}/lobby-odd.png`, fullPage: true });

  await addBot.click();
  await expect(page.getByText('Seated Players (4 /')).toBeVisible();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const teams = page.getByRole('list', { name: 'Team scores' }).first();
  await expect(teams.getByRole('listitem')).toHaveCount(2);
  await expect(teams).toContainText('TeamHost');
  if (process.env.MODES_SHOTS) await page.screenshot({ path: `${process.env.MODES_SHOTS}/in-game.png`, fullPage: true });
});

test('Claydreams deck: host picks it and the dealt hand comes from it', async ({ page }) => {
  await page.addInitScript((key) => window.localStorage.setItem(key, '1'), STORAGE_KEYS.firstGameGuide);
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await page.locator('#home-nickname').fill('ClayHost');
  await page.getByRole('radio', { name: /^Claydreams/ }).click();
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);

  const addBot = page.getByRole('button', { name: 'Add bot' });
  for (const seated of [2, 3]) {
    await addBot.click();
    await expect(page.getByText(`Seated Players (${seated} /`)).toBeVisible();
  }
  await page.getByRole('button', { name: 'Start Game' }).click();

  const hand = page.locator('img[src*="/cards/"]');
  await expect(hand.first()).toBeVisible();
  const sources = await hand.evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).src));
  expect(sources.length).toBeGreaterThan(0);
  expect(sources.every((src) => src.includes('/clay_'))).toBe(true);
  if (process.env.MODES_SHOTS) await page.screenshot({ path: `${process.env.MODES_SHOTS}/claydreams.png`, fullPage: true });
});
