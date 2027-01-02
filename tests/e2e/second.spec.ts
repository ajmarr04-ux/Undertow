import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse } from './hands';
import { difference, moonNow, withGame } from './open';

// The circle of the second moon under real presses and keys, in every view. The clock stands still, as in kelp.spec.ts.
// What the hand does in detail is in tests/ui/orbit.test.ts, and what the moon does in tests/sim/second.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

const OWN = 'debug=paused&metres=480&second&seed=1';

const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

async function begin(page: Page, view?: string): Promise<void> {
  await page.evaluate((view) => {
    const game = window.undertow!;
    game['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'boulder', 'reef', 'memory', 'flick', 'kelp', 'travel']);
    game.step({ held: true, moveX: 0, moveZ: 0 });
    if (view) game.camera.show(view);
  }, view);
  await play(page, 6);
}

/** The circle that the player wants: column, row and how wide. */
const circle = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const { wantX, wantZ, wantRadius } = window.undertow!.state.second;
    return [wantX, wantZ, wantRadius];
  });

/** Where in the window a place at the height of the circle is seen. */
const seen = (page: Page, x: number, z: number): Promise<{ x: number; y: number }> =>
  page.evaluate(([x, z]) => {
    const { camera } = window.undertow!;
    return camera.project(x!, window.undertow!['orbit']['height'], z!);
  }, [x, z]);

for (const view of ['along', 'corner', 'facing']) {
  for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
    test(`a ${name} moves and sizes the circle of the second moon (${view})`, async ({ page }) => {
      await withGame(page, OWN, async () => {
        const hand = await handOf(page);
        await begin(page, view);
        const button = page.locator('#orbit');
        await expect(button).toBeVisible();
        await expect(page.locator('#hint')).toHaveText(text.hints.orbit);
        expect(await circle(page)).toEqual([120, 28, 17]);
        const before = await moonNow(page);

        const drag = async (from: readonly [number, number], to: readonly [number, number]): Promise<void> => {
          const [start, end] = [await seen(page, ...from), await seen(page, ...to)];
          await hand.down(start.x, start.y);
          await hand.move(end.x, end.y);
          await play(page, 1);
          await hand.up();
          await play(page, 2);
        };

        if (name === 'finger') await button.tap();
        else await button.click();
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        await play(page, 1);
        await expect(page.locator('#hint')).toHaveText(text.orbit.edit);

        await drag([120, 28], [109, 25]);
        const [x, z, radius] = (await circle(page)) as [number, number, number];
        expect([Math.abs(x - 109) < 1, Math.abs(z - 25) < 1, radius]).toEqual([true, true, 17]);

        await drag([x + radius, z], [x + radius - 6, z]);
        const sized = (await circle(page)) as [number, number, number];
        expect(sized.slice(0, 2)).toEqual([x, z]);
        expect(Math.abs(sized[2] - 11)).toBeLessThan(1);

        // All the while the first moon was left alone.
        const after = await moonNow(page);
        expect([after.targetX, after.targetZ]).toEqual([before.targetX, before.targetZ]);

        if (name === 'finger') await button.tap();
        else await button.click();
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        await drag([x, z], [x + 8, z]);
        expect(await circle(page)).toEqual(sized);
        expect((await moonNow(page)).targetX).toBeGreaterThan(after.targetX + 4);
        // Her circle has gone where it was wanted.
        await play(page, 120);
        expect(await page.evaluate(() => window.undertow!.state.second.orbitX)).toBeCloseTo(x, 9);
      });
    });
  }
}

test('the keyboard takes hold of the circle, moves it, sizes it and lets go of it', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await begin(page);
    const button = page.locator('#orbit');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    for (const key of ['ArrowRight', 'ArrowDown', '-']) {
      await page.keyboard.down(key);
      await play(page, 12);
      await page.keyboard.up(key);
      await play(page, 2);
    }
    const [x, z, radius] = (await circle(page)) as [number, number, number];
    expect([x > 122, z < 26, radius < 15]).toEqual([true, true, true]);
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    const { targetX } = await moonNow(page);
    await page.keyboard.down('ArrowRight');
    await play(page, 12);
    await page.keyboard.up('ArrowRight');
    expect((await moonNow(page)).targetX).toBeGreaterThan(targetX + 4);
    expect(await circle(page)).toEqual([x, z, radius]);
  });
});

test('she is bought in the second sea, and is seen with her circle, which stands still', async ({ page }) => {
  await withGame(page, 'debug=paused&metres=480&seed=1', async () => {
    await begin(page);
    await expect(page.locator('#orbit')).toBeHidden();
    await page.evaluate(() => {
      const game = window.undertow!;
      game.state.pearls = 250;
      game.buy('second.moon');
      for (let t = 0; t < 200; t++) game.step({ held: true, moveX: 0, moveZ: 0 });
      game.draw();
    });
    await expect(page.locator('#orbit')).toBeVisible();
    expect(await page.evaluate(() => window.undertow!.state.second.rise)).toBe(1);

    const size = await page.evaluate(() => [innerWidth, innerHeight]);
    const clip = { x: 0, y: 0, width: size[0]!, height: 480 };
    /** The picture with her there or not, and nothing else changed. */
    const picture = async (out: 0 | 1, editing = false): Promise<Buffer> => {
      await page.evaluate(([out, editing]) => {
        const game = window.undertow!;
        game.state.second.out = 1;
        game['orbit'].toggle(editing as boolean);
        game.state.second.out = out as number;
        game.draw();
      }, [out, editing] as const);
      return page.screenshot({ clip });
    };
    const without = await picture(0);
    const there = await picture(1);
    const edited = await picture(1, true);
    expect(await difference(page, edited, await picture(1, true))).toBe(0);
    expect(await difference(page, without, there)).toBeGreaterThan(0.1);
    expect(await difference(page, there, edited)).toBeGreaterThan(0.1);
  });
});
