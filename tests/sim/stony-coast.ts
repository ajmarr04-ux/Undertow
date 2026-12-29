import { layBall, toHand } from '../../src/sim/ball';
import { faceRow } from '../../src/sim/coast';
import { NX } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import type { GameState } from '../../src/sim/state';
import { addStone, kindOf, next } from '../../src/sim/stones';

/** The game of somebody who has the iron ball, whatever is bought. */
export const withBall = (from: Content): Content =>
  ({ ...from, abrasives: { ...from.abrasives, ball: { ...from.abrasives.ball, count: 1 } } });

/** Lays the ball before the middle of the coast, where a tester's game has it. */
export function layMiddle(state: GameState, content: Content): void {
  if (!layBall(state, content.abrasives.ball, NX / 2, 44)) throw new Error('no room for the ball');
}

/** What a stone put down by a test is, but for its place. */
export interface Put {
  readonly size?: number;
  readonly alongX?: number;
  readonly alongZ?: number;
  readonly kind?: string;
  readonly y?: number;
}

/** Adds a stone at a place and returns its number. It lies on the ground unless `y` says otherwise. */
export function put(state: GameState, content: Content, x: number, z: number, what: Put = {}): number {
  const { rock, sand } = state.world;
  const i = Math.floor(z) * NX + Math.floor(x);
  const { size = 1.5, alongX = 0, alongZ = 0, kind = 'flint', y = rock[i]! + sand[i]! } = what;
  const number = kindOf(content.abrasives, kind);
  const whole = content.abrasives.kinds[number]!.sand;
  Object.assign(next, { x, y, z, alongX, alongZ, up: 0, size, sand: size ** 3 * whole, gold: 0 });
  addStone(state, number);
  return state.abrasives.stones.count - 1;
}

/**
 * Lays as many flints as there can be before the cliff around column `spot`, five lines of them `apart` rows from one
 * another, and the ball in the middle of them.
 */
export function strew(state: GameState, content: Content, spot: number, apart = 2): void {
  for (let k = 0; k < content.abrasives.most; k++) {
    const x = Math.max(2, Math.min(NX - 3, spot - 25 + (k % 50)));
    put(state, content, x + 0.5, faceRow(state.world, x) - 0.5 - apart * (1 + Math.floor(k / 50)));
  }
  const { ball } = state.abrasives;
  if (ball.out === 1) toHand(state, ball);
  const x = Math.max(5, Math.min(NX - 6, spot));
  for (let z = faceRow(state.world, x) - 6; z > 10 && ball.out === 0; z -= 4) layBall(state, content.abrasives.ball, x, z);
}
