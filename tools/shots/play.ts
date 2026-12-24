import type { Page } from '@playwright/test';
import type { Game } from '../../src/game';

// Plays in the page itself, step by step and with the clock stopped, so that every run gives the
// same picture. On the beat, as in tests/sim/players.ts: the moon turns every half slosh time.

export interface Play {
  /** Half swings before the picture. Even ones go to the coast. */
  readonly swings: number;
  /** How far into the next half swing the picture is taken, from 0 to 1. */
  readonly into: number;
}

const ROWS = { deep: 11, coast: 45 };

/** Our game, opened with `?debug=paused`. */
export async function playGame(page: Page, { swings, into }: Play): Promise<void> {
  await page.evaluate(
    ({ swings, into, rows }) => {
      const game = (window as unknown as { undertow: Game }).undertow;
      const { moon, resonance } = game.state;
      const half = (toCoast: boolean, share: number): void => {
        const end = (resonance.slosh / 2) * share;
        for (let t = 0; t < end; t++) {
          const row = toCoast ? rows.coast : rows.deep;
          game.step({ held: true, moveX: 0, moveZ: row - moon.targetZ });
        }
      };
      for (let k = 0; k < swings; k++) half(k % 2 === 0, 1);
      half(swings % 2 === 0, into);
      game.draw();
    },
    { swings, into, rows: ROWS },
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
