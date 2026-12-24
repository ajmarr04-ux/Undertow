import { expect, test, type Page } from '@playwright/test';
import { findMoon, moonNow, playSteps, withGame } from './open';

// Small windows, because machines without a graphics chip draw slowly.
const PHONE = { width: 300, height: 585 };
const WIDE = { width: 640, height: 400 };
const GAIN = 1.15;

// Only there to end a test that hangs. CI draws in software, at a frame or so a second.
test.describe.configure({ timeout: 20 * 60_000 });

interface Hand {
  down(x: number, y: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  up(): Promise<void>;
}

function mouse(page: Page): Hand {
  return {
    async down(x, y) {
      await page.mouse.move(x, y);
      await page.mouse.down();
    },
    move: (x, y) => page.mouse.move(x, y, { steps: 6 }),
    up: () => page.mouse.up(),
  };
}

async function finger(page: Page): Promise<Hand> {
  const session = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0 };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd'): Promise<unknown> =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at] });
  return {
    async down(x, y) {
      at = { x, y };
      await send('touchStart');
    },
    async move(x, y) {
      const from = at;
      for (let k = 1; k <= 6; k++) {
        at = { x: from.x + ((x - from.x) * k) / 6, y: from.y + ((y - from.y) * k) / 6 };
        await send('touchMove');
      }
    },
    async up() {
      await send('touchEnd');
    },
  };
}

/** How the picture of the moon moves in the window when it goes so many columns and rows. */
const onScreen = (page: Page, columns: number, rows: number) =>
  page.evaluate(
    ([columns, rows]) => {
      const { camera, state } = window.undertow!;
      const { x, z } = state.moon;
      const from = camera.project(x, 50, z);
      const to = camera.project(x + columns!, 50, z + rows!);
      return { x: to.x - from.x, y: to.y - from.y };
    },
    [columns, rows],
  );

/** Mean height of the water around a place. */
const waterAround = (page: Page, x: number, z: number): Promise<number> =>
  page.evaluate(
    ([x, z]) => {
      const { bed, water } = window.undertow!.state.world;
      let sum = 0;
      for (let row = z! - 4; row <= z! + 4; row++) {
        for (let column = x! - 4; column <= x! + 4; column++) {
          sum += bed[row * 240 + column]! + water[row * 240 + column]!;
        }
      }
      return sum / 81;
    },
    [Math.round(x), Math.round(z)],
  );

/** The same drags for a mouse and for a finger, on a new game that has not started yet. */
async function dragging(page: Page, hand: Hand): Promise<void> {
  // A new game drifts until it is touched. A press alone stops that, and the moon does not jump.
  const center = await findMoon(page);
  await hand.down(center.x, center.y);
  await page.evaluate(() => window.undertow!.pause(false));
  await playSteps(page, 45);
  const start = await moonNow(page);
  await playSteps(page, 15);
  expect(await moonNow(page)).toMatchObject({ targetX: start.targetX, targetZ: start.targetZ });
  const picture = await findMoon(page);

  // Up and to the right in the picture is toward the cliff. The moon goes there and nowhere else.
  const rows = 40 - start.z;
  const way = await onScreen(page, 0, rows / GAIN);
  expect(way.x).toBeGreaterThan(20);
  expect(way.y).toBeLessThan(-10);
  const before = await waterAround(page, start.x, 40);
  await hand.move(center.x + way.x, center.y + way.y);
  await playSteps(page, 45);
  const there = await moonNow(page);
  expect(Math.abs(there.z - 40)).toBeLessThan(1);
  expect(Math.abs(there.x - start.x)).toBeLessThan(1);

  // The picture says the same: the moon moved as the finger did, by a little more.
  const after = await findMoon(page);
  expect(Math.abs(after.x - picture.x - way.x * GAIN)).toBeLessThan(8);
  expect(Math.abs(after.y - picture.y - way.y * GAIN)).toBeLessThan(8);

  // The sea follows it.
  expect(await waterAround(page, start.x, 40)).toBeGreaterThan(before + 1);

  // The same drag the other way takes it back.
  await hand.move(center.x, center.y);
  await playSteps(page, 45);
  const back = await moonNow(page);
  expect(Math.abs(back.z - start.z)).toBeLessThan(1);
  expect(Math.abs(back.x - start.x)).toBeLessThan(1);

  // Along the coast.
  const along = await onScreen(page, 15 / GAIN, 0);
  await hand.move(center.x + along.x, center.y + along.y);
  await playSteps(page, 45);
  const aside = await moonNow(page);
  expect(Math.abs(aside.x - start.x - 15)).toBeLessThan(1);
  expect(Math.abs(aside.z - start.z)).toBeLessThan(1);

  // Let go, it waits where it is for 3 s, and then drifts by itself.
  await hand.up();
  const left = await moonNow(page);
  await playSteps(page, 100);
  expect(await moonNow(page)).toMatchObject({ targetX: left.targetX, targetZ: left.targetZ });
  await playSteps(page, 120);
  const drifting = await moonNow(page);
  const drifted = Math.hypot(drifting.targetX - left.targetX, drifting.targetZ - left.targetZ);
  expect(drifted).toBeGreaterThan(1);
}

test('the moon follows the mouse', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await withGame(page, 'debug=paused', async () => {
    await dragging(page, mouse(page));
    // Passing over the bay, or holding the other button, is not a touch. The moon drifts on.
    await page.mouse.move(300, 250);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(340, 100);
    await playSteps(page, 6);
    await page.mouse.up({ button: 'right' });
    expect(await page.evaluate(() => window.undertow!.state.moon.idle)).toBeGreaterThan(3);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  test('the moon follows a finger, and the page stays where it is', async ({ page }) => {
    await withGame(page, 'debug=paused', async () => {
      await dragging(page, await finger(page));
      const now = await page.evaluate(() => ({
        scrolled: window.scrollX + window.scrollY,
        zoomed: window.visualViewport!.scale,
        selected: String(window.getSelection()),
      }));
      expect(now).toEqual({ scrolled: 0, zoomed: 1, selected: '' });
    });
  });

  test('a second finger is ignored', async ({ page }) => {
    await withGame(page, 'debug', async () => {
      const session = await page.context().newCDPSession(page);
      const first = { x: 130, y: 330, id: 1 };
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as [] });
      await send('touchStart', [first]);
      await playSteps(page, 6);
      const start = await moonNow(page);
      await send('touchStart', [first, { x: 200, y: 400, id: 2 }]);
      await send('touchMove', [first, { x: 80, y: 200, id: 2 }]);
      await playSteps(page, 6);
      expect(await moonNow(page)).toMatchObject({ targetX: start.targetX, targetZ: start.targetZ });
      expect(await page.evaluate(() => window.visualViewport!.scale)).toBe(1);
      // The first one still holds the moon after the second has gone.
      await send('touchMove', [first]);
      await send('touchMove', [{ ...first, x: 160 }]);
      await playSteps(page, 6);
      expect((await moonNow(page)).targetX).toBeGreaterThan(start.targetX + 1);
      await send('touchEnd', []);
    });
  });
});

test('the arrow keys move the moon', async ({ page }) => {
  await page.setViewportSize(WIDE);
  await withGame(page, 'debug', async () => {
    await page.keyboard.press('Tab');
    await page.keyboard.down('ArrowUp');
    await playSteps(page, 6);
    const start = await moonNow(page);
    await playSteps(page, 12);
    const end = await moonNow(page);
    await page.keyboard.up('ArrowUp');
    const seconds = (end.tick - start.tick) / 60;
    expect(end.targetZ - start.targetZ).toBeCloseTo(55 * seconds, 3);
    expect(end.targetX).toBe(start.targetX);
  });
});
