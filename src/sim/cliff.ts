import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, SEA, WATER_END } from './constants';
import type { CliffContent, Content, Draw } from './content';
import { averageFace } from './coast';
import { sampleNoise } from './land';
import { latticeHash, mixSeed } from './noise';
import { nextRandom } from './random';
import { addSand } from './sand';
import type { GameState, World } from './state';

// Undercutting and falling slabs, ported from the prototype. The sums and the order of random
// numbers are the prototype's, because a test compares the two bit by bit.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const LEVEL = SEA;
const CLIFF = CLIFF_TOP;
const LOOSE = LOOSE_END * WIDTH;
/** The reach of a cap that no whole rock has been found for. */
const FAR = 99;

/** Room to work in. Nothing in it outlives a step, so it is not part of the state. */
export interface SlabScratch {
  /** Columns from each hanging cap to whole rock. 0 where there is no hanging cap. */
  readonly reach: Uint8Array;
  readonly caps: Int32Array;
  readonly stack: Int32Array;
  readonly group: Int32Array;
}

export function createSlabScratch(): SlabScratch {
  return {
    reach: new Uint8Array(N),
    caps: new Int32Array(N),
    stack: new Int32Array(N),
    group: new Int32Array(N),
  };
}

const draw = (rng: Int32Array, { min, span }: Draw): number => min + nextRandom(rng) * span;

/** How hard the water in column `j` hits the rock beside it. */
function hitFrom({ bed, water, energy }: World, u: CliffContent['undercut'], j: number): number {
  const e = energy[j]!;
  if (water[j]! < u.minDepth || e < u.minEnergy) return 0;
  const top = bed[j]! + water[j]!;
  if (top < LEVEL - u.lowest) return 0;
  return (e / u.energyUnit) ** 2 * (1 + Math.max(0, top - LEVEL) / u.runUp);
}

/** Wears rock at the tide line, and planes the drowned shelf. */
export function stepErosion(state: GameState, content: Content): void {
  const { world, rng, offset } = state;
  const { floor, rock, sand, capBottom, capTop, health, rockType, ore, water, energy } = world;
  const { grain, undercut, shelf } = content.cliff;
  const layers = content.layers.list;
  const mixed = mixSeed(state.seed);
  const strength = undercut.rate * DT * Math.sqrt(state.multiplier);
  const reach = Math.floor(averageFace(world) + undercut.behind) + 1;
  const end = Math.min(NZ - 1, WATER_END, reach);

  for (let z = DEEP + 1; z < end; z++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = z * WIDTH + x;
      const top = rock[i]!;
      if (capTop[i] === 0 && top > CLIFF) {
        const hit =
          hitFrom(world, undercut, i - WIDTH) +
          (x > 0 ? hitFrom(world, undercut, i - 1) : 0) +
          (x < WIDTH - 1 ? hitFrom(world, undercut, i + 1) : 0) +
          hitFrom(world, undercut, i + WIDTH);
        if (hit === 0) continue;
        const landZ = z + offset;
        const hardness =
          (grain.base + grain.noise.amount * sampleNoise(mixed, grain.noise, x, landZ)) *
          layers[rockType[i]!]!.hardness;
        const force = strength * Math.min(hit, undercut.maxHit);
        health[i]! -= (force * draw(rng, undercut.luck)) / hardness;
        if (health[i]! > 0) continue;
        const { capAbove, notchBelow } = undercut;
        capTop[i] = top;
        capBottom[i] =
          LEVEL + capAbove.base + Math.round(capAbove.vary * latticeHash(mixed, x, landZ));
        const notch =
          LEVEL - notchBelow.base - Math.round(notchBelow.vary * latticeHash(mixed, landZ, x));
        rock[i] = Math.max(floor[i]!, notch);
        addSand(world, i, undercut.yield, ore[i]!);
      } else if (
        top > floor[i]! &&
        water[i]! > shelf.minDepth &&
        sand[i]! < shelf.maxSand &&
        energy[i]! > shelf.minEnergy
      ) {
        const cut = Math.min(top - floor[i]!, shelf.rate * DT * energy[i]!);
        rock[i] = top - cut;
        addSand(world, i, cut * shelf.yield, ore[i]!);
      }
    }
  }
}

/** Columns from `j` to whole rock, as far as is known. */
function reachFrom({ rock, capTop }: World, reach: Uint8Array, whole: number, j: number): number {
  if (reach[j]! > 0) return reach[j]!;
  return rock[j]! > whole && capTop[j] === 0 ? 0 : FAR;
}

/** Finds how far each hanging cap is from whole rock. Returns how many caps there are. */
function measureCaps(world: World, slab: CliffContent['slab'], scratch: SlabScratch): number {
  const { capTop, capSpeed } = world;
  const { reach, caps } = scratch;
  const whole = LEVEL + slab.wholeAbove;
  let count = 0;
  for (let i = 0; i < LOOSE; i++) {
    const hangs = capTop[i] !== 0 && capSpeed[i] === 0;
    reach[i] = hangs ? FAR : 0;
    if (hangs) caps[count++] = i;
  }
  for (let pass = 0; pass < slab.passes; pass++) {
    for (let c = 0; c < count; c++) {
      const i = caps[c]!;
      const x = i % WIDTH;
      const nearest = Math.min(
        x > 0 ? reachFrom(world, reach, whole, i - 1) : FAR,
        x < WIDTH - 1 ? reachFrom(world, reach, whole, i + 1) : FAR,
        i >= WIDTH ? reachFrom(world, reach, whole, i - WIDTH) : FAR,
        reachFrom(world, reach, whole, i + WIDTH),
      );
      reach[i] = Math.min(reach[i]!, 1 + nearest);
    }
  }
  return count;
}

/** The first cap that hangs too far from whole rock, or -1. */
function findLooseCap(
  { seed, offset }: GameState,
  { hang }: CliffContent['slab'],
  { reach, caps }: SlabScratch,
  count: number,
): number {
  const mixed = mixSeed(seed);
  for (let c = 0; c < count; c++) {
    const i = caps[c]!;
    const landZ = Math.floor(i / WIDTH) + offset;
    const patchX = Math.floor((i % WIDTH) / hang.sizeX);
    const patchZ = Math.floor(landZ / hang.sizeZ);
    if (reach[i]! > hang.base + hang.vary * latticeHash(mixed, patchX, patchZ)) return i;
  }
  return -1;
}

/** Whether `j` is a hanging cap less than `radius` from `start`. */
function fallsWith(reach: Uint8Array, start: number, radius: number, j: number): boolean {
  if (j < 0 || reach[j] === 0) return false;
  const dx = (j % WIDTH) - (start % WIDTH);
  const dz = Math.floor(j / WIDTH) - Math.floor(start / WIDTH);
  return dx * dx + dz * dz < radius * radius;
}

/** Lets go of the cap at `start` and the caps connected to it. Returns how many. */
function dropSlab(
  { world, rng }: GameState,
  { radius, firstSpeed }: CliffContent['slab'],
  { reach, stack, group }: SlabScratch,
  start: number,
): number {
  // A cap that is taken gets reach 0, which is not needed any more, so it is not taken twice.
  reach[start] = 0;
  group[0] = start;
  stack[0] = start;
  let size = 1;
  let waiting = 1;
  while (waiting > 0) {
    const i = stack[--waiting]!;
    const x = i % WIDTH;
    for (let side = 0; side < 4; side++) {
      if ((side === 0 && x === 0) || (side === 1 && x === WIDTH - 1)) continue;
      const j = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - WIDTH : i + WIDTH;
      if (!fallsWith(reach, start, radius, j)) continue;
      reach[j] = 0;
      group[size++] = j;
      stack[waiting++] = j;
    }
  }
  for (let k = 0; k < size; k++) world.capSpeed[group[k]!] = draw(rng, firstSpeed);
  return size;
}

/**
 * Moves falling caps. Where one lands it becomes sand and throws the water toward the deep, never
 * faster than `maxSpeed`.
 */
function fallCaps(world: World, slab: CliffContent['slab'], maxSpeed: number): void {
  const { rock, sand, capBottom, capTop, capSpeed, health, ore, flowZ, foam } = world;
  for (let i = 0; i < LOOSE; i++) {
    if (capSpeed[i] === 0) continue;
    capSpeed[i]! += slab.gravity * DT;
    const fall = capSpeed[i]! * DT;
    const ground = rock[i]! + sand[i]!;
    capBottom[i]! -= fall;
    capTop[i]! -= fall;
    if (capBottom[i]! > ground) continue;
    const height = capTop[i]! - capBottom[i]!;
    capTop[i] = 0;
    capBottom[i] = 0;
    capSpeed[i] = 0;
    health[i] = 0;
    addSand(world, i, height * slab.yield, ore[i]!);
    if (i >= 2 * WIDTH) {
      const { at, front, further } = slab.splash;
      flowZ[i] = Math.max(-maxSpeed, flowZ[i]! - at);
      flowZ[i - WIDTH] = Math.max(-maxSpeed, flowZ[i - WIDTH]! - front);
      flowZ[i - 2 * WIDTH] = Math.max(-maxSpeed, flowZ[i - 2 * WIDTH]! - further);
    }
    foam[i] = 1;
    if (i >= WIDTH) foam[i - WIDTH] = 1;
  }
}

/**
 * Drops caps that hang too far out, one slab at a time, and moves the ones that are falling.
 * Returns how many columns let go in this step. The first of them is `scratch.group[0]`.
 */
export function stepSlabs(state: GameState, content: Content, scratch: SlabScratch): number {
  const { slab } = content.cliff;
  let size = 0;
  if (state.tick % slab.everyTicks === 0) {
    const count = measureCaps(state.world, slab, scratch);
    const start = findLooseCap(state, slab, scratch, count);
    if (start >= 0) size = dropSlab(state, slab, scratch, start);
  }
  fallCaps(state.world, slab, content.water.maxSpeed);
  return size;
}
