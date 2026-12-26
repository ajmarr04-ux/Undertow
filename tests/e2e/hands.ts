import type { Page } from '@playwright/test';

// Real presses of a mouse and a finger.

export interface Hand {
  down(x: number, y: number): Promise<void>;
  move(x: number, y: number): Promise<void>;
  up(): Promise<void>;
}

export const mouse = async (page: Page): Promise<Hand> => ({
  async down(x, y) {
    await page.mouse.move(x, y);
    await page.mouse.down();
  },
  move: (x, y) => page.mouse.move(x, y, { steps: 6 }),
  up: () => page.mouse.up(),
});

export interface Finger extends Hand {
  /** As when the browser or the system takes the touch away. */
  cancel(): Promise<void>;
}

export async function finger(page: Page): Promise<Finger> {
  const session = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0 };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel'): Promise<unknown> =>
    session.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchStart' || type === 'touchMove' ? [at] : [],
    });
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
    up: () => send('touchEnd').then(() => undefined),
    cancel: () => send('touchCancel').then(() => undefined),
  };
}
