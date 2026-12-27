import { expect, test, type Page } from '@playwright/test';
import { VERSION } from '../../src/save/format';
import { serveBuild } from '../subfolder';
import { moonNow, withGame } from './open';

// The clock stands still where it can. The tests take each step themselves.

const KEY = 'undertow.save';
const BACKUP = 'undertow.save.backup';

test.describe.configure({ timeout: 10 * 60_000 });
test.use({ viewport: { width: 375, height: 667 } });

/** A player's game, with a hand on it for the test, and a still clock. */
const OWN = 'debug=paused&save';

const ready = (page: Page) => expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');

/** Some play, something earned and bought, and a save as for a purchase. */
const playAndBuy = (page: Page, sand: number) =>
  page.evaluate((sand) => {
    const game = window.undertow!;
    for (let t = 0; t < 600; t++) {
      const row = Math.floor(t / 75) % 2 === 0 ? 45 : 11;
      game.step({ held: true, moveX: 0, moveZ: row - game.state.moon.targetZ });
    }
    game.state.sand = sand;
    game.state.gold = 7;
    game.state.resonance.level = 2;
    game.purchased();
  }, sand);

/** What a player has, and every number of the coast. */
const look = (page: Page) =>
  page.evaluate(() => {
    const { state, camera } = window.undertow!;
    let coast = 0;
    for (const array of Object.values(state.world) as ArrayLike<number>[]) {
      for (let i = 0; i < array.length; i++) coast = (Math.imul(coast, 31) + array[i]! * 1000) | 0;
    }
    return {
      sand: state.sand,
      gold: state.gold,
      level: state.resonance.level,
      seed: state.seed,
      tick: state.tick,
      view: camera.view,
      coast,
    };
  });

test('a reload keeps currencies, upgrades, the view and the coast', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await playAndBuy(page, 1500);
    await page.keyboard.press('e');
    const before = await look(page);
    // The view was chosen after the purchase. Leaving the page saves it.
    await page.reload();
    await ready(page);
    expect(await look(page)).toEqual(before);
    await expect(page.locator('#sand')).toHaveText('1,500sand');
    expect(await page.evaluate(() => localStorage.getItem('undertow.view'))).toBeNull();
    const size = await page.evaluate((key) => localStorage.getItem(key)!.length, KEY);
    const time = await page.evaluate(() => {
      const times = Array.from({ length: 9 }, () => {
        window.undertow!.step({ held: false, moveX: 0, moveZ: 0 });
        const from = performance.now();
        window.undertow!.save();
        return performance.now() - from;
      });
      return times.sort((a, b) => a - b)[4]!;
    });
    console.log(`save: ${size} characters, ${time.toFixed(1)} ms in the browser`);
    expect(size).toBeLessThan(600_000);
  });
});

test('a cut-off save falls back to the backup', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await playAndBuy(page, 1000);
    const older = await look(page);
    await playAndBuy(page, 2000);
    // Cut off before the game of the next visit runs, after the last save of this one.
    await page.addInitScript((key) => {
      if (sessionStorage.getItem('cut')) return;
      sessionStorage.setItem('cut', 'done');
      const save = localStorage.getItem(key)!;
      localStorage.setItem(key, save.slice(0, save.length / 2));
    }, KEY);
    await page.reload();
    await ready(page);
    expect(await look(page)).toEqual(older);
    // The cut-off save does not take the backup's place.
    await page.evaluate(() => window.undertow!.save());
    const slots = await page.evaluate(
      (keys) => keys.map((key) => JSON.parse(localStorage.getItem(key)!).progress.sand),
      [KEY, BACKUP],
    );
    expect(slots).toEqual([1000, 1000]);
  });
});

test('a code restores the game in a clean browser', async ({ page, browser }) => {
  let code = '';
  let coast = 0;
  await withGame(page, OWN, async () => {
    await playAndBuy(page, 4321);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('saved in this browser');
    await page.getByRole('button', { name: 'Copy a save code' }).click();
    code = await page.getByRole('textbox', { name: 'Your save code' }).inputValue();
    expect(code.length).toBeLessThan(2000);
    coast = (await look(page)).seed;
  });

  const clean = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const other = await clean.newPage();
  await withGame(other, OWN, async () => {
    const dialog = other.getByRole('dialog');
    const paste = other.getByRole('textbox', { name: 'Paste a code' });
    const use = other.getByRole('button', { name: 'Use code' });
    await other.getByRole('button', { name: 'Save', exact: true }).click();

    // A typo changes nothing.
    const untouched = await look(other);
    await paste.fill(code.slice(0, -3) + (code.endsWith('000') ? '111' : '000'));
    await use.click();
    await expect(dialog).toContainText('typo');
    await use.click();
    expect(await look(other)).toEqual(untouched);

    // Keys typed in the box are not for the game.
    await paste.fill('');
    await paste.pressSequentially('qe');
    expect((await look(other)).view).toBe('corner');

    // By keyboard, and only at the second press.
    await paste.fill(`  ${code.slice(0, 30)}\n${code.slice(30)}\n`);
    await use.press('Enter');
    await expect(dialog).toContainText('Press again');
    expect(await look(other)).toEqual(untouched);
    await use.press('Enter');
    await expect(dialog).toContainText('Your coast is back');
    const found = await look(other);
    expect([found.sand, found.gold, found.level, found.seed]).toEqual([4321, 7, 2, coast]);
    await expect(other.locator('#sand')).toHaveText('4,321sand');
    // The game that was here is the backup.
    expect(await other.evaluate((key) => JSON.parse(localStorage.getItem(key)!).progress.sand, BACKUP))
      .toBe(0);
    await other.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await other.reload();
    await ready(other);
    expect((await look(other)).sand).toBe(4321);
  });
  await clean.close();
});

test('the game saves by itself, takes the old view along and says once how to keep it', async ({ page }) => {
  const server = await serveBuild();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    // A player from before there were saves, on the plain address.
    await page.addInitScript(() => localStorage.setItem('undertow.view', 'along'));
    await page.goto(server.url);
    await ready(page);
    // Within 10 s of play, and without leaving the page.
    await page.waitForFunction((key) => localStorage.getItem(key) !== null, KEY, { timeout: 120_000 });
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY);
    expect([saved.version, saved.view, saved.progress.suggested]).toEqual([VERSION, 'along', false]);

    // Nearly 20 minutes played.
    await page.goto(`${server.url}?${OWN}`);
    await ready(page);
    await page.evaluate(() => {
      const game = window.undertow!;
      game['played'] = 20 * 60 * 60 - 3;
      for (let t = 0; t < 12; t++) game.step({ held: false, moveX: 0, moveZ: 0 });
      game.draw();
    });
    await expect(page.locator('#hint')).toHaveText('Keep your coast: add to Home Screen, or copy a code.');
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).progress.suggested, KEY))
      .toBe(true);
    await page.reload();
    await ready(page);
    await page.evaluate(() => {
      for (let t = 0; t < 12; t++) window.undertow!.step({ held: false, moveX: 0, moveZ: 0 });
    });
    await expect(page.locator('#hint')).not.toContainText('Keep your coast');

    // A newer game saved here: it is left as it is, and the player is told.
    const newer = JSON.stringify({ app: 'undertow', version: VERSION + 1 });
    await page.addInitScript(([key, save]) => localStorage.setItem(key!, save!), [KEY, newer]);
    await page.reload();
    await ready(page);
    await expect(page.locator('#hint')).toContainText('newer version');
    await page.evaluate(() => window.undertow!.purchased());
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(newer);
    expect(errors).toEqual([]);
  } finally {
    server.close();
  }
});

test('a game gone wrong writes nothing over the good save, and says so', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await playAndBuy(page, 1000);
    await playAndBuy(page, 2000);
    const slots = () =>
      page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [KEY, BACKUP]);
    const good = await slots();
    const code = await page.evaluate(() => window.undertow!.code());
    // A bug. Then a purchase, a hidden page and a page that is left.
    await page.evaluate(() => {
      window.undertow!.state.sand = NaN;
      for (let k = 0; k < 3; k++) window.undertow!.purchased();
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pagehide'));
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.undertow!.pause(true);
    });
    expect(await slots()).toEqual(good);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('not being saved');
    await page.getByRole('button', { name: 'Copy a save code' }).click();
    await expect(page.getByRole('dialog')).toContainText('No code can be made');
    await expect(page.getByRole('textbox', { name: 'Your save code' })).toBeHidden();
    // A good code can still be used, and the last good save becomes the backup.
    await page.getByRole('textbox', { name: 'Paste a code' }).fill(code!);
    await page.getByRole('button', { name: 'Use code' }).click();
    await page.getByRole('button', { name: 'Use code' }).click();
    await expect(page.getByRole('dialog')).toContainText('saved in this browser');
    expect((await slots())[1]).toBe(good[0]);
    await page.reload();
    await ready(page);
    expect((await look(page)).sand).toBe(2000);
  });
});

test.describe('on a short screen', () => {
  test.use({ viewport: { width: 568, height: 320 }, hasTouch: true });

  test('the panel scrolls by wheel and touch to every button, and nothing else moves', async ({ page }) => {
    await withGame(page, OWN, async () => {
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByRole('button', { name: 'Copy a save code' }).click();
      const panel = page.getByRole('dialog');
      const use = page.getByRole('button', { name: 'Use code' });
      const close = page.getByRole('button', { name: 'Close' });
      const box = (await panel.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(320);
      // On the line at the top of it. A box of text can have scrolling of its own.
      const middle = { x: box.x + box.width / 2, y: box.y + 20 };
      const scrolled = () => panel.evaluate((element) => element.scrollTop);
      const top = () => panel.evaluate((element) => element.scrollTo(0, 0));
      const moon = await moonNow(page);

      // By touch.
      await top();
      await expect(close).not.toBeInViewport({ ratio: 1 });
      // A finger that goes up. Playwright has no swipe of its own.
      const touch = await page.context().newCDPSession(page);
      const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
        touch.send('Input.dispatchTouchEvent', {
          type, touchPoints: type === 'touchEnd' ? [] : [{ x: middle.x, y }],
        });
      await finger('touchStart', middle.y + 180);
      for (let k = 1; k <= 20; k++) await finger('touchMove', middle.y + 180 - k * 9);
      await finger('touchEnd', middle.y);
      await expect.poll(scrolled).toBeGreaterThan(0);
      await expect(use).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });

      // By wheel.
      await top();
      await page.mouse.move(middle.x, middle.y);
      await page.mouse.wheel(0, 600);
      await expect(close).toBeInViewport({ ratio: 1 });
      await expect(use).toBeInViewport({ ratio: 1 });

      const taken = await page.evaluate(() => ({ ...window.undertow!['controls'].take() }));
      expect(taken).toEqual({ held: false, moveX: 0, moveZ: 0 });
      expect(await moonNow(page)).toEqual(moon);
      expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
      // A press where the button now is, with no help from the test to scroll there.
      const at = (await close.boundingBox())!;
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      await expect(panel).toBeHidden();
    });
  });
});

test('a tester’s game leaves the save alone, and a blocked storage stops nothing', async ({ page }) => {
  await withGame(page, 'debug=paused&seed=3', async () => {
    await page.evaluate((key) => localStorage.setItem(key, 'mine'), KEY);
    await page.evaluate(() => window.undertow!.purchased());
    await page.reload();
    await ready(page);
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe('mine');
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await withGame(page, OWN, async () => {
    await playAndBuy(page, 10);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('not keeping your game');
  });
});
