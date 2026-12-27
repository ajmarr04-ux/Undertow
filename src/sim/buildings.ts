import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, TICKS_PER_SECOND, WATER_END } from './constants';
import type { BuildingsContent, Content } from './content';
import { wake } from './placed';
import { addSand, load } from './sand';
import type { GameState, World } from './state';
import { breakUp } from './wood';

// Buildings on the cliff top. Each stands on the real columns under it, and weighs on them, so that an overhang
// there lets go sooner. When half of the columns are gone it turns over, and slides in with the slab. One of
// wood breaks into pieces where it meets the water. See wood.ts. One of stone sinks whole, and is from then on a
// part of the rock of the bed: `world.ruin` says how much of it. Water, sand, crabs and boulders meet that as
// raised ground, and a reef can be planted on it.
//
// What buildings look like is made from their numbers here. See building-shapes.ts.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const COLUMNS = N;
const FIRST = DEEP;
const LOOSE = LOOSE_END;
const WET = WATER_END;
const CLIFF = CLIFF_TOP;
const STEP = DT;
const TICKS = TICKS_PER_SECOND;
/** The share of the way to how far it leans that a building comes in a step. */
const LEANS = 0.05;

export interface Buildings {
  /** How many there are, falling ones too. The arrays have room for `most`, and the rest of them is 0. */
  count: number;
  /** Numbers in the lists of styles and sizes. */
  readonly style: Uint8Array;
  readonly size: Uint8Array;
  /** The seed of what it looks like. */
  readonly look: Int32Array;
  /** The first column and row that it stands on. */
  readonly x: Int32Array;
  readonly z: Int32Array;
  /** The height of its floor, which is that of the highest ground under it. */
  readonly base: Float32Array;
  /** 1 while somebody lives there. It is 0 from when the ground under it begins to go. */
  readonly home: Uint8Array;
  /** Steps since it began to fall. 0 while it stands. */
  readonly falling: Int32Array;
  /** How far it has turned over, and which way. While it stands it only leans. */
  readonly tilt: Float32Array;
  readonly headX: Float32Array;
  readonly headZ: Float32Array;
  /** The rest is only for one that falls: the middle of its floor. */
  readonly midX: Float32Array;
  readonly midY: Float32Array;
  readonly midZ: Float32Array;
  /** How fast it turns over, slides that way, and falls. */
  readonly spin: Float32Array;
  readonly slide: Float32Array;
  readonly down: Float32Array;
  /** How much what stands on each column weighs. 0 where nothing does. It follows from the rest. */
  readonly over: Float32Array;
}

/** The arrays with a number for each building, in the order of a save. */
export const BUILDING_ARRAYS = [
  'style', 'size', 'look', 'x', 'z', 'base', 'home', 'falling',
  'midX', 'midY', 'midZ', 'tilt', 'headX', 'headZ', 'spin', 'slide', 'down',
] as const satisfies readonly (keyof Buildings)[];

export const createBuildings = ({ most }: BuildingsContent): Buildings => ({
  count: 0,
  style: new Uint8Array(most),
  size: new Uint8Array(most),
  look: new Int32Array(most),
  x: new Int32Array(most),
  z: new Int32Array(most),
  base: new Float32Array(most),
  home: new Uint8Array(most),
  falling: new Int32Array(most),
  midX: new Float32Array(most),
  midY: new Float32Array(most),
  midZ: new Float32Array(most),
  tilt: new Float32Array(most),
  headX: new Float32Array(most),
  headZ: new Float32Array(most),
  spin: new Float32Array(most),
  slide: new Float32Array(most),
  down: new Float32Array(most),
  over: new Float32Array(N),
});

export function clearBuildings(buildings: Buildings): void {
  buildings.count = 0;
  for (let n = 0; n < BUILDING_ARRAYS.length; n++) buildings[BUILDING_ARRAYS[n]!].fill(0);
  buildings.over.fill(0);
}

// Standing.

/** A building to put on the coast. */
export interface BuildingPlan {
  /** Numbers in `content.styles` and in the sizes of that style. */
  readonly style: number;
  readonly size: number;
  /** The first column and row that it stands on. */
  readonly x: number;
  readonly z: number;
  /** Any whole number. The same one gives the same building. */
  readonly look: number;
  /** Whether somebody lives there: smoke comes from its chimney and its windows are lit. */
  readonly home: boolean;
}

/** The height of the floor of a building, or NaN where it cannot stand: only on whole, fairly level cliff. */
function floorFor({ world, buildings }: GameState, content: BuildingsContent, plan: BuildingPlan): number {
  const footprint = content.styles[plan.style]?.sizes[plan.size];
  const { x, z } = plan;
  if (!footprint || !Number.isInteger(x) || !Number.isInteger(z)) return NaN;
  if (x < 0 || x + footprint.wide > WIDTH || z < FIRST || z + footprint.deep > ROWS) return NaN;
  const { rock, sand, capTop } = world;
  let highest = -Infinity;
  let lowest = Infinity;
  for (let row = z; row < z + footprint.deep; row++) {
    for (let i = row * WIDTH + x; i < row * WIDTH + x + footprint.wide; i++) {
      if (rock[i]! <= CLIFF || capTop[i] !== 0 || sand[i]! > 0 || buildings.over[i] !== 0) return NaN;
      highest = Math.max(highest, rock[i]!);
      lowest = Math.min(lowest, rock[i]!);
    }
  }
  return highest - lowest <= content.slack ? highest : NaN;
}

/** Whether `placeBuilding` would put it there. */
export const canPlace = (state: GameState, content: BuildingsContent, plan: BuildingPlan): boolean =>
  state.buildings.count < state.buildings.style.length && !Number.isNaN(floorFor(state, content, plan));

/** Puts a building on the coast, if there is room and ground for it. Returns its number, or -1. */
export function placeBuilding(state: GameState, content: BuildingsContent, plan: BuildingPlan): number {
  if (!canPlace(state, content, plan)) return -1;
  const { buildings } = state;
  const k = buildings.count++;
  for (let n = 0; n < BUILDING_ARRAYS.length; n++) buildings[BUILDING_ARRAYS[n]!][k] = 0;
  buildings.base[k] = floorFor(state, content, plan);
  buildings.style[k] = plan.style;
  buildings.size[k] = plan.size;
  buildings.look[k] = plan.look;
  buildings.x[k] = plan.x;
  buildings.z[k] = plan.z;
  buildings.home[k] = Number(plan.home);
  weigh(buildings, content, k, content.styles[plan.style]!.weight);
  return k;
}

/** Writes what building `k` weighs on each column under it. */
export function weigh({ style, size, x, z, over }: Buildings, content: BuildingsContent, k: number, weight: number): void {
  const { wide, deep } = content.styles[style[k]!]!.sizes[size[k]!]!;
  for (let row = z[k]!; row < z[k]! + deep; row++) {
    over.fill(weight, row * WIDTH + x[k]!, row * WIDTH + x[k]! + wide);
  }
}

/** The last people have left building `k`: its fire is out and its windows are dark. */
export function emptyBuilding({ buildings }: GameState, k: number): void {
  buildings.home[k] = 0;
}

/** Takes building `k` out of the list. Those after it move up by one. */
function remove(buildings: Buildings, k: number): void {
  buildings.count--;
  for (let n = 0; n < BUILDING_ARRAYS.length; n++) {
    const array = buildings[BUILDING_ARRAYS[n]!];
    array.copyWithin(k, k + 1);
    array[buildings.count] = 0;
  }
}

/** Where the gone columns are, from the middle of the building, added up. */
const gone = new Float64Array(2);

/**
 * How many of the columns under building `k` are gone: those whose top falls, or is far below its floor. One that
 * hangs over a notch still holds it.
 */
export function goneUnder({ world, buildings }: GameState, content: BuildingsContent, k: number): number {
  const { rock, capTop, capSpeed } = world;
  const { wide, deep } = content.styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
  const lowest = buildings.base[k]! - content.drop;
  const x = buildings.x[k]!;
  const z = buildings.z[k]!;
  let count = 0;
  gone[0] = gone[1] = 0;
  for (let row = 0; row < deep; row++) {
    const first = (z + row) * WIDTH + x;
    for (let c = 0; c < wide; c++) {
      const i = first + c;
      const cap = capTop[i]!;
      if (capSpeed[i] === 0 && (cap === 0 ? rock[i]! : cap) >= lowest) continue;
      count++;
      gone[0]! += c - (wide - 1) / 2;
      gone[1]! += row - (deep - 1) / 2;
    }
  }
  return count;
}

// Falling.

/** Lets building `k` go. It turns over toward the columns that are gone. `goneUnder` has just found them. */
function letGo({ buildings }: GameState, content: BuildingsContent, k: number, count: number): void {
  const { wide, deep } = content.styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
  weigh(buildings, content, k, 0);
  buildings.falling[k] = 1;
  buildings.midX[k] = buildings.x[k]! + wide / 2;
  buildings.midY[k] = buildings.base[k]!;
  buildings.midZ[k] = buildings.z[k]! + deep / 2;
  head(buildings, k, count);
}

/**
 * Turns building `k` toward the `count` columns that `goneUnder` has just found gone, and toward the deep, where
 * the slab goes.
 */
function head({ headX, headZ }: Buildings, k: number, count: number): void {
  const toDeep = gone[1]! - 2 * count;
  const long = Math.sqrt(gone[0]! * gone[0]! + toDeep * toDeep);
  headX[k] = long === 0 ? 0 : gone[0]! / long;
  headZ[k] = long === 0 ? -1 : toDeep / long;
}

/** The top of what lies or hangs at column `i`, water left out. */
const topOf = ({ rock, sand, capTop }: World, i: number): number =>
  capTop[i] === 0 ? rock[i]! + sand[i]! : capTop[i]!;

const cellAt = (x: number, z: number): number =>
  Math.max(0, Math.min(ROWS - 1, Math.floor(z))) * WIDTH + Math.max(0, Math.min(WIDTH - 1, Math.floor(x)));

/** Pushes the water away from where building `k` falls into it, on all sides. The solver does the rest. */
function splash({ world, buildings }: GameState, content: BuildingsContent, maxSpeed: number, k: number): void {
  const { flowX, flowZ, water, foam } = world;
  const { reach, speed } = content.fall.splash;
  const { wide, deep } = content.styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
  const middleX = buildings.midX[k]!;
  const middleZ = buildings.midZ[k]!;
  const half = (wide + deep) / 4;
  const far = half + reach;
  for (let row = Math.max(1, Math.floor(middleZ - far)); row <= middleZ + far && row < WET; row++) {
    for (let x = Math.max(1, Math.floor(middleX - far)); x <= middleX + far && x < WIDTH; x++) {
      const i = row * WIDTH + x;
      if (water[i]! < 0.5) continue;
      const dx = x + 0.5 - middleX;
      const dz = row + 0.5 - middleZ;
      const away = Math.sqrt(dx * dx + dz * dz);
      if (away >= far || away < 0.01) continue;
      const push = speed * Math.min(1, (far - away) / reach);
      flowX[i] = Math.max(-maxSpeed, Math.min(maxSpeed, flowX[i]! + (push * dx) / away));
      flowZ[i] = Math.max(-maxSpeed, Math.min(maxSpeed, flowZ[i]! + (push * dz) / away));
      if (away < half) foam[i] = 1;
    }
  }
}

/** Whether the floor of a building of stone fits on the bed there, with nothing in the way. */
function canSink({ rock, capTop, boulder, coral, ruin, post }: World, first: number, wide: number, deep: number, high: number): boolean {
  for (let row = 0; row < deep; row++) {
    for (let i = first + row * WIDTH; i < first + row * WIDTH + wide; i++) {
      // Higher than this, its top would count as cliff.
      if (rock[i]! + high > CLIFF - 0.5 || capTop[i] !== 0) return false;
      if (boulder[i] !== 0 || coral[i] !== 0 || ruin[i] !== 0 || post[i] !== 0) return false;
    }
  }
  return true;
}

/**
 * Building `k` of stone comes to rest on the bed, at the first place from there toward the deep that has room,
 * and is a part of the rock. If there is none, the stones fall apart into sand, as the cliff does near the deep.
 */
function comeToRest(state: GameState, content: Content, k: number): void {
  const { world, buildings } = state;
  const { stands, search } = content.buildings.stone;
  const { clearYield } = content.cliff.slide;
  const { wide, deep } = content.buildings.styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
  const x = Math.max(0, Math.min(WIDTH - wide, Math.round(buildings.midX[k]! - wide / 2)));
  const from = Math.max(FIRST, Math.min(LOOSE - deep, Math.round(buildings.midZ[k]! - deep / 2)));
  let z = from;
  while (z >= Math.max(FIRST, from - search) && !canSink(world, z * WIDTH + x, wide, deep, stands)) z--;
  const fits = z >= Math.max(FIRST, from - search);
  for (let row = fits ? z : from; row < (fits ? z : from) + deep; row++) {
    for (let i = row * WIDTH + x; i < row * WIDTH + x + wide; i++) {
      if (fits) {
        world.rock[i]! += stands;
        world.ruin[i] = stands;
      } else {
        load[0] = stands * clearYield;
        addSand(world, i, world.ore, i);
      }
    }
  }
  wake(state, x, fits ? z : from);
}

/** Moves building `k`, which falls, by one step. Returns whether there is nothing left of it. */
function fall(state: GameState, content: Content, k: number): boolean {
  const { world, buildings } = state;
  const { bed, water } = world;
  const { midX, midY, midZ, headX, headZ, tilt, spin, slide, down, falling } = buildings;
  const { fall: way, stone, styles, drop, wood } = content.buildings;
  const { stone: sinks = false } = styles[buildings.style[k]!]!;
  falling[k]!++;

  const lean = Math.sin(tilt[k]!);
  const here = cellAt(midX[k]!, midZ[k]!);
  const wet = world.capTop[here] === 0 && water[here]! > wood.draft;
  const surface = wet ? bed[here]! + water[here]! : -Infinity;
  const under = sinks && midY[k]! < surface;
  if (under) {
    // The water holds it up, and sets it right again.
    tilt[k]! -= tilt[k]! * stone.ease;
    slide[k]! -= slide[k]! * stone.ease;
    down[k]! += (stone.sink - down[k]!) * stone.ease;
  } else {
    spin[k]! += (way.tip.start + way.tip.gain * lean) * STEP;
    tilt[k] = Math.min(way.tip.most, tilt[k]! + spin[k]! * STEP);
    slide[k]! += way.slide * lean * STEP;
    down[k]! += way.gravity * STEP;
  }
  const toX = Math.max(0, Math.min(WIDTH - 0.01, midX[k]! + headX[k]! * slide[k]! * STEP));
  const toZ = Math.max(0, Math.min(ROWS - 0.01, midZ[k]! + headZ[k]! * slide[k]! * STEP));
  if (topOf(world, cellAt(toX, toZ)) <= midY[k]! + way.climb) {
    midX[k] = toX;
    midZ[k] = toZ;
  } else slide[k] = 0;

  const at = cellAt(midX[k]!, midZ[k]!);
  const ground = topOf(world, at);
  const was = midY[k]!;
  midY[k] = was - down[k]! * STEP;
  const lands = midY[k]! <= ground;
  if (lands) {
    // It rides on a cap that falls, and slides off one that does not.
    midY[k] = ground;
    down[k] = world.capSpeed[at]!;
  }
  if (surface > -Infinity && was > surface && midY[k]! <= surface) {
    splash(state, content.buildings, content.water.maxSpeed, k);
    wake(state, at % WIDTH, Math.floor(at / WIDTH));
  }
  const isDown = lands && world.capTop[at] === 0 && ground < buildings.base[k]! - drop;
  const over = falling[k]! > way.longest * TICKS;
  if (sinks) {
    if (!isDown && !over) return false;
    comeToRest(state, content, k);
    return true;
  }
  if (midY[k]! > surface && !isDown && !over) return false;
  breakUp(state, content.buildings, k);
  return true;
}

/** Lets every building that has lost its ground go, and moves those that fall. */
export function stepBuildings(state: GameState, content: Content): void {
  const { buildings } = state;
  const { styles, fall: way } = content.buildings;
  for (let k = 0; k < buildings.count; ) {
    if (buildings.falling[k] === 0) {
      const count = goneUnder(state, content.buildings, k);
      const { wide, deep } = styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
      const most = wide * deep * way.share;
      if (count > 0) {
        buildings.home[k] = 0;
        head(buildings, k, count);
        const { tilt } = buildings;
        tilt[k]! += ((way.lean * Math.min(count, most)) / most - tilt[k]!) * LEANS;
      }
      if (count < most) {
        k++;
        continue;
      }
      letGo(state, content.buildings, k, count);
    }
    if (fall(state, content, k)) remove(buildings, k);
    else k++;
  }
}

/** Takes the buildings along when the land slides one row toward the deep. */
export function slideBuildings({ buildings }: GameState): void {
  const { count, z, midZ, over } = buildings;
  if (count === 0) return;
  over.copyWithin(0, WIDTH);
  over.fill(0, COLUMNS - WIDTH);
  for (let k = 0; k < count; k++) {
    z[k]!--;
    if (buildings.falling[k]! > 0) midZ[k] = Math.max(0, midZ[k]! - 1);
  }
}
