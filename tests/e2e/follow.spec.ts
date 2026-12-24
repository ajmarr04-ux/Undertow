import { expect, test, type Page } from '@playwright/test';
import { withGame } from './open';

// The clock stands still, as in views.spec.ts: the tests take each step themselves. So nothing is
// drawn in between, and windows of the real sizes are no slower than small ones.

const PHONE = { width: 390, height: 760 };
const WIDE = { width: 1280, height: 800 };
const VIEWS = ['along', 'corner', 'facing'];
/** `range.edge` in moon.json, and as far from the other end of the 240 columns. */
const ENDS = { left: 3, right: 237 };
/** The finger comes this near to the edge of the window and no nearer, in pixels. */
const MARGIN = 6;

test.describe.configure({ timeout: 5 * 60_000 });

/** Takes steps with whatever the mouse and fingers have done. */
const play = (page: Page, steps: number) =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    const { x, z, targetX, targetZ } = game.state.moon;
    const at = game.camera.project(x, 50, z);
    return { x, targetX, targetZ, middle: game.camera.middle, at };
  }, steps);

/** From a place in the window along the coast, to where it leaves the window. */
const edgeOfWindow = (page: Page, x: number, y: number, side: number) =>
  page.evaluate(
    ([x, y, side, margin]) => {
      const way = new Float64Array(2);
      let at = { x: x!, y: y! };
      for (;;) {
        window.undertow!.camera.coast(at.x, at.y, way);
        const to = { x: at.x + side! * way[0]!, y: at.y + side! * way[1]! };
        const room = Math.min(to.x, innerWidth - to.x, to.y, innerHeight - to.y);
        if (room < margin!) return at;
        at = to;
      }
    },
    [x, y, side, MARGIN],
  );

interface Hand {
  down(x: number, y: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  up(): Promise<void>;
}

/** Presses once, goes to both ends of the coast, and only then lets go. */
async function reachBothEnds(page: Page, hand: Hand): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.keyboard.press('q');
  for (const view of VIEWS) {
    await play(page, 27);
    expect(await page.evaluate(() => window.undertow!.camera.view)).toBe(view);
    let at = { x: width / 2, y: height / 2 };
    await hand.down(at.x, at.y);
    await play(page, 10);
    for (const [side, end] of [[-1, ENDS.left], [1, ENDS.right]] as const) {
      const goal = await edgeOfWindow(page, width / 2, height / 2, side);
      for (let k = 1; k <= 10; k++) {
        await hand.move(at.x + ((goal.x - at.x) * k) / 10, at.y + ((goal.y - at.y) * k) / 10);
        await play(page, 3);
      }
      at = goal;
      // Held there, the finger does not move any more.
      let now = await play(page, 1);
      for (let k = 0; k < 60 && Math.abs(now.x - end) > 0.1; k++) {
        now = await play(page, 6);
        expect(now.at.x, view).toBeGreaterThan(0);
        expect(now.at.x, view).toBeLessThan(width);
        expect(now.at.y, view).toBeGreaterThan(0);
        expect(now.at.y, view).toBeLessThan(height);
      }
      expect(Math.abs(now.x - end), `${view}, the end at ${end}`).toBeLessThan(0.1);
    }
    await hand.up();
    // Let go, it stays there until it drifts.
    const left = await play(page, 1);
    expect(await play(page, 60)).toMatchObject({ targetX: left.targetX, targetZ: left.targetZ });
    await page.keyboard.press('e');
  }
}

for (const [size, viewport] of [['phone', PHONE], ['wide', WIDE]] as const) {
  test(`one drag of the mouse reaches both ends of the coast, ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await withGame(page, 'debug=paused', () =>
      reachBothEnds(page, {
        async down(x, y) {
          await page.mouse.move(x, y);
          await page.mouse.down();
        },
        move: (x, y) => page.mouse.move(x, y),
        up: () => page.mouse.up(),
      }),
    );
  });

  test(`the camera goes after the moon without moving its target, ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await withGame(page, 'debug=paused', async () => {
      await page.keyboard.press('q');
      const { width, height } = viewport;
      for (const view of VIEWS) {
        await play(page, 27);
        // Two quick strokes to the right end, not as far as the edge of the window.
        const from = await edgeOfWindow(page, width / 2, height / 2, -1);
        const to = await edgeOfWindow(page, width / 2, height / 2, 1);
        for (let k = 0; k < 2; k++) {
          await page.mouse.move(from.x, from.y);
          await page.mouse.down();
          await page.mouse.move(from.x + (to.x - from.x) * 0.75, from.y + (to.y - from.y) * 0.75);
          if (k === 0) await page.mouse.up();
        }
        const first = await play(page, 1);
        let last = first;
        for (let t = 0; t < 60; t++) {
          const now = await play(page, 1);
          expect([now.targetX, now.targetZ]).toEqual([first.targetX, first.targetZ]);
          last = now;
        }
        expect(last.middle - first.middle, view).toBeGreaterThan(5);
        await page.mouse.up();
        // Back to the middle for the next view.
        await page.evaluate(() => {
          const game = window.undertow!;
          const moveX = 120 - game.state.moon.targetX;
          game.step({ held: true, moveX, moveZ: 0 });
        });
        await play(page, 120);
        await page.keyboard.press('e');
      }
    });
  });
}

test('a turn of the view stops a moon that is carried along the coast', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await withGame(page, 'debug=paused', async () => {
    const { width, height } = PHONE;
    const goal = await edgeOfWindow(page, width / 2, height / 2, 1);
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.down();
    await page.mouse.move(goal.x, goal.y, { steps: 10 });
    const start = await play(page, 1);
    const carried = await play(page, 20);
    expect(carried.targetX).toBeGreaterThan(start.targetX + 5);
    await page.keyboard.press('e');
    const { targetX, targetZ } = await play(page, 27);
    expect({ targetX, targetZ }).toEqual({ targetX: carried.targetX, targetZ: carried.targetZ });
    await page.mouse.up();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

  test('one drag of a finger reaches both ends of the coast', async ({ page }) => {
    await withGame(page, 'debug=paused', async () => {
      const session = await page.context().newCDPSession(page);
      const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: object[]) =>
        session.send('Input.dispatchTouchEvent', { type, touchPoints: touchPoints as [] });
      await reachBothEnds(page, {
        down: async (x, y) => void (await send('touchStart', [{ x, y }])),
        move: async (x, y) => void (await send('touchMove', [{ x, y }])),
        up: async () => void (await send('touchEnd', [])),
      });
    });
  });
});
