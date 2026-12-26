import { expect, type Page } from '@playwright/test';
import reef from '../../src/content/reef.json' with { type: 'json' };
import type { Game } from '../../src/game';
import { sandForHeight } from '../../src/sim/reefs';
import { serveBuild } from '../subfolder';

declare global {
  interface Window {
    undertow?: Game;
  }
}

/** Opens the built game with `?debug` and runs `test` on it. Any error on the page fails it. */
export async function withGame(page: Page, query: string, test: () => Promise<void>): Promise<void> {
  const server = await serveBuild();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await page.goto(`${server.url}?${query}`);
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    await test();
    expect(errors).toEqual([]);
  } finally {
    server.close();
  }
}

export interface MoonNow {
  readonly x: number;
  readonly z: number;
  readonly targetX: number;
  readonly targetZ: number;
  readonly tick: number;
}

export const moonNow = (page: Page): Promise<MoonNow> =>
  page.evaluate(() => {
    const { moon, tick } = window.undertow!.state;
    const { x, z, targetX, targetZ } = moon;
    return { x, z, targetX, targetZ, tick };
  });

/** Lets the game itself run on for so many steps, however slow this machine draws. */
export async function playSteps(page: Page, steps: number): Promise<void> {
  const { tick } = await moonNow(page);
  await page.waitForFunction((end) => window.undertow!.state.tick >= end, tick + steps, {
    timeout: 10 * 60_000,
  });
}

/**
 * Makes reef `k` as high as that, as if it had grown in the meantime, with `scar` for how much of it a surge
 * has broken off.
 */
export const setReef = (page: Page, k: number, height: number, scar = 0): Promise<void> =>
  page.evaluate(
    ({ k, height, scar, sand, shape, tread }) => {
      const { reefs, world } = window.undertow!.state;
      reefs.sand[k] = sand;
      reefs.scar[k] = scar;
      shape.forEach((row, r) =>
        row.forEach((share, c) => {
          if (share === 0) return;
          const i = (reefs.z[k]! + r - (shape.length - 1) / 2) * 240 + reefs.x[k]! + c - (row.length - 1) / 2;
          world.rock[i]! -= world.coral[i]!;
          world.coral[i] = Math.max(1, Math.round((height * share) / tread)) * tread;
          world.rock[i]! += world.coral[i]!;
        }),
      );
    },
    // A little more than that, so that it does not fall short of a tread.
    { k, height, scar, sand: sandForHeight(reef, height + 0.01), shape: reef.shape, tread: reef.tread },
  );

/** How far apart two screenshots are: the mean difference of a colour, from 0 to 255. */
export const difference = (page: Page, a: Buffer, b: Buffer): Promise<number> =>
  page.evaluate(
    async ([a, b]) => {
      const read = async (png: string): Promise<Uint8ClampedArray> => {
        const image = new Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [first, second] = [await read(a!), await read(b!)];
      if (first.length !== second.length) return 255;
      let sum = 0;
      first.forEach((value, i) => (sum += Math.abs(value - second[i]!)));
      return sum / first.length;
    },
    [a.toString('base64'), b.toString('base64')],
  );

/** Finds the moon in a picture by the colour of the top of its pale cubes. */
export async function findMoon(page: Page): Promise<{ x: number; y: number }> {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  const found = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let count = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < data.length; i += 4) {
      const near = (k: number, value: number): boolean => Math.abs(data[i + k]! - value) < 5;
      if (!near(0, 255) || !near(1, 242) || !near(2, 204)) continue;
      count++;
      x += (i / 4) % image.width;
      y += Math.floor(i / 4 / image.width);
    }
    return { count, x: x / count, y: y / count };
  }, png);
  expect(found.count, 'pixels in the colour of the moon').toBeGreaterThan(30);
  return found;
}
