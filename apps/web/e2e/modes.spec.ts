import { expect, test } from '@playwright/test';
import { CARD_DECKS } from '@trickit/shared';
import { TEST_IDS } from '../src/lib/test-ids';
import {
  addBotsUntilSeated,
  createTableFromHome,
  getHandCardIds,
  skipFirstGameGuide,
} from './helpers';

test('Blitz + Teams of 2: odd seats block start, even seats show team scores', async ({ page }) => {
  await skipFirstGameGuide(page);
  await createTableFromHome(page, 'TeamHost', async () => {
    await page.getByRole('button', { name: /^Blitz/ }).click();
    await page.getByRole('button', { name: /^Teams of 2/ }).click();
    if (process.env.MODES_SHOTS) {
      await page.screenshot({ path: `${process.env.MODES_SHOTS}/create.png` });
    }
  });

  await addBotsUntilSeated(page, [2, 3]);
  await expect(page.getByRole('button', { name: /Teams need an even number/ })).toBeDisabled();
  if (process.env.MODES_SHOTS) {
    await page.screenshot({ path: `${process.env.MODES_SHOTS}/lobby-odd.png`, fullPage: true });
  }

  await addBotsUntilSeated(page, [4]);
  await page.getByRole('button', { name: 'Start Game' }).click();

  const teams = page.getByRole('list', { name: 'Team scores' }).first();
  await expect(teams.getByRole('listitem')).toHaveCount(2);
  await expect(teams).toContainText('TeamHost');
  if (process.env.MODES_SHOTS) {
    await page.screenshot({ path: `${process.env.MODES_SHOTS}/in-game.png`, fullPage: true });
  }
});

test('Claydreams deck: host picks it and the dealt hand comes from it', async ({ page }) => {
  await skipFirstGameGuide(page);
  await createTableFromHome(page, 'ClayHost', async () => {
    await page.getByRole('radio', { name: /^Claydreams/ }).click();
  });

  await addBotsUntilSeated(page, [2, 3]);
  await page.getByRole('button', { name: 'Start Game' }).click();

  const handImages = page.getByTestId(TEST_IDS.cardTile).locator('img');
  await expect(handImages.first()).toBeVisible();

  const cardIds = await getHandCardIds(page);
  expect(cardIds.length).toBeGreaterThan(0);
  expect(cardIds.every((id) => id.startsWith(CARD_DECKS.claydreams.cardIdPrefix))).toBe(true);

  const sources = await handImages.evaluateAll((imgs) =>
    imgs.map((img) => (img as HTMLImageElement).src),
  );
  expect(sources.length).toBeGreaterThan(0);
  expect(sources.every((src) => src.includes(`/${CARD_DECKS.claydreams.cardIdPrefix}`))).toBe(true);
  if (process.env.MODES_SHOTS) {
    await page.screenshot({ path: `${process.env.MODES_SHOTS}/claydreams.png`, fullPage: true });
  }
});
