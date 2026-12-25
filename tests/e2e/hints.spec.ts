import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { withGame } from './open';

// What each hint waits for is tested in tests/ui/hints.test.ts. Here: the game tells them what the
// player did, and it is still known after a reload.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 } });

const { hints } = text;

const steps = (page: Page, moveZ: number, count: number): Promise<void> =>
  page.evaluate(
    ([moveZ, count]) => {
      for (let t = 0; t < count!; t++) window.undertow!.step({ held: true, moveX: 0, moveZ: moveZ! });
    },
    [moveZ, count],
  );

test('a hint goes once its thing is done, and stays away', async ({ page }) => {
  await withGame(page, 'debug=paused&save', async () => {
    const line = page.locator('#hint');
    await expect(line).toHaveText(hints.drag);
    await steps(page, 0.5, 30);
    await expect(line).toHaveClass('gone');

    await page.evaluate(() => (window.undertow!.state.sand = 100));
    await steps(page, 0, 6);
    await expect(line).toHaveText(hints.shop);
    await page.getByRole('button', { name: /^Moon/ }).click();
    await page.getByRole('button', { name: 'Close' }).click();
    await steps(page, 0, 6);
    await expect(line).toHaveClass('gone');

    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    await steps(page, 0, 12);
    await expect(line).toHaveClass('gone');
    await expect(line).not.toHaveText(hints.drag);
    await expect(line).not.toHaveText(hints.shop);
  });
});
