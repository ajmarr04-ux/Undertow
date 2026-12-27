import { expect, test, type Page } from '@playwright/test';
import text from '../../src/content/text.json' with { type: 'json' };
import { finger, mouse, type Hand } from './hands';
import { withGame } from './open';

// The way through the first wall under a real hand, which never lets go: she follows it the whole time, also after a
// reload in the middle. The clock stands still, as in memory.spec.ts. What the sea does is tested in tests/sim.

test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 390, height: 760 }, hasTouch: true });

const START = 'wall&debug=paused&save';
const STANDS = 0;
const SLIDES = 2;

interface Now {
  readonly stage: number;
  readonly ticks: number;
  readonly sea: number;
  readonly offset: number;
  readonly moon: number;
  readonly target: number;
}

const now = (page: Page): Promise<Now> =>
  page.evaluate(() => {
    const { crossing, sea, offset, moon } = window.undertow!.state;
    return { stage: crossing.stage, ticks: crossing.ticks, sea, offset, moon: moon.z, target: moon.targetZ };
  });

/** A swinging hand. Each `move` is a twelfth of a swing, and the game goes on by 11 steps. */
class Swinger {
  private at = { x: 195, y: 400 };
  private part = 0;
  private readonly page: Page;
  private readonly hand: Hand;
  /** The rows she has been at. */
  low = Infinity;
  high = -Infinity;
  /**
   * The farthest that she was wanted from where the hand meant her to be. From the second swing on: after she is taken
   * it takes a few moves until the hand aims well, on any coast.
   */
  off = 0;

  constructor(page: Page, hand: Hand) {
    this.page = page;
    this.hand = hand;
  }

  down = (): Promise<void> => this.hand.down(this.at.x, this.at.y);

  async move(): Promise<Now> {
    const row = 28 - 17 * Math.cos((2 * Math.PI * ++this.part) / 12);
    this.at = await this.page.evaluate(
      ({ x, y, row }) => {
        const { camera, state } = window.undertow!;
        const [out, more] = [new Float64Array(2), new Float64Array(2)];
        camera.drag(x, y, x + 10, y, out);
        camera.drag(x, y, x, y + 10, more);
        const [a, b, c, d] = [out[0]! / 10, more[0]! / 10, out[1]! / 10, more[1]! / 10];
        const go = row - state.moon.targetZ;
        const det = a * d - b * c;
        return { x: x + (-b * go) / det, y: y + (a * go) / det };
      },
      { ...this.at, row },
    );
    await this.hand.move(this.at.x, this.at.y);
    // Drawing takes most of the time here.
    await this.page.evaluate((draw) => {
      const game = window.undertow!;
      for (let t = 0; t < 11; t++) game.step(game['controls'].take());
      if (draw) game.draw();
    }, this.part % 12 === 0);
    const after = await now(this.page);
    this.low = Math.min(this.low, after.moon);
    this.high = Math.max(this.high, after.moon);
    if (this.part > 12) this.off = Math.max(this.off, Math.abs(after.target - row));
    return after;
  }
}

for (const [name, handOf] of [['mouse', mouse], ['finger', finger]] as const) {
  test(`with a ${name}: the moon can be dragged through the whole crossing, also after a reload in it`, async ({ page }) => {
    await withGame(page, START, async () => {
      await page.evaluate(() => {
        const { crossing, resonance, tick } = window.undertow!.state;
        crossing.ready = 1;
        crossing.crests = 4;
        resonance.steps = 14;
        resonance.lastCrest = tick;
      });
      let swinger = new Swinger(page, await handOf(page));
      await swinger.down();
      for (let k = 0; (await swinger.move()).stage === STANDS; k++) {
        expect(k, 'moves before the wall fell').toBeLessThan(200);
        // One crest more is all it takes.
        await page.evaluate(() => {
          const { crossing, resonance } = window.undertow!.state;
          if (crossing.stage !== 0) return;
          crossing.crests = 4;
          resonance.steps = Math.max(12, resonance.steps);
        });
      }
      /** Every two seconds she has been from the deep to the coast with the hand. */
      const swings = async (until: (at: Now) => boolean): Promise<void> => {
        for (let k = 1; ; k++) {
          const at = await swinger.move();
          if (k % 12 === 0) {
            expect(swinger.high - swinger.low, `rows at offset ${at.offset}`).toBeGreaterThan(15);
            [swinger.low, swinger.high] = [Infinity, -Infinity];
          }
          if (until(at)) break;
          expect(k).toBeLessThan(400);
        }
        expect(swinger.off).toBeLessThan(2);
      };
      await swings(({ stage }) => stage === SLIDES);
      await swings(({ ticks }) => ticks > 500);

      const before = await page.evaluate(() => {
        window.undertow!.save();
        const { crossing, offset, sea } = window.undertow!.state;
        return { crossing, offset, sea };
      });
      expect(before).toMatchObject({ sea: 1, crossing: { stage: SLIDES } });
      await page.reload();
      await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
      expect(await page.evaluate(() => {
        const { crossing, offset, sea } = window.undertow!.state;
        return { crossing, offset, sea };
      })).toEqual(before);

      await page.mouse.up();
      swinger = new Swinger(page, await handOf(page));
      await swinger.down();
      await swings(({ stage }) => stage === STANDS);
      expect(await now(page)).toMatchObject({ sea: 1, offset: 0 });
      // The new coast is played like any other, with a line on what the moon has gained once others have been learned.
      await page.evaluate(() =>
        window.undertow!['hud'].reset(['drag', 'back', 'shop', 'rhythm', 'push', 'boulder', 'reef', 'memory', 'travel']),
      );
      await swinger.move();
      await expect(page.locator('#hint')).toHaveText(text.hints.flick);
    });
  });
}

test('a tester begins shortly before the wall, and never touches the save of the player', async ({ page }) => {
  await withGame(page, 'debug=paused&save', async () => {
    await page.evaluate(() => {
      window.undertow!.state.sand = 4321;
      window.undertow!.save();
    });
    const kept = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    expect(kept).toContain('4321');
    await page.goto(`${page.url().split('?')[0]!}?wall&debug=paused`);
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    const start = await page.evaluate(() => {
      const game = window.undertow!;
      for (let t = 0; t < 1200; t++) game.step({ held: false, moveX: 0, moveZ: 0 });
      game.draw();
      game.save();
      const { crossing, offset, sand, upgrades } = game.state;
      return { front: crossing.wall - offset, sand, mass: upgrades['moon.mass'] };
    });
    expect(start.front).toBe(57);
    expect(start.sand).toBeLessThan(4000);
    expect(start.mass).toBeGreaterThan(0);
    expect(await page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))).toBe(kept);
  });
});
