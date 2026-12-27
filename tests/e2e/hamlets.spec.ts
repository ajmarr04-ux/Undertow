import { expect, test, type Page } from '@playwright/test';
import { withGame } from './open';

// A hamlet in the picture, with its sign, and a reload while its people leave. The clock stands still. What the hamlets
// do is in tests/sim/hamlets.test.ts, and that everybody leaves in time in tests/sim/leaving.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 844 } });

/** So many metres on, the first hamlet of coast 0 has come as a whole and the cliff is still far. */
const METRES = 39;

const LEAVING = 2;

const lanterns = (page: Page): Promise<{ stage: number; people: number; walking: number }> =>
  page.evaluate(() => {
    const { stage, lanterns } = window.undertow!.state.hamlets;
    const waits = [...lanterns.wait.subarray(0, lanterns.count)];
    return { stage: stage[0]!, people: waits.length, walking: waits.filter((wait) => wait === 0).length };
  });

const saved = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const { hamlets, buildings, world } = window.undertow!.state;
    return JSON.stringify([hamlets, buildings, [...world.post]]);
  });

test('a hamlet has a sign that can be read on a phone, and a reload finds its people still leaving', async ({ page }) => {
  await withGame(page, `debug=paused&seed=0&metres=${METRES}&save`, async () => {
    await page.evaluate(() => {
      const game = window.undertow!;
      const { moon, hamlets } = game.state;
      moon.x = moon.targetX = hamlets.x[0]!;
      game.camera.show('facing');
      game.camera.follow(hamlets.x[0]!);
      game.step({ held: true, moveX: 0, moveZ: 0 });
      game.draw();
    });
    const sign = page.locator('.sign:visible');
    await expect(sign).toHaveCount(1);
    await expect(sign).toHaveText(/^[A-Z][a-z]+$/);
    const name = await sign.textContent();
    const box = (await sign.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(await sign.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
    // It never takes a touch that is meant for the sea.
    expect(await sign.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    expect(await lanterns(page)).toEqual({ stage: 1, people: 0, walking: 0 });

    // The sea takes the edge of its ground.
    await page.evaluate(() => {
      const { hamlets, offset, world } = window.undertow!.state;
      const front = hamlets.row[0]! - offset;
      for (let x = hamlets.x[0]! - 4; x < hamlets.x[0]! + 4; x++) world.health[(front - 7) * 240 + x] = 0.5;
      for (let t = 0; t < 20_000 && [...hamlets.lanterns.wait].filter((wait) => wait > 0).length !== 3; t++) {
        window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
      }
      window.undertow!.draw();
    });
    const before = await lanterns(page);
    expect(before.stage).toBe(LEAVING);
    expect(before.walking).toBeGreaterThan(0);
    expect(before.people).toBeGreaterThan(before.walking);
    await page.evaluate(() => window.undertow!.purchased());
    const state = await saved(page);
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await saved(page)).toBe(state);
    await page.evaluate(() => {
      const game = window.undertow!;
      game.camera.follow(game.state.hamlets.x[0]!);
      game.draw();
    });
    await expect(sign).toHaveText(name!);
    await page.evaluate(() => {
      for (let t = 0; t < 1200; t++) window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
    });
    expect(await lanterns(page)).toEqual({ stage: 3, people: 0, walking: 0 });
  });
});

test('at the edge of the screen all of the name can still be read', async ({ page }) => {
  await withGame(page, `debug=paused&seed=0&metres=${METRES}`, async () => {
    const seen = await page.evaluate(() => {
      const game = window.undertow!;
      game.camera.show('corner');
      const places: number[][] = [];
      for (let x = 0; x < 240; x += 4) {
        game.camera.follow(x);
        game.draw();
        const sign = document.querySelector<HTMLElement>('.sign')!;
        if (sign.hidden) continue;
        const { left, right } = sign.getBoundingClientRect();
        places.push([left, right]);
      }
      return places;
    });
    // In some of the ways to look it is out of the picture, and then it is not there.
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.length).toBeLessThan(60);
    expect(Math.min(...seen.map(([left]) => left!))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...seen.map(([, right]) => right!))).toBeLessThanOrEqual(390);
  });
});
