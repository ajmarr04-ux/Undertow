import { expect, test, type Page } from '@playwright/test';
import { difference, withGame } from './open';

// Buildings in the picture, and in the save of a real browser. The clock stands still. What they do is in
// tests/sim/buildings.test.ts and tests/sim/wood.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 } });

const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step({ held: true, moveX: 0, moveZ: 0 });
    game.draw();
  }, steps);

/** How many there are, how many of those fall, and how many pieces float. */
const count = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const { buildings, wood } = window.undertow!.state;
    return [buildings.count, buildings.falling.filter((steps) => steps > 0).length, wood.count];
  });

const canvas = (page: Page): Promise<Buffer> => page.locator('canvas').first().screenshot();

/** The first ones lose the ground under them. */
const topple = (page: Page, many: number): Promise<void> =>
  page.evaluate((many) => {
    for (let k = 0; k < many; k++) window.undertow!.state.buildings.base[k]! += 20;
  }, many);

test('buildings stand, fall and float in the picture, and a reload brings all of them back', async ({ page }) => {
  await withGame(page, 'buildings=40&debug=paused&save', async () => {
    await play(page, 2);
    expect(await count(page)).toEqual([40, 0, 0]);
    const standing = await canvas(page);
    // The same picture without them.
    await page.evaluate(() => {
      const { state } = window.undertow!;
      state.buildings.count = 0;
      window.undertow!.draw();
      state.buildings.count = 40;
    });
    expect(await difference(page, standing, await canvas(page))).toBeGreaterThan(0.5);

    await topple(page, 24);
    await play(page, 200);
    await topple(page, 8);
    await play(page, 10);
    const [, falling, floating] = await count(page);
    expect(falling).toBeGreaterThan(3);
    expect(floating).toBeGreaterThan(20);
    const before = await page.evaluate(() => {
      const { state } = window.undertow!;
      window.undertow!.purchased();
      return JSON.stringify([state.buildings, state.wood, [...state.world.ruin], state.gold]);
    });
    const seen = await canvas(page);
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    const after = await page.evaluate(() => {
      const { state } = window.undertow!;
      window.undertow!.draw();
      return JSON.stringify([state.buildings, state.wood, [...state.world.ruin], state.gold]);
    });
    expect(after).toBe(before);
    expect(await difference(page, seen, await canvas(page))).toBeLessThan(3);
    await play(page, 60);
  });
});

test('a new game has none in sight yet', async ({ page }) => {
  await withGame(page, 'debug=paused&save', async () => {
    await play(page, 60);
    expect(await count(page)).toEqual([0, 0, 0]);
  });
});
