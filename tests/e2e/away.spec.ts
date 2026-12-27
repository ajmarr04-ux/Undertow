import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { VERSION } from '../../src/save/format';
import { withGame } from './open';

// Coming back after time away. The browser's clock of the day is set by hand. The game is paused and
// takes each step when told to, so nothing but the time away can add to the sand.

const KEY = 'undertow.save';
const OWN = 'debug=paused&save';
const HOUR = 3_600_000;
const T = Date.parse('2030-05-01T12:00:00Z');
const TITLE = 'While you were away, the sea brought in';
/** What a unit of loose sand is worth in the deep. */
const { value: UNIT } = JSON.parse(readFileSync('src/content/sand.json', 'utf8')) as { value: number };

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

const ready = (page: Page) => expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');

/** Another visit, when the clock says `now`. */
const visit = async (page: Page, now: number) => {
  await page.clock.setFixedTime(now);
  await page.reload();
  await ready(page);
};

/** Leaves the moon alone for long enough that the sea has an idle rate. Saves as for a purchase. */
const leaveAlone = (page: Page) =>
  page.evaluate(() => {
    const game = window.undertow!;
    for (let t = 0; t < 90 * 60; t++) game.step({ held: false, moveX: 0, moveZ: 0 });
    game.draw();
    game.purchased();
  });

const sand = (page: Page) => page.evaluate(() => window.undertow!.state.sand);
const saved = (page: Page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY);

test('time away pays once, in sand and gold, and leaves the coast as it was', async ({ page }) => {
  await page.clock.setFixedTime(T);
  await withGame(page, OWN, async () => {
    const screen = page.getByRole('dialog', { name: TITLE });
    const button = page.getByRole('button', { name: 'Carry on' });
    await expect(screen).toBeHidden();
    await leaveAlone(page);
    // The free moon earned, and its slabs teach nothing: the first line of help still stands.
    expect(await sand(page)).toBeGreaterThan(250 * UNIT);
    await expect(page.locator('#hint')).toContainText('Drag the moon');

    const before = await saved(page);
    expect(before.away.at).toBe(T);
    const rate = before.away.idle.sand as number;
    expect(rate).toBeGreaterThan(5 * UNIT);

    // A few seconds are no time away.
    await visit(page, T + 30_000);
    await expect(screen).toBeHidden();
    expect(await sand(page)).toBe(before.progress.sand);

    await visit(page, T + 2 * HOUR);
    const paid = before.progress.sand + rate * (2 * 3600 - 30) * 0.5;
    expect(await sand(page)).toBeCloseTo(paid, 4);
    const gained = Math.floor(paid - before.progress.sand).toLocaleString('en-US');
    await expect(screen).toContainText(`${gained} sand`);
    // Paid and saved at once, and not a bit of the coast has moved.
    const after = await saved(page);
    expect([after.away.at, after.progress.sand]).toEqual([T + 2 * HOUR, await sand(page)]);
    expect(after.coast).toEqual(before.coast);
    // By keyboard.
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(screen).toBeHidden();
    await expect(page.locator('canvas')).toBeFocused();

    // Again and again, and with the clock gone back most of a day and forward again.
    for (const now of [2 * HOUR, 2 * HOUR, -20 * HOUR, 2 * HOUR]) {
      await visit(page, T + now);
      await expect(screen).toBeHidden();
      expect(await sand(page)).toBe(after.progress.sand);
    }

    // Far ahead pays for 4 hours and no more. By touch.
    await visit(page, T + 1000 * HOUR);
    expect(await sand(page)).toBeCloseTo(after.progress.sand + rate * 4 * 3600 * 0.5, 4);
    await button.tap();
    await expect(screen).toBeHidden();

    // A code pays for no time, however old it is, and takes the screen of another game away.
    const code = await page.evaluate(() => window.undertow!.code());
    await visit(page, T + 2000 * HOUR);
    await expect(screen).toBeVisible();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('textbox', { name: 'Paste a code' }).fill(code!);
    for (let k = 0; k < 2; k++) await page.getByRole('button', { name: 'Use code' }).click();
    const restored = await sand(page);
    await page.keyboard.press('Escape');
    await expect(screen).toBeHidden();
    await visit(page, T + 3000 * HOUR);
    await expect(screen).toBeHidden();
    expect(await sand(page)).toBe(restored);
  });
});

test('a hidden tab is time away, and another tab is not paid for twice', async ({ page, context }) => {
  await context.clock.setFixedTime(T);
  await withGame(page, OWN, async () => {
    await leaveAlone(page);
    const hide = (on: Page, hidden: boolean) =>
      on.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    const screen = page.getByRole('dialog', { name: TITLE });
    await page.evaluate(() => window.undertow!.pause(false));
    await hide(page, true);
    await context.clock.setFixedTime(T + HOUR);
    const before = await sand(page);
    await hide(page, false);
    await expect(screen).toBeVisible();
    await page.evaluate(() => window.undertow!.pause(true));
    expect(await sand(page)).toBeGreaterThan(before + 5000 * UNIT);
    await page.getByRole('button', { name: 'Carry on' }).click();

    // Hidden again. Another tab opens an hour later, is paid, and closes.
    await page.evaluate(() => window.undertow!.pause(false));
    await hide(page, true);
    await context.clock.setFixedTime(T + 2 * HOUR);
    const other = await context.newPage();
    // The same address, so that it reads the same storage.
    await other.goto(page.url());
    await expect(other.getByRole('dialog', { name: TITLE })).toBeVisible();
    await other.close();
    const hidden = await sand(page);
    await hide(page, false);
    await page.waitForTimeout(500);
    await page.evaluate(() => window.undertow!.pause(true));
    await expect(screen).toBeHidden();
    // Only what the game itself earned in those few frames.
    expect((await sand(page)) - hidden).toBeLessThan(2500 * UNIT);
  });
});

test('a save from version 1 loads whole and pays for nothing, and a tester has no time away', async ({ page }) => {
  const old = readFileSync(new URL('../save/version-1.json', import.meta.url), 'utf8').trim();
  await page.clock.setFixedTime(T);
  await page.addInitScript(
    ([key, text]) => {
      if (sessionStorage.getItem('set')) return;
      sessionStorage.setItem('set', 'done');
      localStorage.setItem(key!, text!);
    },
    [KEY, old],
  );
  await withGame(page, OWN, async () => {
    await expect(page.locator('#sand')).toHaveText('4,321sand');
    await expect(page.locator('#gold')).toHaveText('17gold');
    await expect(page.getByRole('dialog')).toBeHidden();
    await page.evaluate(() => window.undertow!.save());
    const now = await saved(page);
    expect([now.version, now.away.at]).toEqual([VERSION, T]);
    expect(now.coast).toEqual(JSON.parse(old).coast);
    // The keepsakes are kept apart from the rest of the progress.
    expect({ ...now.progress, keepsakes: now.keepsakes }).toEqual(JSON.parse(old).progress);
  });
  await withGame(page, 'debug=paused&seed=3', async () => {
    await leaveAlone(page);
    await visit(page, T + 100 * HOUR);
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await sand(page)).toBe(0);
  });
});

for (const [width, height] of [[320, 568], [375, 667], [1280, 720], [568, 320]] as const) {
  test(`the away screen meets nothing else at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.clock.setFixedTime(T);
    await withGame(page, OWN, async () => {
      await page.evaluate(() => {
        const game = window.undertow!;
        game['meter']['stored'] = { sand: 41.5, gold: 3 };
        game.state.sand = 1234;
        game.purchased();
      });
      await visit(page, T + 5 * HOUR);
      const screen = page.getByRole('dialog', { name: TITLE });
      await expect(screen).toBeVisible();
      await expect(screen).toContainText('298,800 sand');
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      const panel = await box('#away');
      expect(panel.x).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width).toBeLessThanOrEqual(width);
      expect(panel.y + panel.height).toBeLessThanOrEqual(height);
      const others = ['header #sand', 'header #distance', '#save', '.turn.left', '.turn.right'];
      for (const selector of others) {
        const other = await box(selector);
        const apart =
          panel.x >= other.x + other.width || other.x >= panel.x + panel.width ||
          panel.y >= other.y + other.height || other.y >= panel.y + panel.height;
        expect(apart, selector).toBe(true);
      }
      await expect(page.locator('#hint')).toHaveCSS('opacity', '0');
      const button = await box('#away button');
      expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
      const shots = process.env.AWAY_SHOTS;
      if (shots) await page.screenshot({ path: `${shots}/away-${width}.png` });
      // The save panel covers it while it is open.
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(screen).toBeHidden();
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(screen).toBeVisible();
    });
  });
}
