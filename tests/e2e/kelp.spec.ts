import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse } from './hands';
import { difference, moonNow, withGame } from './open';

// Kelp under real presses, and its light. The clock stands still, as in reefs.spec.ts. What the hand does in detail is in
// tests/ui/carry-kelp.test.ts, and what kelp does in tests/sim/kelp.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

/** 10 m into the second sea, in the player's own game, with two patches in the hand. */
const OWN = 'debug=paused&metres=370&kelp=2&seed=1';

const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

/** Lets the game see what there is. All other hints are known, and the moon is no longer left to itself. */
async function begin(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.undertow!['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'boulder', 'reef', 'memory', 'flick', 'travel']);
    window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
  });
  await play(page, 6);
}

const patches = (page: Page): Promise<number[][]> =>
  page.evaluate(() => {
    const { count, x, z } = window.undertow!.state.kelp;
    return Array.from({ length: count }, (_, k) => [x[k]!, z[k]!]);
  });

const seen = (page: Page, [x, z]: readonly number[], above = 0): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([x, z, above]) => {
      const { camera, state } = window.undertow!;
      return camera.project(x! + 0.5, state.world.rock[z! * 240 + x!]! + above!, z! + 0.5);
    },
    [x!, z!, above],
  );

for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
  test(`a ${name} drags kelp from its hand to the bed, and moves it`, async ({ page }) => {
    await withGame(page, OWN, async () => {
      const hand = await handOf(page);
      const button = page.locator('#kelp');
      await begin(page);
      await expect(button).toHaveText('2');
      await expect(page.locator('#hint')).toHaveText(text.hints.kelp);

      const box = (await button.boundingBox())!;
      const before = await moonNow(page);
      await hand.down(box.x + 24, box.y + 24);
      await play(page, 2);
      const over = await seen(page, [112, 42]);
      await hand.move(over.x, over.y);
      await play(page, 10);
      await expect(button).toHaveText('1');
      const rest = await page.evaluate(() => window.undertow!['carry'].held()!.rest);
      expect(rest).not.toBeNull();
      await hand.up();
      await play(page, 6);
      expect(await patches(page)).toEqual([[rest!.x, rest!.z]]);
      await expect(page.locator('#hint')).toHaveClass('gone');

      // Held for a moment and moved, it comes along.
      await page.evaluate(() => (window.undertow!.state.kelp.grown[0] = 1));
      const stands = await seen(page, [rest!.x, rest!.z], 3);
      await hand.down(stands.x, stands.y);
      await play(page, 26);
      expect(await patches(page)).toHaveLength(1);
      const to = await seen(page, [134, 42]);
      await hand.move(to.x, to.y);
      await play(page, 1);
      await hand.up();
      await play(page, 1);
      const [moved] = await patches(page);
      expect(moved![0]).toBeGreaterThan(rest!.x + 10);
      const after = await moonNow(page);
      expect([after.targetX, after.targetZ]).toEqual([before.targetX, before.targetZ]);

      // The keyboard plants the other one under the moon.
      await button.focus();
      await page.keyboard.press('Enter');
      await play(page, 1);
      expect(await patches(page)).toHaveLength(2);
      await play(page, 6);
      await expect(button).toBeHidden();
    });
  });
}

test('what kelp has stored is seen in it, and its light in the water', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await begin(page);
    await page.evaluate(() => {
      const game = window.undertow!;
      game['commands'].push({ type: 'plantKelp', x: 112, z: 42 });
      game.step({ held: true, moveX: 0, moveZ: 0 });
      game.state.kelp.grown[0] = 1;
    });
    // One patch is a small part of a phone's screen, so look at the 60 by 60 pixels around it.
    const at = await seen(page, (await patches(page))[0]!, 3);
    const clip = { x: at.x - 30, y: at.y - 30, width: 60, height: 60 };
    /** The picture with so much stored and so much light in the first patch, and nothing else changed. */
    const picture = async (charge: number, light: number): Promise<Buffer> => {
      await page.evaluate(
        ([charge, light]) => {
          const { state } = window.undertow!;
          state.kelp.charge[0] = charge!;
          state.kelp.light[0] = light!;
          window.undertow!.draw();
        },
        [charge, light],
      );
      return page.screenshot({ clip });
    };
    const dark = await picture(0, 0);
    expect(await difference(page, dark, await picture(0, 0))).toBe(0);
    const full = await difference(page, dark, await picture(1, 0));
    const released = await difference(page, dark, await picture(0, 1));
    console.log(`a full patch changes the picture by ${full.toFixed(1)}, and one that lets go of its light by ${released.toFixed(1)}`);
    expect(full).toBeGreaterThan(4);
    expect(released).toBeGreaterThan(3 * full);
  });
});
