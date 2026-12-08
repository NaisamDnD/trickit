import { expect, test } from '@playwright/test';
import { TEST_IDS } from '../src/lib/test-ids';
import {
  addBotsUntilSeated,
  assertNoHorizontalOverflow,
  attachErrorCollector,
  createTableFromHome,
  skipFirstGameGuide,
} from './helpers';

test.describe('Spectator mode', () => {
  test('second browser context joins as a watcher, switches in lobby, sees game advance, and has no action buttons', async ({
    browser,
  }) => {
    const hostCtx = await browser.newContext();
    const watcherCtx = await browser.newContext();
    await skipFirstGameGuide(hostCtx);
    await skipFirstGameGuide(watcherCtx);

    const hostPage = await hostCtx.newPage();
    const watcherPage = await watcherCtx.newPage();
    const hostErr = attachErrorCollector(hostPage);
    const watcherErr = attachErrorCollector(watcherPage);

    try {
      const roomCode = await createTableFromHome(hostPage, 'HostAlice');
      await addBotsUntilSeated(hostPage, [2, 3]);

      // Second context joins as a watcher from the room entry gate.
      await watcherPage.goto(`/room/${roomCode}`);
      await expect(watcherPage.locator('#invite-nickname')).toBeVisible();
      await watcherPage.locator('#invite-nickname').fill('Spectra');
      const watchBtn = watcherPage.getByRole('button', { name: 'Watch', exact: true });
      await expect(watchBtn).toBeEnabled();
      await watchBtn.click();

      // Watcher lobby view: badge, header watcher count, Take a seat, no ready/start buttons.
      await expect(watcherPage.getByTestId(TEST_IDS.watchingBadge)).toBeVisible();
      await expect(watcherPage.getByTestId(TEST_IDS.watcherCount)).toHaveText('1 watching');
      await expect(watcherPage.getByTestId(TEST_IDS.takeSeatBtn)).toBeVisible();
      await expect(watcherPage.getByRole('button', { name: 'Mark Ready' })).toHaveCount(0);
      await expect(watcherPage.getByRole('button', { name: 'Start Game' })).toHaveCount(0);
      await expect(hostPage.getByTestId(TEST_IDS.watcherCount)).toHaveText('1 watching');
      await expect(hostPage.getByText('Seated Players (3 /')).toBeVisible();

      // Lobby seat switching: watcher takes a seat, then switches back to watching.
      await watcherPage.getByTestId(TEST_IDS.takeSeatBtn).click();
      await expect(watcherPage.getByText('Seated Players (4 /')).toBeVisible();
      await expect(watcherPage.getByTestId(TEST_IDS.watchingBadge)).toHaveCount(0);
      await watcherPage.getByTestId(TEST_IDS.watchInsteadBtn).click();
      await expect(watcherPage.getByTestId(TEST_IDS.watchingBadge)).toBeVisible();
      await expect(watcherPage.getByText('Seated Players (3 /')).toBeVisible();

      await assertNoHorizontalOverflow(watcherPage, 'watcher-lobby');

      // Start the game with 3 seated players (HostAlice + 2 bots) and Spectra watching.
      await hostPage.getByRole('button', { name: 'Start Game' }).click();

      // HostAlice is seat 0 -> Storyteller in round 1.
      await expect(hostPage.getByText('You Are the Storyteller!')).toBeVisible();

      // Watcher sees Vesper, the board, and storyteller wait state — no hand or action bar.
      await expect(watcherPage.getByTestId(TEST_IDS.watchingBadge)).toBeVisible();
      await expect(watcherPage.getByLabel('Vesper, the Lantern-Keeper')).toBeVisible();
      await expect(watcherPage.getByTestId(TEST_IDS.lanternTrailBoard).first()).toBeVisible();
      await expect(watcherPage.getByText(/Your Hand \(/)).toHaveCount(0);
      await expect(watcherPage.getByRole('button', { name: 'Lock Clue & Card' })).toHaveCount(0);
      await expect(watcherPage.getByTestId(TEST_IDS.mobileActionBar)).toHaveCount(0);

      // Host submits a clue -> bots auto-submit decoys -> advances to VOTING -> bots vote -> ROUND_RESULTS.
      await hostPage.getByTestId(TEST_IDS.cardTile).locator('button[aria-pressed]').first().click();
      await hostPage.getByPlaceholder(/Type your clue/i).fill('Lanterns over the mist');
      await hostPage.getByRole('button', { name: 'Lock Clue & Card' }).click();

      // Watcher sees the clue and eventually the round results with revealed cards and scores.
      await expect(watcherPage.getByText('Lanterns over the mist')).toBeVisible();
      await expect(watcherPage.getByRole('button', { name: /Submit .*Card/ })).toHaveCount(0);
      await expect(watcherPage.getByRole('button', { name: 'Confirm Vote' })).toHaveCount(0);
      await expect(watcherPage.getByTestId(TEST_IDS.mobileActionBar)).toHaveCount(0);

      await expect(watcherPage.getByText('Round 1 Results')).toBeVisible({ timeout: 25_000 });
      await expect(watcherPage.getByTestId(TEST_IDS.cardTile)).toHaveCount(5);
      await expect(watcherPage.getByText('Points Earned This Round')).toBeVisible();
      await expect(watcherPage.getByRole('button', { name: 'Next Round' })).toHaveCount(0);
      await expect(watcherPage.getByTestId(TEST_IDS.mobileActionBar)).toHaveCount(0);

      await assertNoHorizontalOverflow(watcherPage, 'watcher-round-results');

      expect(hostErr.errors, `Host errors:\n${hostErr.errors.join('\n')}`).toEqual([]);
      expect(watcherErr.errors, `Watcher errors:\n${watcherErr.errors.join('\n')}`).toEqual([]);
    } finally {
      await hostCtx.close();
      await watcherCtx.close();
    }
  });
});
