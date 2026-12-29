import { DEEP, FLOOR_TOP, NX, NZ } from './constants';
import type { BallContent, Content } from './content';
import { wake } from './placed';
import type { GameState, World } from './state';
import { wallRow } from './wall';

// The iron ball. It is the player's for good once it is bought: it lies on the bed or is in the hand, and is never lost or
// worn. The levels say whether there is one, and `out` whether it lies on the bed. It is picked up and put down as a boulder
// is. How it rolls and what it smashes is in stone-steps.ts, with the stones.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;

export interface Ball {
  /** 1 while it lies on the bed. 0 in the hand, or before it is bought. */
  out: number;
  /** The place of its middle, and the height of its lower side. `z` counts rows from the deep. */
  x: number;
  y: number;
  z: number;
  alongX: number;
  alongZ: number;
  /** How fast and how deep the water was in the last step at each of the places around it. */
  readonly wasX: Float32Array;
  readonly wasZ: Float32Array;
  readonly wasDeep: Float32Array;
  /** 1 while it lies still, settled into the bed. */
  still: number;
  /** How far it has rolled, in radians, for the picture. */
  turnX: number;
  turnZ: number;
  /** How often it has struck rock. */
  hits: number;
}

/** At so many places around it the ball feels the water. */
export const SIDES = 8;

export const createBall = (): Ball => ({
  out: 0, x: 0, y: 0, z: 0, alongX: 0, alongZ: 0, wasX: new Float32Array(SIDES), wasZ: new Float32Array(SIDES),
  wasDeep: new Float32Array(SIDES), still: 1, turnX: 0, turnZ: 0, hits: 0,
});

/** The highest ground under the middle of a ball there. */
export function groundUnder({ rock, sand }: World, x: number, z: number): number {
  const column = Math.floor(x);
  const row = Math.floor(z);
  let ground = -Infinity;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (column + dx < 0 || column + dx >= WIDTH || row + dz < 0 || row + dz >= ROWS) continue;
      const i = (row + dz) * WIDTH + column + dx;
      // A boulder that has been put there is in the way, but not under it.
      if (rock[i]! <= FLOOR_TOP) ground = Math.max(ground, rock[i]! + sand[i]!);
    }
  }
  return ground > -Infinity ? ground : rock[row * WIDTH + column]!;
}

/** Whether a ball that lies with its middle in column `x`, row `z` has only open bed under it. */
function fits({ world }: GameState, { wide }: BallContent, x: number, z: number): boolean {
  const { rock, capTop, boulder, coral, post } = world;
  const half = Math.floor(wide / 2);
  if (x < half || x > WIDTH - 1 - half || z < FIRST + half || z > ROWS - 1 - half) return false;
  for (let row = z - half; row <= z + half; row++) {
    for (let i = row * WIDTH + x - half; i <= row * WIDTH + x + half; i++) {
      if (rock[i]! > FLOOR_TOP || capTop[i] !== 0 || boulder[i] !== 0 || coral[i] !== 0 || post[i] !== 0) return false;
    }
  }
  return true;
}

/** The column nearest to column `x`, row `z` where the ball would lie, as an index, or -1 when it has no room. */
export function ballRestFor(state: GameState, content: BallContent, atX: number, atZ: number): number {
  const { near, wide } = content;
  const end = wallRow(state) - Math.floor(wide / 2);
  const x = Math.round(atX);
  const z = Math.round(atZ);
  let best = -1;
  let least = near * near + 1;
  for (let dz = -near; dz <= near; dz++) {
    for (let dx = -near; dx <= near; dx++) {
      const far = dx * dx + dz * dz;
      if (far >= least || z + dz >= end || !fits(state, content, x + dx, z + dz)) continue;
      least = far;
      best = (z + dz) * WIDTH + x + dx;
    }
  }
  return best;
}

/** Whether the ball lies over column `x`, row `z`. */
export function isBallAt({ abrasives }: GameState, { wide }: BallContent, x: number, z: number): boolean {
  if (abrasives.ball.out === 0) return false;
  const dx = x + 0.5 - abrasives.ball.x;
  const dz = z + 0.5 - abrasives.ball.z;
  return dx * dx + dz * dz <= (wide * wide) / 4;
}

function rest(ball: Ball): void {
  ball.alongX = ball.alongZ = 0;
  ball.still = 1;
}

/** Takes the ball at column `x`, row `z` into the hand. Returns whether it was there. */
export function liftBall(state: GameState, content: BallContent, x: number, z: number): boolean {
  if (!isBallAt(state, content, x, z)) return false;
  const { ball } = state.abrasives;
  toHand(state, ball);
  return true;
}

/** The ball is in the hand again. */
export function toHand(state: GameState, ball: Ball): void {
  wake(state, Math.floor(ball.x), Math.floor(ball.z));
  ball.out = 0;
  rest(ball);
}

/** Puts the ball from the hand down at column `x`, row `z`, or near it. If there is no room it stays. */
export function layBall(state: GameState, content: BallContent, x: number, z: number): boolean {
  const { ball } = state.abrasives;
  if (content.count === 0 || ball.out === 1) return false;
  const i = ballRestFor(state, content, x, z);
  if (i < 0) return false;
  ball.out = 1;
  ball.x = (i % WIDTH) + 0.5;
  ball.z = Math.floor(i / WIDTH) + 0.5;
  ball.y = groundUnder(state.world, ball.x, ball.z);
  ball.wasX.fill(0);
  ball.wasZ.fill(0);
  ball.wasDeep.fill(0);
  rest(ball);
  wake(state, i % WIDTH, Math.floor(i / WIDTH));
  return true;
}

/** Whether the player holds it, in the hand or over the bed. */
export const isBallInHand = ({ abrasives: { ball } }: GameState, { count }: BallContent): boolean =>
  count > 0 && ball.out === 0;

/** Takes the ball off a coast that has just been built. */
export function clearBall(ball: Ball): void {
  ball.out = ball.x = ball.y = ball.z = ball.turnX = ball.turnZ = ball.hits = 0;
  ball.wasX.fill(0);
  ball.wasZ.fill(0);
  ball.wasDeep.fill(0);
  rest(ball);
}

/** Takes the ball along when the land slides one row toward the deep. In the deep it goes to the hand. */
export function slideBall(state: GameState, { abrasives: numbers }: Content): void {
  const { ball } = state.abrasives;
  if (ball.out === 0) return;
  ball.z--;
  if (ball.z - numbers.ball.wide / 2 < FIRST) toHand(state, ball);
}
