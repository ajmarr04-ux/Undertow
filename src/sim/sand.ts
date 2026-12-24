import { DEEP, DT, LOOSE_END, NX } from './constants';
import type { SandContent } from './content';
import type { GameState, World } from './state';

// Ported from the prototype. The sums keep its order, because a test compares the two bit by bit.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const FIRST = DEEP * WIDTH;
const END = LOOSE_END * WIDTH;
const STEP = DT;

/** Adds `amount` of sand with a gold share of `gold` to column `i`. */
export function addSand(world: World, i: number, amount: number, gold: number): void {
  const { sand } = world;
  const had = sand[i]!;
  world.gold[i] = (world.gold[i]! * had + gold * amount) / (had + amount || 1);
  sand[i] = had + amount;
}

function moveSand(world: World, from: number, to: number, amount: number): void {
  const n = Math.min(amount, world.sand[from]!);
  if (n <= 0.001) return;
  addSand(world, to, n, world.gold[from]!);
  world.sand[from]! -= n;
}

/** Lets sand slide from a column whose top is at `height` to a neighbour, if it is steep enough. */
function pileOnto(
  world: World,
  pile: SandContent['pile'],
  from: number,
  to: number,
  height: number,
  slope: number,
): void {
  const { rock, sand, capBottom, capTop } = world;
  const top = rock[to]! + sand[to]!;
  if (capTop[to] && top > capBottom[to]! - pile.underCap) return;
  const drop = height - rock[to]! - sand[to]!;
  if (drop > slope) moveSand(world, from, to, (drop - slope) * pile.rate);
}

/** Carries sand to a neighbour that is not too high above `height`, the top it comes from. */
function carryTo(
  world: World,
  from: number,
  to: number,
  height: number,
  climb: number,
  amount: number,
): void {
  const { rock, sand } = world;
  if (rock[to]! + sand[to]! < height + climb) moveSand(world, from, to, amount);
}

/** Slides steep sand, carries it with the water, and banks what has reached the deep. */
export function stepSand(state: GameState, content: SandContent): void {
  const { world, multiplier } = state;
  const { rock, sand, water, flowX, flowZ } = world;
  const { pile, carry } = content;
  const strength = 1 + (multiplier - 1) * carry.perMultiplier;
  // Every other step runs backward, so that sand does not favour one direction.
  const backward = (state.tick & 1) === 1;

  for (let q = FIRST; q < END; q++) {
    const i = backward ? END - 1 - (q - FIRST) : q;
    if (sand[i]! < 0.01) continue;
    const x = i % WIDTH;
    const height = rock[i]! + sand[i]!;
    const wet = water[i]! > content.wetDepth;
    const slope = wet ? pile.wetSlope : pile.drySlope;
    pileOnto(world, pile, i, i - WIDTH, height, slope);
    if (x > 0) pileOnto(world, pile, i, i - 1, height, slope);
    if (x < WIDTH - 1) pileOnto(world, pile, i, i + 1, height, slope);
    pileOnto(world, pile, i, i + WIDTH, height, slope);
    if (!wet) continue;

    const speedX = (flowX[i]! + (x < WIDTH - 1 ? flowX[i + 1]! : 0)) / 2;
    const speedZ = (flowZ[i]! + flowZ[i + WIDTH]!) / 2;
    const speed = Math.sqrt(speedX * speedX + speedZ * speedZ);
    if (speed <= carry.minSpeed) continue;
    const n = Math.min(carry.max, (speed - carry.minSpeed) * carry.rate * STEP * strength);
    const inward = speedZ > 0;
    const shareZ = ((n * Math.abs(speedZ)) / speed) * (inward ? carry.towardCoast : 1);
    carryTo(world, i, inward ? i + WIDTH : i - WIDTH, height, carry.climb, shareZ);
    const side = Math.sign(speedX);
    if (x + side >= 0 && x + side < WIDTH) {
      carryTo(world, i, i + side, height, carry.climb, (n * Math.abs(speedX)) / speed);
    }
  }

  for (let i = 0; i < FIRST; i++) {
    const n = sand[i]!;
    if (n <= 0) continue;
    state.sand += n * multiplier * content.value;
    state.gold += n * world.gold[i]! * content.value;
    sand[i] = 0;
  }
}
