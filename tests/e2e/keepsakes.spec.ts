import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { VERSION } from '../../src/save/format';
import { withGame } from './open';

// The shelf, and a find on the screen. The clock stands still. Which keepsakes a hamlet leaves, and the gold of a full
// set, are in tests/sim/keepsakes.test.ts and tests/save/keepsakes.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 844 } });

/** So many metres on, the first hamlet of coast 0 has come as a whole and the cliff is still far. */
const METRES = 39;
const OWN = `debug=paused&seed=0&metres=${METRES}&save`;

/** Takes the cliff and all on it away behind the first hamlet, and goes on until it has fallen. */
const takeHamlet = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const game = window.undertow!;
    const { state } = game;
    const { hamlets, world, moon } = state;
    moon.x = moon.targetX = hamlets.x[0]!;
    game.camera.follow(hamlets.x[0]!);
    const carve = (row: number): void => {
      for (let i = 12 * 240; i < row * 240; i++) {
        if (world.rock[i]! <= 10 && world.capTop[i] === 0) continue;
        world.bed[i] = world.rock[i] = world.floor[i]!;
        world.water[i] = Math.max(0, 9 - world.floor[i]!);
        world.health[i] = world.capTop[i] = world.capBottom[i] = world.capSpeed[i] = 0;
      }
    };
    const front = () => hamlets.row[0]! - state.offset;
    const until = (stage: number): void => {
      for (let t = 0; hamlets.stage[0] !== stage && t < 4000; t++) game.step({ held: true, moveX: 0, moveZ: 0 });
    };
    carve(front() - 5);
    until(3);
    carve(front() + 30);
    until(4);
    game.draw();
    return hamlets.stage[0]!;
  });

const found = (page: Page): Promise<number[]> =>
  page.evaluate(() => [...window.undertow!.state.keepsakes.keys()].filter((n) => window.undertow!.state.keepsakes[n]));

const size = async (page: Page, selector: string): Promise<[number, number]> => {
  const box = (await page.locator(selector).first().boundingBox())!;
  return [box.width, box.height];
};

test('a find is seen and said, and opens a shelf on the distance counter that is kept over a reload', async ({ page }) => {
  await withGame(page, OWN, async () => {
    const opener = page.locator('#distance button');
    // Nothing on the shelf: the counter is a number and no more.
    await expect(opener).toBeHidden();
    await expect(page.locator('#distance')).not.toHaveClass(/openable/);
    expect(await takeHamlet(page)).toBe(4);
    const had = await found(page);
    expect(had.length).toBeGreaterThanOrEqual(2);
    // Boxes in the bay where it stood, and words for those who cannot see them.
    expect(await page.evaluate(() => window.undertow!['finds'].count)).toBe(had.length);
    await page.evaluate(() => {
      for (let t = 0; t < 600; t++) window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
    });
    expect(await page.evaluate(() => window.undertow!['finds'].count)).toBe(0);
    await expect(opener).toBeVisible();
    await expect(opener).toHaveAccessibleName(`Open the shelf. Keepsakes: ${had.length}. Something new.`);
    for (const side of await size(page, '#distance button')) expect(side).toBeGreaterThanOrEqual(44);

    await opener.focus();
    await page.keyboard.press('Enter');
    const shelf = page.getByRole('dialog', { name: 'Shelf' });
    await expect(shelf).toBeVisible();
    await expect(opener).toHaveAccessibleName(`Open the shelf. Keepsakes: ${had.length}.`);
    // Only the set of this sea, with a place for each of its twelve.
    await expect(shelf.locator('.thing')).toHaveCount(had.length);
    await expect(shelf.locator('.gap')).toHaveCount(12 - had.length);
    await expect(shelf.locator('.count')).toHaveText(`${had.length} of 12. All 12: gold +10%.`);
    for (const side of await size(page, '#shelf .thing')) expect(side).toBeGreaterThanOrEqual(44);
    for (const side of await size(page, '#shelf .close')) expect(side).toBeGreaterThanOrEqual(44);
    // Each picture is in its place, and not where the bay is.
    const astray = await shelf.evaluate((el) =>
      [...el.querySelectorAll('canvas')].filter((picture) => {
        const at = picture.getBoundingClientRect();
        const own = picture.parentElement!.getBoundingClientRect();
        return at.left < own.left - 1 || at.top < own.top - 1 || at.right > own.right + 1 || at.bottom > own.bottom + 1;
      }).length,
    );
    expect(astray).toBe(0);
    expect(await shelf.locator('.thing canvas').first().evaluate((picture) => picture.getBoundingClientRect().width)).toBe(56);
    const small = await shelf.evaluate((el) =>
      [el, ...el.querySelectorAll('*')].filter(
        (node) => node.textContent?.trim() && parseFloat(getComputedStyle(node).fontSize) < 16,
      ).length,
    );
    expect(small).toBe(0);
    // The keyboard is on the chosen one, and goes from one to the next, and its line is shown.
    await expect(shelf.locator('.thing').first()).toBeFocused();
    const name = shelf.locator('.chosen h3');
    const first = await name.textContent();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(name).not.toHaveText(first!);
    expect(await shelf.locator('.chosen p').textContent()).toMatch(/\S+ \S+/);
    // The coast is never under it.
    const [bay, panel] = await Promise.all([page.locator('canvas[role="application"]').boundingBox(), shelf.boundingBox()]);
    expect(bay!.y + bay!.height).toBeLessThanOrEqual(panel!.y + 1);
    await page.keyboard.press('Escape');
    await expect(shelf).toBeHidden();
    await expect(opener).toBeFocused();
    // Closed, it keeps no pictures, and the bay is the one canvas of the page.
    await expect(page.locator('canvas')).toHaveCount(1);

    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await found(page)).toEqual(had);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('undertow.save')!).version)).toBe(VERSION);
    await opener.click();
    await expect(shelf.locator('.thing')).toHaveCount(had.length);
  });
});

test('beside the coast on a wide screen, and never at once with the shop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await withGame(page, OWN, async () => {
    await takeHamlet(page);
    await page.evaluate(() => {
      window.undertow!.state.sand = 1000;
      for (let t = 0; t < 360; t++) window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
    });
    await expect(page.locator('#news')).not.toBeEmpty();
    await page.locator('#distance button').click();
    const shelf = page.locator('#shelf');
    const [bay, panel] = await Promise.all([page.locator('canvas[role="application"]').boundingBox(), shelf.boundingBox()]);
    expect(bay!.x + bay!.width).toBeLessThanOrEqual(panel!.x + 1);
    await page.locator('#systems [data-system="moon"]').click();
    await expect(shelf).toBeHidden();
    await expect(page.locator('#shop')).toBeVisible();
    await page.locator('#distance button').click();
    await expect(page.locator('#shop')).toBeHidden();
    await expect(shelf).toBeVisible();
  });
});

test('a find is said to screen readers by name', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await takeHamlet(page);
    const said = await page.evaluate(() => {
      const news = document.querySelector('#news')!;
      let all = news.textContent!;
      for (let t = 0; t < 400; t++) {
        window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
        all += ` ${news.textContent}`;
      }
      return all;
    });
    expect(said).toContain('Left behind: ');
  });
});

test('a game from before them says at once what its fallen hamlets have left', async ({ page }) => {
  const old = readFileSync(new URL('../save/version-10.json', import.meta.url), 'utf8').trim();
  await page.addInitScript((text) => localStorage.setItem('undertow.save', text), old);
  await withGame(page, 'debug=paused&save', async () => {
    const had = await found(page);
    expect(had.length).toBeGreaterThanOrEqual(4);
    await expect(page.locator('#distance button')).toHaveAccessibleName(
      `Open the shelf. Keepsakes: ${had.length}. Something new.`,
    );
    await page.evaluate(() => window.undertow!.step({ held: true, moveX: 0, moveZ: 0 }));
    await expect(page.locator('#news')).toContainText('Left behind: ');
  });
});
