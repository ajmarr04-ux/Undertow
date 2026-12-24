import { expect, test, type Page } from '@playwright/test';
import { withGame } from './open';

// The clock stands still in all of these. The tests take each step themselves, so nothing is drawn
// in between and a slow machine sees the same as a fast one.

const PHONE = { width: 300, height: 585 };
const WIDE = { width: 640, height: 400 };
/** 450 ms. */
const CHANGE = 27;

test.describe.configure({ timeout: 5 * 60_000 });

const viewNow = (page: Page): Promise<string> =>
  page.evaluate(() => window.undertow!.camera.view);

/** Takes steps with whatever the mouse, fingers and keys have done. */
const play = (page: Page, steps: number) =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    const { x, z, targetX, targetZ } = game.state.moon;
    return { x, z, targetX, targetZ, picture: [...game.camera.matrix].join() };
  }, steps);

/** Where in the window the moon is, and which way from it is the cliff, for a length of 1. */
const findCliff = (page: Page) =>
  page.evaluate(() => {
    const { camera, state } = window.undertow!;
    const { x, z } = state.moon;
    const from = camera.project(x, 50, z);
    const to = camera.project(x, 50, z + 5);
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    return { ...from, wayX: (to.x - from.x) / length, wayY: (to.y - from.y) / length };
  });

test('the arrows, Q and E step through the views, and the choice is remembered', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await withGame(page, 'debug=paused', async () => {
    const left = page.getByRole('button', { name: 'Turn the view left' });
    const right = page.getByRole('button', { name: 'Turn the view right' });
    for (const [button, side] of [[left, 0], [right, PHONE.width]] as const) {
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(Math.abs(box.x + box.width / 2 - side)).toBeLessThan(40);
    }
    const ends = async () => [
      await left.getAttribute('aria-disabled'),
      await right.getAttribute('aria-disabled'),
    ];
    expect(await viewNow(page)).toBe('corner');
    expect(await ends()).toEqual(['false', 'false']);

    // The arrow keys still move the moon after a press on a button.
    await page.locator('canvas').click({ position: { x: 150, y: 480 } });
    await left.click();
    expect(await viewNow(page)).toBe('along');
    expect(await ends()).toEqual(['true', 'false']);
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('CANVAS');
    // An arrow that leads nowhere does nothing. Neither does `Q`.
    await left.click({ force: true });
    await page.keyboard.press('q');
    expect(await viewNow(page)).toBe('along');

    await page.keyboard.press('e');
    expect(await viewNow(page)).toBe('corner');
    await page.keyboard.press('Control+e');
    expect(await viewNow(page)).toBe('corner');
    await page.keyboard.press('Shift+E');
    expect(await viewNow(page)).toBe('facing');
    expect(await ends()).toEqual(['false', 'true']);
    await page.keyboard.press('e');
    expect(await viewNow(page)).toBe('facing');

    // By keyboard alone.
    await left.focus();
    await page.keyboard.press('Enter');
    expect(await viewNow(page)).toBe('corner');
    await page.keyboard.press('Space');
    expect(await viewNow(page)).toBe('along');
    await expect(left).toBeFocused();

    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await viewNow(page)).toBe('along');
    expect(await ends()).toEqual(['true', 'false']);
    // Something else under that name is as good as nothing.
    await page.evaluate(() => {
      for (const key of Object.keys(localStorage)) localStorage.setItem(key, 'upside down');
    });
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await viewNow(page)).toBe('corner');
  });
});

test('the views work in a browser that keeps nothing', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await withGame(page, 'debug=paused', async () => {
    await page.keyboard.press('e');
    expect(await viewNow(page)).toBe('facing');
  });
});

for (const [size, viewport] of [['phone', PHONE], ['wide', WIDE]] as const) {
  test(`dragging toward the cliff goes there in all three views, ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await withGame(page, 'debug=paused', async () => {
      await page.keyboard.press('q');
      for (const view of ['along', 'corner', 'facing']) {
        await play(page, CHANGE);
        expect(await viewNow(page)).toBe(view);
        const { x, y, wayX, wayY } = await findCliff(page);
        await page.mouse.move(x, y);
        await page.mouse.down();
        // It was drifting. Held, it comes to rest.
        const start = await play(page, 60);
        await page.mouse.move(x + wayX * 40, y + wayY * 40, { steps: 8 });
        const there = await play(page, 60);
        // The moon itself is nearer the cliff, and has not gone sideways.
        expect(there.z, view).toBeGreaterThan(start.z + 5);
        expect(Math.abs(there.x - start.x), view).toBeLessThan(1);
        await page.mouse.move(x, y, { steps: 8 });
        const back = await play(page, 60);
        expect(Math.abs(back.z - start.z), view).toBeLessThan(1);
        await page.mouse.up();
        await page.keyboard.press('e');
      }
    });
  });

  test(`the moon never jumps when the view changes under a drag, ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await withGame(page, 'debug=paused', async () => {
      const { x, y } = await findCliff(page);
      await page.mouse.move(x, y);
      await page.mouse.down();
      let last = await play(page, 60);
      for (const key of ['q', 'e', 'e', 'q']) {
        // A finger that holds still keeps the moon where it is, whatever the camera does.
        await page.keyboard.press(key);
        for (let t = 0; t < CHANGE; t++) {
          const now = await play(page, 1);
          expect(now.picture).not.toBe(last.picture);
          expect([now.targetX, now.targetZ]).toEqual([last.targetX, last.targetZ]);
          last = now;
        }
        expect((await play(page, 1)).picture).toBe(last.picture);
      }
      for (const key of ['q', 'e', 'e', 'q']) {
        // One that goes on moving, 2 pixels a step, takes the moon along evenly.
        await page.keyboard.press(key);
        for (let t = 0; t < CHANGE; t++) {
          const angle = (t / CHANGE) * 2 * Math.PI;
          await page.mouse.move(x + 9 * Math.sin(angle), y + 9 * (Math.cos(angle) - 1));
          const now = await play(page, 1);
          const moved = Math.hypot(now.targetX - last.targetX, now.targetZ - last.targetZ);
          expect(moved, `${key}, step ${t}`).toBeLessThan(2);
          expect(Math.hypot(now.x - last.x, now.z - last.z), `${key}, step ${t}`).toBeLessThan(2);
          if (t > 0) expect(moved).toBeGreaterThan(0);
          last = now;
        }
      }
    });
  });
}

test('with reduced motion a change is instant', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withGame(page, 'debug=paused', async () => {
    const before = await play(page, 1);
    await page.keyboard.press('q');
    const after = await play(page, 1);
    expect(after.picture).not.toBe(before.picture);
    expect((await play(page, 1)).picture).toBe(after.picture);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  test('a second finger can turn the view while the first holds the moon', async ({ page }) => {
    await withGame(page, 'debug=paused', async () => {
      const session = await page.context().newCDPSession(page);
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as [] });
      const box = (await page.locator('.turn.right').boundingBox())!;
      const first = { x: 130, y: 250, id: 1 };
      const second = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 2 };
      await send('touchStart', [first]);
      const start = await play(page, 60);
      await send('touchStart', [first, second]);
      expect(await viewNow(page)).toBe('facing');
      await send('touchMove', [{ ...first, y: 240 }, second]);
      const turning = await play(page, 10);
      expect(turning.targetZ).toBeGreaterThan(start.targetZ + 1);
      await send('touchEnd', []);
      expect(await viewNow(page)).toBe('facing');

      // One tap is one view, although a browser also sends a click for it.
      await page.locator('.turn.left').tap();
      expect(await viewNow(page)).toBe('corner');
    });
  });
});
