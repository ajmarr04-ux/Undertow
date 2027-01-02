import { expect, test, type Page } from '@playwright/test';
import { difference, moonNow, setReef, withGame } from './open';

// The shop. The clock stands still where it can, and the tests take each step themselves.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 } });

const OWN = 'debug=paused&save';
/** 10 m into the second sea, where there is a button for everything. */
const SECOND_SEA = 'debug=paused&metres=370';
const KEY = 'undertow.save';
const ready = (page: Page) => expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');

/** Takes steps with whatever keys are down. */
const play = (page: Page, steps: number) =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

/** Gives the player this much, and lets the screen catch up. */
const give = (page: Page, sand: number, gold = 0) =>
  page.evaluate(
    ([sand, gold]) => {
      const { state } = window.undertow!;
      state.sand = sand!;
      state.gold = gold!;
      window.undertow!['refresh']();
    },
    [sand, gold],
  );

const system = (page: Page, name: string) => page.locator(`#systems [data-system="${name}"]`);
const rows = (page: Page) =>
  page.locator('#shop li:not([hidden])').evaluateAll((items) => items.map((li) => li.dataset.id));
const buy = (page: Page, id: string) => page.locator(`#shop li[data-id="${id}"] .buy`);
const level = (page: Page, id: string) => page.locator(`#shop li[data-id="${id}"] .level`);
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement as HTMLElement;
    return at.closest('li')?.dataset.id ?? at.dataset.system ?? at.id ?? at.tagName;
  });

test('systems show as they are earned, with a dot when something can be bought', async ({ page }) => {
  await withGame(page, 'debug=paused', async () => {
    await expect(page.locator('#systems button:not([hidden])')).toHaveCount(0);
    await give(page, 30);
    await expect(page.locator('#systems button:not([hidden])')).toHaveCount(1);
    await expect(system(page, 'moon').locator('.dot')).toBeHidden();
    await give(page, 60);
    await expect(system(page, 'moon').locator('.dot')).toBeVisible();
    await expect(system(page, 'moon')).toHaveAccessibleName('Moon, something to buy');
    await give(page, 1e12, 0.9);
    await expect(system(page, 'boulders')).toBeHidden();
    // All that is not built yet stays out of sight, however rich the player.
    await give(page, 1e12, 1e12);
    // The iron ball is there to buy before any boulder is.
    await expect(page.locator('#systems button:not([hidden])')).toHaveCount(5);
    await system(page, 'boulders').click();
    expect(await rows(page)).toEqual(['ball.iron']);
    await buy(page, 'ball.iron').click();
    await play(page, 1);
    expect(await rows(page)).toEqual(['ball.iron']);
    await system(page, 'resonance').click();
    expect(await rows(page)).toEqual(['res.level']);
    await buy(page, 'res.level').click();
    await play(page, 1);
    expect(await rows(page)).toEqual(['res.level', 'res.ear', 'res.echo']);
    await expect(level(page, 'res.level')).toHaveText('1 of 6');
    await expect(page.locator('#shop li[data-id="res.level"] .value')).toHaveText(
      'Rhythm up to ×2 → up to ×3',
    );
    // Pressing its button again puts the shop away.
    await system(page, 'resonance').click();
    await expect(page.locator('#shop')).toBeHidden();
  });
});

test('what cannot be paid for does not look as if it could, and a purchase is kept', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await give(page, 59.6);
    await system(page, 'moon').click();
    const button = buy(page, 'moon.mass');
    // 59 sand are shown, and 60 are asked.
    await expect(page.locator('#sand')).toHaveText('59sand');
    await expect(button).toHaveText('60 sand');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.click({ force: true });
    await play(page, 1);
    await expect(level(page, 'moon.mass')).toHaveText('0 of 20');

    await give(page, 61);
    await expect(button).toHaveAttribute('aria-disabled', 'false');
    // Twice before the game has taken a step is one purchase.
    await button.click();
    await button.click();
    const meter = await page.evaluate(() => {
      const game = window.undertow!;
      const calls: number[][] = [];
      const add = game['meter'].add.bind(game['meter']);
      game['meter'].add = (sand, gold, idle) => {
        calls.push([sand, gold]);
        add(sand, gold, idle);
      };
      const before = game.state.sand;
      game.step({ held: false, moveX: 0, moveZ: 0 });
      return { calls, gained: game.state.sand - before };
    });
    // The price is not taken from what the step earned.
    expect(meter.calls[0]![0]).toBeCloseTo(meter.gained + 60, 9);
    expect(meter.calls[0]![0]).toBeGreaterThanOrEqual(0);
    await expect(level(page, 'moon.mass')).toHaveText('1 of 20');
    await expect(button).toHaveText('156 sand');
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!), KEY);
    expect(saved.progress.upgrades).toEqual({ 'moon.mass': 1 });
    await give(page, 200);
    await system(page, 'resonance').click();
    await buy(page, 'res.level').click();
    await play(page, 1);
    // All but spent, and nothing has gone, not even after a reload.
    await expect(page.locator('#sand')).toBeVisible();
    await give(page, 0);
    await page.evaluate(() => window.undertow!.save());
    await page.reload();
    await ready(page);
    await expect(system(page, 'moon')).toBeVisible();
    await system(page, 'moon').click();
    // 220 sand were earned, spent or not, which is enough for two rows.
    expect(await rows(page)).toEqual(['moon.mass', 'moon.reach']);
  });
});

test('the whole shop works by keyboard, and the arrows, Q and E go on', async ({ page }) => {
  await withGame(page, 'debug=paused', async () => {
    await give(page, 300);
    const tabTo = async (name: string) => {
      for (let k = 0; k < 20 && (await focused(page)) !== name; k++) await page.keyboard.press('Tab');
      expect(await focused(page)).toBe(name);
    };
    await tabTo('moon');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Moon' })).toBeVisible();
    expect(await focused(page)).toBe('moon.mass');

    const before = await moonNow(page);
    for (const key of ['ArrowUp', 'ArrowRight']) await page.keyboard.down(key);
    await play(page, 20);
    for (const key of ['ArrowUp', 'ArrowRight']) await page.keyboard.up(key);
    const after = await moonNow(page);
    expect(after.targetX).toBeGreaterThan(before.targetX + 10);
    expect(after.targetZ).toBeGreaterThan(before.targetZ + 10);
    const view = () => page.evaluate(() => window.undertow!.camera.view);
    await page.keyboard.press('q');
    expect(await view()).toBe('along');
    await page.keyboard.press('e');
    expect(await view()).toBe('corner');
    // None of it has taken the keyboard from the row, or scrolled the page.
    expect(await focused(page)).toBe('moon.mass');

    await page.keyboard.press('Space');
    await play(page, 1);
    await expect(level(page, 'moon.mass')).toHaveText('1 of 20');
    expect(await focused(page)).toBe('moon.mass');
    // On to the icons and the next row.
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('moon.reach');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.undertow!['pulse'].system)).toBe('moon');

    await page.keyboard.press('Escape');
    await expect(page.locator('#shop')).toBeHidden();
    expect(await focused(page)).toBe('moon');
    await page.keyboard.press('Space');
    await expect(page.locator('#shop')).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#shop')).toBeHidden();
    expect(await focused(page)).toBe('moon');

    // The save panel and the shop put each other away.
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('#shop')).toBeHidden();
    await system(page, 'moon').click();
    await expect(page.locator('#save-panel')).toBeHidden();
    await expect(page.locator('#shop')).toBeVisible();
  });
});

test('an icon lights its system in the bay, and only in the picture', async ({ page }) => {
  await withGame(page, 'debug=paused', async () => {
    await give(page, 1e6, 1e4);
    const state = () =>
      page.evaluate(() => {
        const { state } = window.undertow!;
        let sum = 0;
        for (const array of Object.values(state.world) as ArrayLike<number>[]) {
          for (let i = 0; i < array.length; i++) sum = (Math.imul(sum, 31) + array[i]! * 1000) | 0;
        }
        return [sum, state.tick, state.sand, state.gold, state.moon.x, state.rng.join()];
      });
    const picture = () => page.locator('canvas').screenshot();
    await play(page, 90);
    // A new coast has no loose sand yet, so some is laid on it. All the boulders there can be are put
    // down, and five reefs are planted.
    await page.evaluate(() => {
      const { placed } = window.undertow!.state;
      placed.seen = true;
      placed.hand = 6;
      for (const x of [100, 108, 116, 124, 132, 140]) {
        window.undertow!['commands'].push({ type: 'place', x, z: 34 });
      }
      window.undertow!.state.upgrades['reef.seed'] = 5;
      for (const x of [96, 108, 120, 132, 144]) window.undertow!['commands'].push({ type: 'plant', x, z: 26 });
      window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
      window.undertow!['refresh']();
      const { sand } = window.undertow!.state.world;
      sand.fill(2, 20 * 240, 30 * 240);
      window.undertow!.draw();
    });
    expect(await page.evaluate(() => window.undertow!.state.reefs.count)).toBe(5);
    for (let k = 0; k < 5; k++) await setReef(page, k, 6);
    for (const [name, id] of [
      ['moon', 'moon.mass'], ['resonance', 'res.level'], ['cliff', 'cliff.salt'], ['sand', 'cliff.salt'],
      ['boulders', 'boulder.hold'], ['reef', 'reef.seed'],
    ] as const) {
      const shop = { 'res.level': 'resonance', 'boulder.hold': 'boulders' }[id as string];
      await system(page, shop ?? id.split('.')[0]!).click();
      const plain = await picture();
      const before = await state();
      await page.locator(`#shop li[data-id="${id}"] .touch[data-system="${name}"]`).click();
      // A third of the way into the first beat, with the pulse alone and not the game.
      await page.evaluate(() => {
        for (let t = 0; t < 18; t++) window.undertow!['pulse'].step();
        window.undertow!.draw();
      });
      expect(await difference(page, plain, await picture()), name).toBeGreaterThan(0.2);
      expect(await state()).toEqual(before);
      await page.evaluate(() => {
        for (let t = 0; t < 120; t++) window.undertow!['pulse'].step();
        window.undertow!.draw();
      });
      expect(await difference(page, plain, await picture()), name).toBe(0);
      await page.keyboard.press('Escape');
    }
  });
});

test('new rows and earnings are read out, at most once in 5 seconds', async ({ page }) => {
  await withGame(page, 'debug=paused', async () => {
    const news = page.locator('#news');
    await expect(news).toHaveText('');
    await give(page, 30);
    await play(page, 1);
    await expect(news).toHaveText('New in the shop: Heavier moon. Gained 30 sand.');
    await give(page, 300);
    await play(page, 299);
    await expect(news).toHaveText('New in the shop: Heavier moon. Gained 30 sand.');
    await play(page, 1);
    await expect(news).toContainText('New in the shop: Wider moon, Undertow, Resonance, Salt cracks.');
    await expect(news).toContainText('sand.');
  });
});

for (const [width, height] of [
  [320, 568], [375, 667], [390, 760], [568, 320], [1280, 800],
] as const) {
  test(`the shop meets nothing and leaves the coast at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await withGame(page, SECOND_SEA, async () => {
      // With a boulder, a seed and kelp in the hand, the second moon, and pearls.
      await page.evaluate(() => {
        const { placed } = window.undertow!.state;
        placed.seen = true;
        placed.hand = 1;
        window.undertow!.state.upgrades['reef.seed'] = 1;
        window.undertow!.state.upgrades['kelp.patch'] = 1;
        window.undertow!.state.upgrades['second.moon'] = 1;
        window.undertow!.state.pearls = 1234;
        // One step makes the numbers of the game know.
        window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
      });
      await give(page, 1e8, 1e4);
      const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
      type Box = Awaited<ReturnType<typeof box>>;
      const apart = (a: Box, b: Box): boolean =>
        a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height;
      // Seven buttons, with the reefs and the kelp, beside the save button or in two rows.
      await expect(system(page, 'reef')).toBeVisible();
      await expect(system(page, 'kelp')).toBeVisible();
      const buttons = [
        ...['moon', 'resonance', 'cliff', 'sand', 'boulders', 'reef', 'kelp'].map((s) => `#systems [data-system="${s}"]`),
        '#save', '.turn.left', '.turn.right', '#hand', '#seeds', '#kelp', '#orbit',
      ];
      const words = ['header #sand', 'header #gold', 'header #distance', 'header #pearls'];
      const check = async (selectors: string[], within: { width: number; height: number }) => {
        const boxes = await Promise.all(selectors.map(box));
        boxes.forEach((a, i) => {
          expect(a.x, selectors[i]).toBeGreaterThanOrEqual(0);
          expect(a.y, selectors[i]).toBeGreaterThanOrEqual(0);
          expect(a.x + a.width, selectors[i]).toBeLessThanOrEqual(within.width);
          expect(a.y + a.height, selectors[i]).toBeLessThanOrEqual(within.height);
          if (buttons.includes(selectors[i]!)) {
            expect(Math.min(a.width, a.height), selectors[i]).toBeGreaterThanOrEqual(44);
          }
          boxes.slice(i + 1).forEach((b, k) => {
            expect(apart(a, b), `${selectors[i]} and ${selectors[i + 1 + k]}`).toBe(true);
          });
        });
      };
      await check([...buttons, ...words], { width, height });

      await system(page, 'moon').click();
      await expect(page.locator('#shop')).toBeVisible();
      // The camera has been fitted to the room that is left.
      await page.waitForFunction(
        () => document.querySelector('canvas')!.width <= document.querySelector('canvas')!.clientWidth * 2,
      );
      await page.waitForTimeout(500);
      const canvas = await box('canvas');
      const shop = await box('#shop');
      expect(apart(canvas, shop)).toBe(true);
      expect(width > height ? shop.x : shop.y).toBeGreaterThan(0);
      expect(canvas.width * canvas.height).toBeGreaterThan(width * height * 0.45);
      await check([...buttons, ...words, '#shop'].filter((s) => s !== '#shop'), canvas);
      for (const selector of buttons) expect(apart(await box(selector), shop), selector).toBe(true);
      await expect(page.locator('#hint')).toHaveCSS('opacity', '0');

      // All that is read is large enough, and all that is pressed too.
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('#shop *')]
          .filter((e) => e.offsetParent && e.childElementCount === 0 && e.textContent)
          .filter((e) => Number.parseFloat(getComputedStyle(e).fontSize) < 16)
          .map((e) => e.className),
      );
      expect(small).toEqual([]);
      for (const button of await page.locator('#shop button:visible').all()) {
        const { width: w, height: h } = (await button.boundingBox())!;
        expect(Math.min(w, h)).toBeGreaterThanOrEqual(43.9);
      }

      // The moon is in the bay that is left, and the sea goes on moving there.
      const moon = () =>
        page.evaluate(() => {
          const { camera, state } = window.undertow!;
          return camera.project(state.moon.x, 50, state.moon.z);
        });
      const at = await moon();
      expect(at.x).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(canvas.width);
      expect(at.y).toBeGreaterThan(0);
      expect(at.y).toBeLessThan(canvas.height);
      const first = await page.locator('canvas').screenshot();
      await play(page, 60);
      expect(await difference(page, first, await page.locator('canvas').screenshot())).toBeGreaterThan(0.2);

      const shots = process.env.SHOP_SHOTS;
      if (shots) await page.screenshot({ path: `${shots}/shop-${width}x${height}.png` });
      await page.keyboard.press('Escape');
      expect(await box('canvas')).toMatchObject({ width, height });
    });
  });
}

for (const [width, height] of [
  [320, 568], [375, 667], [390, 760], [568, 320], [1280, 800],
] as const) {
  test(`the system buttons keep clear of the other panels at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await withGame(page, SECOND_SEA, async () => {
      await page.evaluate(() => (window.undertow!.state.placed.seen = true));
      await give(page, 1e8, 1e4);
      await expect(system(page, 'reef')).toBeVisible();
      await expect(system(page, 'kelp')).toBeVisible();
      /** Whether no system button that is seen lies under or over what `selector` names. */
      const clear = (selector: string) =>
        page.evaluate((selector) => {
          const other = document.querySelector(selector)!.getBoundingClientRect();
          return [...document.querySelectorAll<HTMLElement>('#systems button:not([hidden])')]
            .filter((button) => getComputedStyle(button).visibility === 'visible')
            .map((button) => button.getBoundingClientRect())
            .every(
              (b) =>
                b.left >= other.right || other.left >= b.right ||
                b.top >= other.bottom || other.top >= b.bottom,
            );
        }, selector);
      await play(page, 1);
      await page.evaluate(() => window.undertow!['hud'].say('Drag the moon over the bay. The sea follows it.'));
      expect(await clear('#hint')).toBe(true);
      await page.evaluate(() => window.undertow!['away']!.show({ sand: 298_800, gold: 300 }, false));
      expect(await clear('#away')).toBe(true);
      if (height <= 420) {
        // There is no room for both, so the buttons wait until the player has carried on.
        await expect(system(page, 'moon')).toBeHidden();
      } else {
        // The shop takes the away screen off until it is closed, and the two never meet.
        await system(page, 'moon').click();
        await expect(page.locator('#away')).toBeHidden();
        await page.getByRole('button', { name: 'Close' }).click();
      }
      await page.getByRole('button', { name: 'Carry on' }).click();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      expect(await clear('#save-panel')).toBe(true);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(system(page, 'moon')).toBeVisible();
    });
  });
}
