import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse, type Hand } from './hands';
import { difference, moonNow, withGame } from './open';

// The Tide memory under a real hand: bought, taught by a swing, shown by the moon, and there again after a
// reload. The clock stands still, as in reefs.spec.ts. What is recorded is tested in tests/sim/memory.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

const OWN = 'debug=paused&save';

const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

const repeats = (page: Page): Promise<boolean> =>
  page.evaluate(() => window.undertow!.state.memory.playing);

/** Swings the moon with the hand, from the deep to the cliff and back, at about the pace of the water. */
async function swing(page: Page, hand: Hand, times: number): Promise<void> {
  const rows = { deep: 11, cliff: 44 };
  let [x, y] = [195, 400];
  await hand.down(x, y);
  for (let k = 0; k < times * 2; k++) {
    for (let part = 1; part <= 6; part++) {
      const share = (1 - Math.cos((Math.PI * part) / 6)) / 2;
      const row = k % 2 === 0
        ? rows.deep + (rows.cliff - rows.deep) * share
        : rows.cliff - (rows.cliff - rows.deep) * share;
      // Where the finger must be for that row, as the camera stands now.
      const to = await page.evaluate(
        ({ x, y, row }) => {
          const { camera, state } = window.undertow!;
          const [out, more] = [new Float64Array(2), new Float64Array(2)];
          camera.drag(x, y, x + 10, y, out);
          camera.drag(x, y, x, y + 10, more);
          const [a, b, c, d] = [out[0]! / 10, more[0]! / 10, out[1]! / 10, more[1]! / 10];
          const go = row - state.moon.targetZ;
          const det = a * d - b * c;
          return { x: x + (-b * go) / det, y: y + (a * go) / det };
        },
        { x, y, row },
      );
      [x, y] = [to.x, to.y];
      await hand.move(x, y);
      await play(page, 11);
    }
  }
}

for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
  test(`with a ${name}: buy it, swing, let go, and the moon repeats it, also after a reload`, async ({ page }) => {
    await withGame(page, OWN, async () => {
      const hint = page.locator('#hint');
      await page.evaluate(() => {
        const { state } = window.undertow!;
        window.undertow!['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'push', 'boulder', 'reef', 'travel']);
        state.resonance.level = 2;
        // Enough earned for Deep memory too, which still waits for the first.
        state.sand = 41_000;
      });
      await play(page, 6);
      // It is a row of the moon, so there is no new button.
      const moon = page.locator('#systems [data-system="moon"]');
      await moon.click();
      await expect(page.getByRole('heading', { name: 'Tide memory' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Night tide' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Deep memory' })).toHaveCount(0);
      await page.getByRole('button', { name: /^Buy Tide memory/ }).click();
      await play(page, 6);
      await expect(page.getByRole('heading', { name: 'Deep memory' })).toHaveCount(1);
      if (process.env.MEMORY_SHOTS) await page.screenshot({ path: `${process.env.MEMORY_SHOTS}/shop-${name}.png` });
      await moon.click();
      await play(page, 6);
      await expect(hint).toHaveText(text.hints.memory);
      await expect(hint).not.toHaveClass(/gone/);

      const hand = await handOf(page);
      await swing(page, hand, 6);
      expect(await page.evaluate(() => window.undertow!.state.memory.count)).toBe(4);
      expect(await repeats(page)).toBe(false);
      await play(page, 1);
      if (process.env.MEMORY_SHOTS) await page.screenshot({ path: `${process.env.MEMORY_SHOTS}/held-${name}.png` });
      await hand.up();
      await play(page, 31);
      expect(await repeats(page)).toBe(true);
      await play(page, 90);
      // The line has done its work, and nothing else says a word about it.
      await expect(hint).toHaveClass(/gone/);
      if (process.env.MEMORY_SHOTS) await page.screenshot({ path: `${process.env.MEMORY_SHOTS}/repeats-${name}.png` });

      // Her colour is all that tells it, so it must be plain to see: here in the same water at the same place.
      const now = await page.locator('canvas').screenshot();
      await page.evaluate(() => {
        window.undertow!['effects'].repeat = 0;
        window.undertow!.draw();
      });
      expect(await difference(page, now, await page.locator('canvas').screenshot())).toBeGreaterThan(0.1);

      await page.evaluate(() => window.undertow!.save());
      const kept = await page.evaluate(() => JSON.stringify(window.undertow!.state.memory));
      await page.reload();
      await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
      expect(await page.evaluate(() => JSON.stringify(window.undertow!.state.memory))).toBe(kept);
      await play(page, 30);
      expect(await repeats(page)).toBe(true);

      // A press takes her at once, where she is, and a tap leaves what she remembers.
      const again = await handOf(page);
      const before = await moonNow(page);
      await again.down(195, 400);
      await play(page, 1);
      const taken = await moonNow(page);
      expect([taken.targetX, taken.targetZ]).toEqual([before.targetX, before.targetZ]);
      expect(await repeats(page)).toBe(false);
      await play(page, 20);
      await again.up();
      await play(page, 31);
      expect(await repeats(page)).toBe(true);
      const { memory } = await page.evaluate(() => JSON.parse(localStorage.getItem('undertow.save')!));
      expect(await page.evaluate(() => [...window.undertow!.state.memory.points])).toEqual(memory.points);
    });
  });
}

test('Night tide pays for more hours away', async ({ page }) => {
  const [T, HOUR] = [Date.parse('2030-05-01T12:00:00Z'), 3_600_000];
  await page.clock.setFixedTime(T);
  await withGame(page, OWN, async () => {
    await page.evaluate(() => {
      const game = window.undertow!;
      game.state.upgrades['memory.sleep'] = 3;
      for (let t = 0; t < 90 * 60; t++) game.step({ held: false, moveX: 0, moveZ: 0 });
      game.purchased();
    });
    const { away, progress } = await page.evaluate(() => JSON.parse(localStorage.getItem('undertow.save')!));
    await page.clock.setFixedTime(T + 50 * HOUR);
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    const sand = await page.evaluate(() => window.undertow!.state.sand);
    expect(sand).toBeCloseTo(progress.sand + away.idle.sand * 10 * 3600 * 0.5, 4);
  });
});
