import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse } from './hands';
import { moonNow, withGame } from './open';

// Boulders under real presses of a mouse and a finger. The clock stands still, and the tests take each step
// themselves with whatever is pressed. What the hand does in detail is in tests/ui/carry.test.ts.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

const OWN = 'debug=paused&save';
/** A little over 0.4 s. */
const HOLD = 26;

/** Takes steps with whatever is pressed. */
const play = (page: Page, steps: number): Promise<void> =>
  page.evaluate((steps) => {
    const game = window.undertow!;
    for (let t = 0; t < steps; t++) game.step(game['controls'].take());
    game.draw();
  }, steps);

/** Leaves a boulder on the bed as a fall does, by the same rules, and lets the game see it. */
const leave = (page: Page, x: number, z: number): Promise<void> =>
  page.evaluate(
    ([x, z]) => {
      const game = window.undertow!;
      const { placed, boulders, world } = game.state;
      // Put down as one of the player's, and then given to nobody.
      placed.hand++;
      game['commands'].push({ type: 'place', x: x!, z: z! });
      game.step({ held: false, moveX: 0, moveZ: 0 });
      const k = --placed.count;
      boulders.x[boulders.count] = placed.x[k]!;
      boulders.z[boulders.count++] = placed.z[k]!;
      placed.x[k] = placed.z[k] = 0;
      placed.seen = true;
      if (!(world.boulder[z! * 240 + x!]! > 0)) throw new Error('no boulder there');
      game['refresh']();
    },
    [x, z],
  );

const where = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const { boulders, placed } = window.undertow!.state;
    return [boulders.count, placed.count, placed.hand];
  });

const seen = (page: Page, x: number, z: number): Promise<{ x: number; y: number }> =>
  page.evaluate(
    ([x, z]) => {
      const { camera, state } = window.undertow!;
      const i = z! * 240 + x!;
      return camera.project(x! + 0.5, state.world.rock[i]! - state.world.boulder[i]! / 2, z! + 0.5);
    },
    [x, z],
  );

for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
  test(`a ${name} that rests on a boulder carries it, and never the moon`, async ({ page }) => {
    await withGame(page, OWN, async () => {
      const hand = await handOf(page);
      await leave(page, 120, 30);
      const at = await seen(page, 120, 30);
      await hand.down(at.x, at.y);
      await play(page, HOLD - 6);
      expect(await where(page)).toEqual([1, 0, 0]);
      await play(page, 6);
      expect(await where(page)).toEqual([0, 0, 1]);
      const before = await moonNow(page);
      const to = await seen(page, 104, 24);
      await hand.move(to.x, to.y);
      await play(page, 20);
      const rest = await page.evaluate(() => window.undertow!['carry'].held()!.rest);
      expect(rest).not.toBeNull();
      expect(Math.abs(rest!.x - 120)).toBeGreaterThan(6);
      await hand.up();
      await play(page, 1);
      expect(await where(page)).toEqual([0, 1, 0]);
      const after = await moonNow(page);
      // Not by a hair.
      expect([after.targetX, after.targetZ]).toEqual([before.targetX, before.targetZ]);
      expect(
        await page.evaluate(() => [window.undertow!.state.placed.x[0], window.undertow!.state.placed.z[0]]),
      ).toEqual([rest!.x, rest!.z]);

      // The same press that does not wait drags the moon, and no boulder.
      const again = await seen(page, rest!.x, rest!.z);
      await hand.down(again.x, again.y);
      await play(page, 5);
      await hand.move(again.x + 60, again.y);
      await play(page, HOLD * 2);
      await hand.up();
      await play(page, 1);
      expect(await where(page)).toEqual([0, 1, 0]);
      const dragged = await moonNow(page);
      expect(Math.hypot(dragged.targetX - after.targetX, dragged.targetZ - after.targetZ)).toBeGreaterThan(5);
    });
  });
}

test('a touch that is taken away leaves the boulder in the hand, from where it can be placed', async ({ page }) => {
  await withGame(page, OWN, async () => {
    const hand = await finger(page);
    const button = page.locator('#hand');
    await leave(page, 120, 30);
    await expect(button).toBeHidden();
    const at = await seen(page, 120, 30);
    await hand.down(at.x, at.y);
    await play(page, HOLD);
    await hand.move(at.x - 60, at.y + 30);
    await play(page, 10);
    // Not while it is carried.
    await expect(button).toBeHidden();
    await hand.cancel();
    // The browser does not wait until the page has been told of this, as it does for a press that ends.
    await page.waitForFunction(() => !window.undertow!['carry'].active, undefined, { timeout: 10 * 60_000 });
    await play(page, 6);
    expect(await where(page)).toEqual([0, 0, 1]);
    await expect(button).toBeVisible();
    await expect(button).toHaveAccessibleName('Boulders in your hand: 1. Drag one onto the bed.');
    await expect(page.locator('#hint')).toHaveText(text.boulders.kept);

    const box = (await button.boundingBox())!;
    const before = await moonNow(page);
    await hand.down(box.x + 24, box.y + 24);
    await play(page, 2);
    await hand.move(200, 460);
    await play(page, 10);
    await expect(button).toBeHidden();
    await hand.up();
    await play(page, 6);
    expect(await where(page)).toEqual([0, 1, 0]);
    await expect(button).toBeHidden();
    const after = await moonNow(page);
    expect([after.targetX, after.targetZ]).toEqual([before.targetX, before.targetZ]);

    // Let go over the land, it is in the hand again, and that is said.
    const [x, z] = await page.evaluate(() => {
      const { placed } = window.undertow!.state;
      return [placed.x[0]!, placed.z[0]!];
    });
    const lies = await seen(page, x!, z!);
    await hand.down(lies.x, lies.y);
    await play(page, HOLD);
    await hand.move(330, 130);
    await hand.up();
    await play(page, 6);
    expect(await where(page)).toEqual([0, 0, 1]);
    await expect(page.locator('#hint')).toHaveText(text.boulders.noRoom);
    // A tap puts it under the moon. So does the keyboard.
    await hand.down(box.x + 24, box.y + 24);
    await play(page, 2);
    await hand.up();
    await play(page, 6);
    expect(await where(page)).toEqual([0, 1, 0]);
  });
});

test('a page that is left or loaded again in the middle of a drag keeps the boulder', async ({ page }) => {
  await withGame(page, OWN, async () => {
    await leave(page, 120, 30);
    await leave(page, 128, 30);
    await page.evaluate(() => (window.undertow!.state.upgrades['boulder.hold'] = 1));
    const hand = await mouse(page);
    let at = await seen(page, 120, 30);
    await hand.down(at.x, at.y);
    await play(page, HOLD);
    await hand.move(at.x - 40, at.y + 20);
    await hand.up();
    await play(page, 1);
    const placed = await page.evaluate(() => [...window.undertow!.state.placed.x.subarray(0, 1)]);
    at = await seen(page, 128, 30);
    await hand.down(at.x, at.y);
    await play(page, HOLD);
    await hand.move(at.x + 20, at.y + 40);
    await play(page, 3);
    expect(await where(page)).toEqual([0, 1, 1]);
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await where(page)).toEqual([0, 1, 1]);
    expect(await page.evaluate(() => [...window.undertow!.state.placed.x.subarray(0, 1)])).toEqual(placed);
    await expect(page.locator('#hand')).toBeVisible();
    await page.mouse.up();
    // The keyboard puts it down under the moon.
    await page.locator('#hand').focus();
    await page.keyboard.press('Enter');
    await play(page, 1);
    expect(await where(page)).toEqual([0, 2, 0]);
    await expect(page.locator('canvas')).toBeFocused();
  });
});

test('a boulder too many stays where it is, and the shop has room for more', async ({ page }) => {
  await withGame(page, OWN, async () => {
    const hand = await mouse(page);
    const line = page.locator('#hint');
    // All other hints are known.
    await page.evaluate(() =>
      window.undertow!['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'push', 'travel']));
    await leave(page, 116, 30);
    await play(page, 6);
    await expect(line).toHaveText(text.hints.boulder);
    const first = await seen(page, 116, 30);
    await hand.down(first.x, first.y);
    await play(page, HOLD);
    await hand.up();
    await play(page, 6);
    await expect(line).toHaveClass('gone');

    await leave(page, 126, 30);
    const second = await seen(page, 126, 30);
    await hand.down(second.x, second.y);
    await play(page, HOLD);
    await hand.up();
    await play(page, 1);
    expect(await where(page)).toEqual([1, 1, 0]);
    await expect(line).toHaveText('You can keep 1 so far. Boulder hand gives you more.');

    await page.evaluate(() => (window.undertow!.state.gold = 60));
    await play(page, 6);
    await page.locator('#systems [data-system="boulders"]').click();
    const row = page.locator('#shop li[data-id="boulder.hold"]');
    await expect(row.locator('.value')).toContainText('1');
    await row.locator('.buy').click();
    await play(page, 1);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.waitForTimeout(300);
    const now = await seen(page, 126, 30);
    await hand.down(now.x, now.y);
    await play(page, HOLD);
    await hand.up();
    await play(page, 1);
    expect(await where(page)).toEqual([0, 2, 0]);
  });
});

test('the iron ball is bought once, without a boulder, and is still there after a reload', async ({ page }) => {
  await withGame(page, OWN, async () => {
    const ball = (): Promise<number[]> =>
      page.evaluate(() => {
        const { state } = window.undertow!;
        const { out, x, z } = state.abrasives.ball;
        return [state.upgrades['ball.iron'] ?? 0, out, x, z];
      });
    await expect(page.locator('#ball')).toBeHidden();
    await page.evaluate(() => (window.undertow!.state.gold = 500));
    await play(page, 6);
    expect(await where(page)).toEqual([0, 0, 0]);
    await page.locator('#systems [data-system="boulders"]').click();
    const row = page.locator('#shop li[data-id="ball.iron"]');
    await row.locator('.buy').click();
    await play(page, 1);
    await expect(row.locator('.level')).toHaveText('1 of 1');
    await expect(row.locator('.buy')).toBeDisabled();
    const { gold } = await page.evaluate(() => window.undertow!.state);
    expect(gold).toBeGreaterThan(370);
    expect(gold).toBeLessThan(500);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.waitForTimeout(300);
    await expect(page.locator('#ball')).toBeVisible();
    expect(await ball()).toEqual([1, 0, 0, 0]);

    // In the hand it survives a reload, and is put down out of it.
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('#ball')).toBeVisible();
    await page.locator('#ball').press('Enter');
    await play(page, 1);
    const lies = await ball();
    expect(lies.slice(0, 2)).toEqual([1, 1]);
    await expect(page.locator('#ball')).toBeHidden();
    await page.reload();
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(await ball()).toEqual(lies);
    await expect(page.locator('#ball')).toBeHidden();
  });
});
