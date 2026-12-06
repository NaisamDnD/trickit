import { expect, test } from '@playwright/test';
import { STORAGE_KEYS } from '../src/lib/storage';

test('Vesper reacts to real room events and can be dismissed', async ({ page }) => {
  await page.addInitScript((key) => window.localStorage.setItem(key, '1'), STORAGE_KEYS.firstGameGuide);
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await page.locator('#home-nickname').fill('VesperHost');
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/);

  const vesper = page.getByRole('region', { name: 'Vesper, the Lantern-Keeper' });
  await expect(vesper.locator('img[src$=\"/idle.webp\"]')).toBeVisible();
  await expect(vesper.getByRole('button', { name: "Dismiss Vesper's message" })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add bot' }).click();
  await expect(vesper.locator('img[src$=\"/welcoming.webp\"]')).toBeVisible();
  await vesper.getByRole('button', { name: "Dismiss Vesper's message" }).click();
  await expect(vesper.locator('img[src$=\"/idle.webp\"]')).toBeVisible();

  await page.getByRole('button', { name: 'Add bot' }).click();
  await expect(page.getByText('Seated Players (3 /')).toBeVisible();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(vesper.locator('img[src$=\"/excited.webp\"]')).toBeVisible();
  if (process.env.MODES_SHOTS) await page.screenshot({ path: `${process.env.MODES_SHOTS}/vesper.png` });

  await page.reload();
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await expect(vesper.locator('img[src$=\"/idle.webp\"]')).toBeVisible();
});
