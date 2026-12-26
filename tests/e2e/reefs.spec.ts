import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse } from './hands';
import { moonNow, setReef, withGame } from './open';

// Reef seeds under real presses, and pearls at the top. The clock stands still, as in boulders.spec.ts. What
// the hand does in detail is in tests/ui/carry.test.ts, and what reefs do in tests/sim/reefs.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

const OWN = 'debug=paused&save';
/** A little over 0.4 s. */
const HOLD = 26;

const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

/** Gives the player so many seeds, and lets the game see them. The moon is no longer left to itself. */
async function own(page: Page, seeds: number): Promise<void> {
  await page.evaluate((seeds) => {
    // All other hints are known.
    window.undertow!['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'push', 'boulder', 'travel']);
    window.undertow!.state.upgrades['reef.seed'] = seeds;
    window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
  }, seeds);
  await play(page, 6);
}

/** Where the reefs lie. */
const reefs = (page: Page): Promise<number[][]> =>
  page.evaluate(() => {
    const { count, x, z } = window.undertow!.state.reefs;
    return Array.from({ length: count }, (_, k) => [x[k]!, z[k]!]);
  });

const seen = (page: Page, [x, z]: readonly number[]): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([x, z]) => {
      const { camera, state } = window.undertow!;
      const i = z! * 240 + x!;
      return camera.project(x! + 0.5, state.world.rock[i]! - state.world.coral[i]! / 2, z! + 0.5);
    },
    [x!, z!],
  );

for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
  test(`a ${name} drags a seed from its hand to the bed, moves it, and leaves a rooted reef`, async ({ page }) => {
    await withGame(page, OWN, async () => {
      const hand = await handOf(page);
      const button = page.locator('#seeds');
      await expect(button).toBeHidden();
      await own(page, 2);
      await expect(button).toBeVisible();
      await expect(page.locator('#hand')).toBeHidden();
      await expect(button).toHaveText('2');
      await expect(page.locator('#hint')).toHaveText(text.hints.reef);

      const box = (await button.boundingBox())!;
      const before = await moonNow(page);
      await hand.down(box.x + 24, box.y + 24);
      await play(page, 2);
      const over = await seen(page, [110, 26]);
      await hand.move(over.x, over.y);
      await play(page, 10);
      await expect(button).toHaveText('1');
      const rest = await page.evaluate(() => window.undertow!['carry'].held()!.rest);
      expect(rest).not.toBeNull();
      await hand.up();
      await play(page, 6);
      expect(await reefs(page)).toEqual([[rest!.x, rest!.z]]);
      await expect(page.locator('#hint')).toHaveClass('gone');

      // Held for a moment it comes along again, as long as it is a seed.
      const lies = await seen(page, [rest!.x, rest!.z]);
      await hand.down(lies.x, lies.y);
      await play(page, HOLD);
      expect(await reefs(page)).toEqual([]);
      const to = await seen(page, [134, 28]);
      await hand.move(to.x, to.y);
      await hand.up();
      await play(page, 1);
      const [planted] = await reefs(page);
      expect(planted![0]).toBeGreaterThan(rest!.x + 10);
      const after = await moonNow(page);
      expect([after.targetX, after.targetZ]).toEqual([before.targetX, before.targetZ]);

      await setReef(page, 0, 4);
      const stands = await seen(page, planted!);
      await hand.down(stands.x, stands.y);
      await play(page, HOLD);
      await hand.up();
      await play(page, 1);
      expect(await reefs(page)).toEqual([planted]);
      await expect(page.locator('#hint')).toHaveText(text.reefs.rooted);

      // A tap plants the other one under the moon.
      await hand.down(box.x + 24, box.y + 24);
      await play(page, 2);
      await hand.up();
      await play(page, 6);
      expect(await reefs(page)).toHaveLength(2);
      await expect(button).toBeHidden();
    });
  });
}

test('a page that is loaded again in the middle of a drag keeps the seed and the reefs', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await own(page, 2);
    const hand = await mouse(page);
    const button = page.locator('#seeds');
    await button.focus();
    await page.keyboard.press('Enter');
    await play(page, 1);
    const planted = await reefs(page);
    expect(planted).toHaveLength(1);
    await setReef(page, 0, 6);
    const box = (await button.boundingBox())!;
    await hand.down(box.x + 24, box.y + 24);
    await play(page, 2);
    await hand.move(200, 460);
    await play(page, 3);
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await reefs(page)).toEqual(planted);
    await expect(button).toHaveText('1');
    expect(await page.evaluate(() => {
      const { reefs, world } = window.undertow!.state;
      return world.coral[reefs.z[0]! * 240 + reefs.x[0]!];
    })).toBe(6);
    await page.mouse.up();
  });
});

test('pearls stand at the top from the first one on, and fit on every phone', async ({ page }) => {
  await withGame(page, OWN, async () => {
    const pearls = page.locator('#pearls');
    await page.evaluate(() => {
      const { state } = window.undertow!;
      [state.sand, state.gold] = [999_999, 9_999];
    });
    await play(page, 6);
    await expect(page.locator('#gold')).toBeVisible();
    await expect(pearls).toBeHidden();
    await page.evaluate(() => (window.undertow!.state.pearls = 1));
    await play(page, 6);
    await expect(pearls).toHaveText('1pearls');
    await page.evaluate(() => (window.undertow!.state.pearls = 1234));
    for (const width of [320, 360, 390, 430, 480, 1280]) {
      await page.setViewportSize({ width, height: 760 });
      await play(page, 6);
      const boxes = await page.locator('header > *:visible').evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
      expect(boxes.length).toBeGreaterThanOrEqual(4);
      boxes.forEach((a, i) => {
        expect(a.left, `at ${width}`).toBeGreaterThanOrEqual(0);
        expect(a.right, `at ${width}`).toBeLessThanOrEqual(width);
        boxes.slice(i + 1).forEach((b) =>
          expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `at ${width}`).toBe(true));
      });
    }
    // All spent, they stay.
    await page.evaluate(() => {
      window.undertow!.state.pearls = 15;
      window.undertow!['commands'].push({ type: 'buy', id: 'boulder.smooth' });
    });
    await play(page, 6);
    await expect(pearls).toBeVisible();
    await expect(pearls).toHaveText('0pearls');
  });
});
