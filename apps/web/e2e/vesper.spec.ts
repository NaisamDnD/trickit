import { expect, test } from '@playwright/test';
import { STORAGE_KEYS } from '../src/lib/storage';
import { addBotsUntilSeated, createTableFromHome, skipFirstGameGuide } from './helpers';

test('Vesper reacts to real room events and can be dismissed', async ({ page }) => {
  await skipFirstGameGuide(page);
  await createTableFromHome(page, 'VesperHost');

  const vesper = page.getByRole('region', { name: 'Vesper, the Lantern-Keeper' });
  await expect(vesper.locator('img[src$="/idle.webp"]')).toBeVisible();
  await expect(vesper.getByRole('button', { name: "Dismiss Vesper's message" })).toHaveCount(0);

  await addBotsUntilSeated(page, [2]);
  await expect(vesper.locator('img[src$="/welcoming.webp"]')).toBeVisible();
  await vesper.getByRole('button', { name: "Dismiss Vesper's message" }).click();
  await expect(vesper.locator('img[src$="/idle.webp"]')).toBeVisible();

  await addBotsUntilSeated(page, [3]);
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(vesper.locator('img[src$="/excited.webp"]')).toBeVisible();
  if (process.env.MODES_SHOTS) {
    await page.screenshot({ path: `${process.env.MODES_SHOTS}/vesper.png` });
  }

  await page.reload();
  await expect(page.getByRole('status', { name: 'Connected to server' })).toBeVisible();
  await expect(vesper.locator('img[src$="/idle.webp"]')).toBeVisible();
});

test('Vesper speaks only when the player turns his voice on', async ({ page }) => {
  await skipFirstGameGuide(page);
  await page.addInitScript(() => {
    const played: string[] = [];
    (window as unknown as { __played: string[] }).__played = played;
    HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.resolve();
    };
  });
  const vesperClips = () =>
    page.evaluate(() =>
      (window as unknown as { __played: string[] }).__played.filter((s) =>
        s.includes('/audio/vesper/'),
      ),
    );

  await createTableFromHome(page, 'VoiceHost');
  await addBotsUntilSeated(page, [2]);
  await expect(
    page
      .getByRole('region', { name: 'Vesper, the Lantern-Keeper' })
      .locator('img[src$="/welcoming.webp"]'),
  ).toBeVisible();
  expect(await vesperClips()).toEqual([]);

  await page.evaluate((key) => window.localStorage.setItem(key, 'true'), STORAGE_KEYS.vesperVoice);
  await addBotsUntilSeated(page, [3]);
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect.poll(vesperClips).toEqual([
    expect.stringMatching(/\/audio\/vesper\/game-started-1\.mp3$/),
  ]);
});
