import { leaveBoulder } from './boulders';
import { addCloud } from './cloud';
import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, SEA, TILE_Z, WATER_END } from './constants';
import type { CliffContent, Content, Draw, RockLayer } from './content';
import { averageFace } from './coast';
import { isLivedOn } from './hamlets';
import { sampleNoiseInto } from './land';
import { limited } from './limit';
import { latticeHash, mixSeed } from './noise';
import { nextRandom } from './random';
import { addSand, load } from './sand';
import { ALL_AWAKE, type Awake } from './sleep';
import { leaveStone } from './stones';
import { FALLS, wallRow } from './wall';
import type { GameState, World } from './state';

// Undercutting and falling slabs, ported from the prototype. The sums and the order of random
// numbers are the prototype's, because a test compares the two bit by bit.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const LEVEL = SEA;
const CLIFF = CLIFF_TOP;
const LOOSE = LOOSE_END * WIDTH;
const TILE_ROWS = TILE_Z;
/** The reach of a cap that no whole rock has been found for. */
const FAR = 99;

/** The last value of noise. */
const sampled = new Float64Array(2);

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

/** Voxels that just sank or fell, or health that was just worn off, and the mud they make. */
const sunk = new Float64Array(1);

/**
 * Lets column `i` of soft rock sink as far as it has worn since its health was `sunk[0]`. What sinks
 * becomes as much sand as a falling cap would, and clouds the water.
 */
function sink(
  world: World,
  { cliff, water, layers }: Content,
  slump: NonNullable<RockLayer['slump']>,
  i: number,
): void {
  const { rock, rockType, health, ore } = world;
  const top = rock[i]!;
  const lowest = LEVEL + slump.to;
  if (top <= lowest) return;
  const left = (top - lowest) * (Math.max(0, health[i]!) / sunk[0]!);
  rock[i] = lowest + left;
  sunk[0] = top - lowest - left;
  load[0] = sunk[0]! * cliff.slab.yield * (layers.list[rockType[i]!]!.sand ?? 1);
  addSand(world, i, ore, i);
  sunk[0]! *= slump.cloud;
  addCloud(world, i, sunk, water.dry);
}

/** How many times as fast upgrades let the rock of each layer wear, in this step. */
const faster = new Float64Array(256);
/** And from which multiplier on anything wears it, and how many times as much sand it leaves. */
const hurtFrom = new Float64Array(256);
const leaves = new Float64Array(256);

/**
 * Works out `faster` and the two after it. A coast that falls faster than the sea can fill it leaves the bay with too little
 * water or too much, so there is a limit to how fast upgrades and the streak, which wears rock `rhythm`
 * times as fast, can bring soft rock down. The streak alone is never held back.
 */
function measureDamage(
  { damage, safe }: CliffContent['undercut'],
  layers: readonly RockLayer[],
  rhythm: number,
): void {
  for (let k = 0; k < layers.length; k++) {
    // How fast this layer wears by the streak alone, next to rock of hardness 1.
    const alone = rhythm / layers[k]!.hardness;
    faster[k] = damage === 1 ? 1 : Math.max(1, limited(damage * alone, safe) / alone);
    hurtFrom[k] = layers[k]!.hurtFrom ?? 0;
    leaves[k] = layers[k]!.sand ?? 1;
  }
}

/**
 * A blow on the rock: the health that it takes from rock with a plain grain, and the heights of its lower and its upper
 * side. Afterward the first is the health that it has taken. In an array for the same reason as `load` in sand.ts.
 */
export const blow = new Float64Array(3);
export const [FORCE, LOW, HIGH] = [0, 1, 2] as const;
/** Between these it breaks what the water breaks, and no more. */
export const byWater = (): void => {
  blow[LOW] = blow[HIGH] = LEVEL;
};
byWater();

/** The first row that the water did not wear in the last step of erosion. Nothing else wears it either. */
let wornTo = 0;

/**
 * Column `i` has no health left. It becomes a notch with a cap hanging over it, or only a notch where the rock slumps.
 * The notch reaches at least from the lower to the upper side of the `blow` that broke it.
 */
function breakThrough(state: GameState, content: Content, mixed: number, i: number, slumps: boolean): void {
  const { world, offset } = state;
  const { floor, rock, rockType, capBottom, capTop, ore } = world;
  const { capAbove, notchBelow, yield: left } = content.cliff.undercut;
  const x = i % WIDTH;
  const landZ = Math.floor(i / WIDTH) + offset;
  const top = rock[i]!;
  const hangs = LEVEL + capAbove.base + Math.round(capAbove.vary * latticeHash(mixed, x, landZ));
  // Rock that has only just grown again can be too low to hang.
  if (!slumps && top > hangs + 1) {
    capTop[i] = top;
    capBottom[i] = blow[HIGH]! > hangs ? Math.max(hangs, Math.min(top - 2, blow[HIGH]!)) : hangs;
  }
  const notch = LEVEL - notchBelow.base - Math.round(notchBelow.vary * latticeHash(mixed, landZ, x));
  rock[i] = Math.max(floor[i]!, Math.min(notch, Math.floor(blow[LOW]!)));
  load[0] = left * (content.layers.list[rockType[i]!]!.sand ?? 1);
  // Rock that slumps does not fall, so this is when its stones come free.
  if (slumps) leaveStone(state, content, i, 1);
  addSand(world, i, ore, i);
}

function strike(state: GameState, content: Content, i: number): void {
  const { world, seed, offset } = state;
  const { floor, rock, capTop, health, rockType, ore, boulder, coral, ruin, post } = world;
  const { grain, shelf } = content.cliff;
  const force = blow[FORCE]!;
  blow[FORCE] = 0;
  const z = Math.floor(i / WIDTH);
  if (state.crossing.stage === FALLS || z <= DEEP || z >= wornTo) return;
  if (isLivedOn(state, content, content.abrasives.hit.clear, i % WIDTH, z)) return;
  const layer = content.layers.list[rockType[i]!]!;
  // Nor do stones hurt what no crest can hurt.
  if (state.multiplier < (layer.hurtFrom ?? 0)) return;
  const top = rock[i]!;
  if (capTop[i] === 0 && top > CLIFF) {
    const mixed = mixSeed(seed);
    sampleNoiseInto(sampled, mixed, grain.noise, i % WIDTH, z + offset);
    const had = health[i]!;
    const taken = Math.min(had, force / (grain.base + grain.noise.amount * sampled[0]!));
    const { slump } = layer;
    sunk[0] = had;
    health[i] = had - taken;
    if (slump) sink(world, content, slump, i);
    if (had - taken < 0.0001) {
      health[i] = 0;
      breakThrough(state, content, mixed, i, slump !== undefined);
      state.abrasives.smashed++;
    }
    blow[FORCE] = taken;
    state.abrasives.struck += taken;
  } else if (
    top > floor[i]! + ruin[i]! && top <= CLIFF && boulder[i] === 0 && coral[i] === 0 && post[i] === 0
  ) {
    const cut = Math.min(top - floor[i]! - ruin[i]!, force * content.abrasives.hit.plane);
    rock[i] = top - cut;
    load[0] = cut * shelf.yield * (layer.sand ?? 1);
    addSand(world, i, ore, i);
    state.abrasives.planed += cut;
  }
}

/**
 * Something hard strikes column `i` with `blow`. It takes health from whole cliff, as the water does, and planes low rock
 * that is in its way. It does nothing where the water could not wear anything: not to the wall, nor to a boulder, a
 * reef, a ruin or a post. Nor does it to the ground of a hamlet and what is just before it, until the last one has left.
 */
export function strikeRock(state: GameState, content: Content, i: number): void {
  let left = blow[FORCE]!;
  let taken = 0;
  // What the column could not take goes on to those beside and behind it, so that a hard blow leaves a crater.
  for (let n = 0; n < CRATER_X.length && left > 0.001; n++) {
    const x = (i % WIDTH) + CRATER_X[n]!;
    if (x < 0 || x >= WIDTH) continue;
    blow[FORCE] = left;
    strike(state, content, i + CRATER_X[n]! + CRATER_Z[n]! * WIDTH);
    taken += blow[FORCE]!;
    left -= blow[FORCE]!;
    // It goes no farther through what it has not broken.
    if (n === 0 && blow[FORCE] === 0) break;
  }
  blow[FORCE] = taken;
  byWater();
}
/** The columns of a crater, from the one that is struck outward and into the land. */
const CRATER_X = [0, -1, 1, 0, -1, 1, -2, 2, 0, -2, 2, -1, 1, 0];
const CRATER_Z = [0, 0, 0, 1, 1, 1, 0, 0, 2, 1, 1, 2, 2, 3];

/** Wears rock at the tide line, and planes the drowned shelf. */
export function stepErosion(state: GameState, content: Content, awake: Awake = ALL_AWAKE): void {
  const { count, from, to, perRow } = awake.runs;
  const { world, rng, offset, multiplier } = state;
  const { floor, rock, sand, capTop, health, rockType, ore, boulder, coral, ruin, post, bed, water, energy } = world;
  const { grain, undercut, shelf } = content.cliff;
  const { minDepth, minEnergy, energyUnit, runUp } = undercut;
  const lowest = LEVEL - undercut.lowest;
  const layers = content.layers.list;
  const mixed = mixSeed(state.seed);
  const rhythm = Math.sqrt(multiplier);
  measureDamage(undercut, layers, rhythm);
  const strength = undercut.rate * DT * rhythm;
  const reach = Math.floor(averageFace(world) + undercut.behind) + 1;
  // Nothing wears the wall. See crossing.ts.
  const end = Math.min(NZ - 1, WATER_END, reach, wallRow(state));
  wornTo = end;

  for (let z = DEEP + 1; z < end; z++) {
    const tz = Math.floor(z / TILE_ROWS);
    for (let r = tz * perRow; r < tz * perRow + count[tz]!; r++) {
      for (let x = from[r]!; x < to[r]!; x++) {
        const i = z * WIDTH + x;
        if (multiplier < hurtFrom[rockType[i]!]!) continue;
        const top = rock[i]!;
        if (capTop[i] === 0 && top > CLIFF) {
          // How hard the water beside it hits.
          let hit = 0;
          for (let side = 0; side < 4; side++) {
            if ((side === 1 && x === 0) || (side === 2 && x === WIDTH - 1)) continue;
            const j = side === 0 ? i - WIDTH : side === 1 ? i - 1 : side === 2 ? i + 1 : i + WIDTH;
            const e = energy[j]!;
            if (e < minEnergy || water[j]! < minDepth) continue;
            const surface = bed[j]! + water[j]!;
            if (surface < lowest) continue;
            hit += (e / energyUnit) ** 2 * (1 + Math.max(0, surface - LEVEL) / runUp);
          }
          if (hit === 0) continue;
          const landZ = z + offset;
          sampleNoiseInto(sampled, mixed, grain.noise, x, landZ);
          const { hardness: hard, slump, mud } = layers[rockType[i]!]!;
          const hardness = (grain.base + grain.noise.amount * sampled[0]!) * hard;
          const force = strength * Math.min(hit, undercut.maxHit) * faster[rockType[i]!]!;
          if (slump || mud) sunk[0] = health[i]!;
          health[i]! -= (force * draw(rng, undercut.luck)) / hardness;
          if (slump) sink(world, content, slump, i);
          else if (mud) {
            sunk[0] = (sunk[0]! - Math.max(0, health[i]!)) * mud.worn;
            addCloud(world, i, sunk, content.water.dry);
          }
          if (health[i]! > 0) continue;
          breakThrough(state, content, mixed, i, slump !== undefined);
        } else if (
          top > floor[i]! + ruin[i]! &&
          boulder[i] === 0 &&
          coral[i] === 0 &&
          post[i] === 0 &&
          water[i]! > shelf.minDepth &&
          sand[i]! < shelf.maxSand &&
          energy[i]! > shelf.minEnergy
        ) {
          const cut = Math.min(top - floor[i]! - ruin[i]!, shelf.rate * DT * energy[i]!);
          rock[i] = top - cut;
          load[0] = cut * shelf.yield * leaves[rockType[i]!]!;
          addSand(world, i, ore, i);
        }
      }
    }
  }
}

/** Columns from `j` to whole rock, as far as is known. The wall, from column `wall` on, holds no cap. */
function reachFrom({ rock, capTop }: World, reach: Uint8Array, whole: number, wall: number, j: number): number {
  if (reach[j]! > 0) return reach[j]!;
  return rock[j]! > whole && capTop[j] === 0 && j < wall ? 0 : FAR;
}

/** Finds how far each hanging cap is from whole rock. Returns how many caps there are. */
function measureCaps(state: GameState, slab: CliffContent['slab'], scratch: SlabScratch): number {
  const { world } = state;
  const wall = wallRow(state) * WIDTH;
  // Each sweep sees one column further, and caps may hang so much further out.
  const passes = slab.passes + Math.ceil(slab.hang.further);
  const { capTop, capSpeed } = world;
  const { reach, caps } = scratch;
  const whole = LEVEL + slab.wholeAbove;
  let count = 0;
  for (let i = 0; i < LOOSE; i++) {
    const hangs = capTop[i] !== 0 && capSpeed[i] === 0;
    reach[i] = hangs ? FAR : 0;
    if (hangs) caps[count++] = i;
  }
  for (let pass = 0; pass < passes; pass++) {
    for (let c = 0; c < count; c++) {
      const i = caps[c]!;
      const x = i % WIDTH;
      const nearest = Math.min(
        x > 0 ? reachFrom(world, reach, whole, wall, i - 1) : FAR,
        x < WIDTH - 1 ? reachFrom(world, reach, whole, wall, i + 1) : FAR,
        i >= WIDTH ? reachFrom(world, reach, whole, wall, i - WIDTH) : FAR,
        reachFrom(world, reach, whole, wall, i + WIDTH),
      );
      reach[i] = Math.min(reach[i]!, 1 + nearest);
    }
  }
  return count;
}

/** The first cap that hangs too far from whole rock, or -1. */
function findLooseCap(
  { seed, offset, world: { rockType }, buildings: { over } }: GameState,
  { cliff, layers }: Content,
  { reach, caps }: SlabScratch,
  count: number,
): number {
  const { hang } = cliff.slab;
  const mixed = mixSeed(seed);
  for (let c = 0; c < count; c++) {
    const i = caps[c]!;
    const landZ = Math.floor(i / WIDTH) + offset;
    const patchX = Math.floor((i % WIDTH) / hang.sizeX);
    const patchZ = Math.floor(landZ / hang.sizeZ);
    const most = hang.base + hang.vary * latticeHash(mixed, patchX, patchZ);
    const far = most * (layers.list[rockType[i]!]!.slab?.hang ?? 1) + hang.further;
    // What stands on it weighs it down.
    if (reach[i]! > far / (1 + over[i]!)) return i;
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
  { cliff, layers }: Content,
  { reach, stack, group }: SlabScratch,
  start: number,
): number {
  const { firstSpeed } = cliff.slab;
  const radius = layers.list[world.rockType[start]!]!.slab?.radius ?? cliff.slab.radius;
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

/** Whether the fall of the cap at column `i` leaves a boulder: one column in each patch of land does. */
function holdsBoulder(
  { seed, offset }: GameState,
  { everyColumns, everyRows }: NonNullable<RockLayer['boulders']>,
  i: number,
): boolean {
  const mixed = mixSeed(seed);
  const x = i % WIDTH;
  const landZ = Math.floor(i / WIDTH) + offset;
  const patchX = Math.floor(x / everyColumns);
  const patchZ = Math.floor(landZ / everyRows);
  return (
    x - patchX * everyColumns === Math.floor(latticeHash(mixed, patchX, patchZ) * everyColumns) &&
    landZ - patchZ * everyRows === Math.floor(latticeHash(mixed, patchZ, patchX) * everyRows)
  );
}

/** Throws the water toward the deep where a cap lands, at `i`, and in `rows` rows in front of it. */
function throwWater(
  { flowZ, water }: World,
  { at, front, further, size }: CliffContent['slab']['splash'],
  rows: number,
  maxSpeed: number,
  i: number,
): void {
  const last = Math.max(0, Math.floor(i / WIDTH) - rows) * WIDTH;
  let thrown = 0;
  let j = i;
  for (; j >= last; j -= WIDTH) {
    const push = j === i ? at : j === i - WIDTH ? front : further;
    flowZ[j] = Math.max(-maxSpeed, flowZ[j]! - push);
    thrown += push * water[j]!;
  }
  // A bigger splash is a longer wave. Each row in front takes as much as it can.
  let more = thrown * (size - 1);
  for (; more > 0 && j >= WIDTH; j -= WIDTH) {
    const was = flowZ[j]!;
    flowZ[j] = Math.max(-maxSpeed, was - Math.min(further, more / water[j]!));
    more -= (was - flowZ[j]!) * water[j]!;
  }
}

/**
 * Moves falling caps. Where one lands it becomes sand, and a boulder in some places, and throws the
 * water toward the deep, never faster than `maxSpeed`.
 */
function fallCaps(state: GameState, content: Content): void {
  const { world } = state;
  const { slab } = content.cliff;
  const { maxSpeed } = content.water;
  const { rockType } = world;
  const { rock, sand, capBottom, capTop, capSpeed, health, ore, foam } = world;
  let falling = 0;
  for (let i = 0; i < LOOSE; i++) {
    if (capSpeed[i] === 0) continue;
    falling++;
    capSpeed[i]! += slab.gravity * DT;
    const fall = capSpeed[i]! * DT;
    const ground = rock[i]! + sand[i]!;
    capBottom[i]! -= fall;
    capTop[i]! -= fall;
    if (capBottom[i]! > ground) continue;
    const layer = content.layers.list[rockType[i]!]!;
    const height = capTop[i]! - capBottom[i]!;
    capTop[i] = 0;
    capBottom[i] = 0;
    capSpeed[i] = 0;
    health[i] = 0;
    load[0] = height * slab.yield * (layer.sand ?? 1);
    leaveStone(state, content, i, state.abrasives.crowd);
    addSand(world, i, ore, i);
    if (i >= 2 * WIDTH) throwWater(world, slab.splash, layer.slab?.splashRows ?? 2, maxSpeed, i);
    if (layer.mud !== undefined) {
      sunk[0] = height * layer.mud.falls;
      addCloud(world, i, sunk, content.water.dry);
    }
    foam[i] = 1;
    if (i >= WIDTH) foam[i - WIDTH] = 1;
    if (layer.boulders && holdsBoulder(state, layer.boulders, i)) {
      leaveBoulder(state, content, i % WIDTH, Math.floor(i / WIDTH));
    }
  }
  state.abrasives.crowd = falling;
}

/**
 * Drops caps that hang too far out, one slab at a time, and moves the ones that are falling.
 * Returns how many columns let go in this step. The first of them is `scratch.group[0]`.
 */
export function stepSlabs(state: GameState, content: Content, scratch: SlabScratch): number {
  const { slab } = content.cliff;
  let size = 0;
  if (state.tick % slab.everyTicks === 0) {
    const count = measureCaps(state, slab, scratch);
    const start = findLooseCap(state, content, scratch, count);
    if (start >= 0) size = dropSlab(state, content, scratch, start);
  }
  fallCaps(state, content);
  return size;
}
