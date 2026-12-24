import type { Page } from '@playwright/test';
import type { Game } from '../../src/game';
import { CLIFF_TOP, NX, NZ } from '../../src/sim/constants';

// Plays in the page itself, step by step and with the clock stopped, so that every run gives the
// same picture. On the beat, as in tests/sim/players.ts: the moon turns every half slosh time.

export interface Play {
  /** Half swings before the picture. Even ones go to the coast. */
  readonly swings: number;
  /** How far into the next half swing the picture is taken, from 0 to 1. */
  readonly into: number;
  /** A cove to dig before that: these columns, so many rows farther back than the average face. */
  readonly cove?: { readonly from: number; readonly to: number; readonly rows: number };
  /** Share of its health that the rock begins with, for hard rock that waves would need long for. */
  readonly health?: number;
  /** Goes on until a slab of so many columns falls, and takes the picture so many steps later. */
  readonly slab?: { readonly columns: number; readonly after: number };
}

const ROWS = { deep: 11, coast: 45 };
const GRID = { nx: NX, nz: NZ, cliff: CLIFF_TOP };

/** Our game, opened with `?debug=paused`. */
export async function playGame(page: Page, play: Play): Promise<void> {
  await page.evaluate(
    ({ swings, into, cove, health = 1, slab, rows, grid: { nx, nz, cliff } }) => {
      const game = (window as unknown as { undertow: Game }).undertow;
      const { moon, resonance, world } = game.state;
      if (health < 1) world.health.forEach((whole, i) => (world.health[i] = whole * health));
      if (cove) {
        let face = 0;
        for (let x = 0; x < nx; x++) {
          let z = 0;
          while (z < nz && world.rock[z * nx + x]! <= cliff) z++;
          face += z / nx;
        }
        for (let z = 0; z < face + cove.rows; z++) {
          for (let i = z * nx + cove.from; i < z * nx + cove.to; i++) {
            world.rock[i] = world.floor[i]!;
            world.health[i] = 0;
          }
        }
      }
      const half = (toCoast: boolean, share: number): void => {
        const end = (resonance.slosh / 2) * share;
        for (let t = 0; t < end; t++) {
          const row = toCoast ? rows.coast : rows.deep;
          game.step({ held: true, moveX: 0, moveZ: row - moon.targetZ });
        }
      };
      for (let k = 0; k < swings; k++) half(k % 2 === 0, 1);
      half(swings % 2 === 0, into);
      if (slab) {
        const falling = (): number => world.capSpeed.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);
        const step = (): void => game.step({ held: true, moveX: 0, moveZ: 0 });
        for (let k = swings + 1; k < swings + 400 && falling() < slab.columns; k++) {
          const end = resonance.slosh / 2;
          for (let t = 0; t < end && falling() < slab.columns; t++) {
            const row = k % 2 === 0 ? rows.coast : rows.deep;
            game.step({ held: true, moveX: 0, moveZ: row - moon.targetZ });
          }
        }
        for (let t = 0; t < slab.after; t++) step();
      }
      game.draw();
    },
    { ...play, rows: ROWS, grid: GRID },
  );
}

/** What prototype/undertow3d.html leaves at `window.undertow`. */
interface Prototype {
  readonly S: { res: number };
  readonly moon: { held: boolean; tz: number };
  readonly beat: { readonly T: number };
  step(): void;
  draw(): void;
}

/** The prototype, unedited, opened with `UNDERTOW_TEST` set, which keeps its own clock off. */
export async function playPrototype(page: Page, { swings, into }: Play): Promise<void> {
  await page.evaluate(
    ({ swings, into, rows }) => {
      const game = (window as unknown as { undertow: Prototype }).undertow;
      if (swings > 0) game.S.res = 2;
      game.moon.held = true;
      let tick = 0;
      const half = (toCoast: boolean, share: number): void => {
        const end = (game.beat.T / 2) * share;
        for (let t = 0; t < end; t++, tick++) {
          game.moon.tz = toCoast ? rows.coast : rows.deep;
          game.step();
        }
      };
      for (let k = 0; k < swings; k++) half(k % 2 === 0, 1);
      half(swings % 2 === 0, into);
      // It only writes its numbers on every sixth step.
      for (; tick % 6 !== 0; tick++) game.step();
      game.draw();
    },
    { swings, into, rows: ROWS },
  );
}
