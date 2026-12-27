import { DEEP, DT, NX, NZ, TICKS_PER_SECOND } from './constants';
import type { BuildingsContent, Content } from './content';
import { nextRandom } from './random';
import type { GameState, World } from './state';

// What is left of buildings of wood: planks, roofs and barrels. They float, and go where the water in their
// column goes, for as long as they are not soaked. In the deep they are paid as gold. Nothing here changes the water.
//
// Water carries wood by the rule by which it carries sand, spec 5: its push toward the coast counts for less than
// its pull toward the deep. Without that they only go to and fro. See docs/decisions.md, 4.4.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const STEP = DT;
const TICKS = TICKS_PER_SECOND;

export interface Wood {
  /** How many pieces there are. There is room for all that all buildings can break into, and the rest is 0. */
  count: number;
  /** The number in the list of pieces, and the seed of the building it comes from, for the colours. */
  readonly kind: Uint8Array;
  readonly look: Int32Array;
  /** Where it is. `z` counts rows from the deep, and the middle of a column is at half. `y` is its bottom. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  /** How fast it goes along the coast, toward the cliff and down. */
  readonly alongX: Float32Array;
  readonly alongZ: Float32Array;
  readonly down: Float32Array;
  /** How it lies, seen from above. In radians. */
  readonly turn: Float32Array;
  /** What it is worth. */
  readonly gold: Float32Array;
  /** Steps since it broke loose. */
  readonly age: Int32Array;
}

/** The arrays of `Wood`, in the order of a save. */
export const WOOD_ARRAYS = [
  'kind', 'look', 'x', 'y', 'z', 'alongX', 'alongZ', 'down', 'turn', 'gold', 'age',
] as const satisfies readonly (keyof Wood)[];

/** How many pieces a building of that style and size breaks into. */
export function piecesOf({ styles }: BuildingsContent, style: number, size: number): number {
  const { leaves } = styles[style]!;
  let count = 0;
  for (let n = 0; n < leaves.length; n++) count += leaves[n]!.count + size * leaves[n]!.more;
  return count;
}

/** The most pieces that there can be. */
export const mostWood = (content: BuildingsContent): number =>
  content.most * Math.max(...content.styles.map(({ sizes }, style) => piecesOf(content, style, sizes.length - 1)));

export function createWood(content: BuildingsContent): Wood {
  const most = mostWood(content);
  return {
    count: 0,
    kind: new Uint8Array(most),
    look: new Int32Array(most),
    x: new Float32Array(most),
    y: new Float32Array(most),
    z: new Float32Array(most),
    alongX: new Float32Array(most),
    alongZ: new Float32Array(most),
    down: new Float32Array(most),
    turn: new Float32Array(most),
    gold: new Float32Array(most),
    age: new Int32Array(most),
  };
}

export function clearWood(wood: Wood): void {
  wood.count = 0;
  for (let n = 0; n < WOOD_ARRAYS.length; n++) wood[WOOD_ARRAYS[n]!].fill(0);
}

/** Takes piece `k` away. The last one gets its number. */
function remove(wood: Wood, k: number): void {
  const last = --wood.count;
  for (let n = 0; n < WOOD_ARRAYS.length; n++) {
    const array = wood[WOOD_ARRAYS[n]!];
    array[k] = array[last]!;
    array[last] = 0;
  }
}

function kindOf({ pieces }: BuildingsContent, id: string): number {
  for (let kind = 0; kind < pieces.length; kind++) if (pieces[kind]!.id === id) return kind;
  throw new Error(`there is no piece named ${id}`);
}

/** The building number `n` of the state breaks into its pieces, which fly apart. They share its gold. */
export function breakUp({ buildings, wood, world, rng }: GameState, content: BuildingsContent, n: number): void {
  const { leaves, sizes, gold } = content.styles[buildings.style[n]!]!;
  const size = buildings.size[n]!;
  const { wide, deep } = sizes[size]!;
  const { aside, up, high } = content.wood.burst;
  const share = (gold * (1 + size)) / piecesOf(content, buildings.style[n]!, size);
  const { midX, midY, midZ, headX, headZ, slide } = buildings;
  for (let leaf = 0; leaf < leaves.length; leaf++) {
    const { piece, count, more } = leaves[leaf]!;
    for (let c = 0; c < count + size * more && wood.count < wood.kind.length; c++) {
      const k = wood.count++;
      const awayX = nextRandom(rng) - 0.5;
      const awayZ = nextRandom(rng) - 0.5;
      const y = midY[n]! + nextRandom(rng) * high;
      const x = Math.max(0, Math.min(WIDTH - 0.01, midX[n]! + awayX * wide));
      const z = Math.max(0, Math.min(ROWS - 0.01, midZ[n]! + awayZ * deep));
      const i = Math.floor(z) * WIDTH + Math.floor(x);
      // Not into the cliff.
      const free = world.rock[i]! + world.sand[i]! <= y + 1 && world.capTop[i] === 0;
      wood.kind[k] = kindOf(content, piece);
      wood.look[k] = buildings.look[n]!;
      wood.x[k] = free ? x : midX[n]!;
      wood.y[k] = y;
      wood.z[k] = free ? z : midZ[n]!;
      wood.alongX[k] = headX[n]! * slide[n]! + awayX * aside;
      wood.alongZ[k] = headZ[n]! * slide[n]! + awayZ * aside;
      wood.down[k] = -(up.min + nextRandom(rng) * up.span);
      wood.turn[k] = nextRandom(rng) * 2 * Math.PI;
      wood.gold[k] = share;
      wood.age[k] = 0;
    }
  }
}

/** One piece that comes loose there, if there is room for it. Its colours follow from `look`. */
export function leavePiece(
  { wood, rng }: GameState, content: BuildingsContent, piece: string, gold: number, look: number, x: number, y: number, z: number,
): void {
  if (wood.count === wood.kind.length) return;
  const k = wood.count++;
  for (let n = 0; n < WOOD_ARRAYS.length; n++) wood[WOOD_ARRAYS[n]!][k] = 0;
  wood.kind[k] = kindOf(content, piece);
  wood.look[k] = look;
  wood.x[k] = x;
  wood.y[k] = y;
  wood.z[k] = z;
  wood.turn[k] = nextRandom(rng) * 2 * Math.PI;
  wood.gold[k] = gold;
}

/** The height that a piece must be over to get to a column. In a parameter it could cost an allocation. */
const height = new Float64Array(1);

/** Whether a piece in column `i` can go on to column `j`: not into rock, and not in under an overhang. */
function isOpen({ rock, sand, capTop }: World, i: number, j: number): boolean {
  return i === j || (rock[j]! + sand[j]! < height[0]! && (capTop[j] === 0 || capTop[i] !== 0));
}

/** Lets the water carry every piece for one step, pays for those in the deep and lets the soaked ones sink. */
export function stepWood(state: GameState, content: Content): void {
  const { wood, world } = state;
  if (wood.count === 0) return;
  const { rock, sand, bed, water, flowX, flowZ } = world;
  const { x, y, z, alongX, alongZ, down, turn, age } = wood;
  const { gold: worth, wood: numbers } = content.buildings;
  const { draft, scrape, ease, gravity, turns, floats, sinks, sinkSpeed } = numbers;
  const { towardCoast } = content.sand.carry;
  const grip = Math.min(1, numbers.grip * STEP);
  for (let k = 0; k < wood.count; ) {
    if (z[k]! < FIRST) {
      state.gold += wood.gold[k]! * worth;
      remove(wood, k);
      continue;
    }
    if (++age[k]! > (floats + sinks) * TICKS) {
      remove(wood, k);
      continue;
    }
    const column = Math.floor(x[k]!);
    const row = Math.floor(z[k]!);
    const i = row * WIDTH + column;
    const ground = rock[i]! + sand[i]!;
    const wet = water[i]! > draft;
    const surface = bed[i]! + water[i]!;
    // Soaked, it lies lower and lower: in the water, or in the sand.
    const soaked = Math.max(0, age[k]! / TICKS - floats) * sinkSpeed;

    if (wet && y[k]! < surface + 1) {
      const right = x[k]! - column;
      const back = z[k]! - row;
      const waterX = flowX[i]! * (1 - right) + (column < WIDTH - 1 ? flowX[i + 1]! * right : 0);
      const waterZ = flowZ[i]! * (1 - back) + (row < ROWS - 1 ? flowZ[i + WIDTH]! * back : 0);
      alongX[k]! += (waterX - alongX[k]!) * grip;
      alongZ[k]! += (waterZ * (waterZ > 0 ? towardCoast : 1) - alongZ[k]!) * grip;
      if (column < WIDTH - 1 && row < ROWS - 1) {
        const curl = flowZ[i + 1]! - flowZ[i]! - flowX[i + WIDTH]! + flowX[i]!;
        turn[k]! += Math.max(-1, Math.min(1, curl * turns)) * STEP;
      }
    } else if (!wet && y[k]! <= ground + 0.1) {
      alongX[k]! -= alongX[k]! * scrape;
      alongZ[k]! -= alongZ[k]! * scrape;
    }

    height[0] = wet ? Math.max(surface - draft, y[k]!) : y[k]! + 0.5;
    const toX = Math.max(0.3, Math.min(WIDTH - 0.3, x[k]! + alongX[k]! * STEP));
    if (isOpen(world, i, row * WIDTH + Math.floor(toX))) x[k] = toX;
    else alongX[k] = 0;
    const toZ = Math.min(ROWS - 0.3, z[k]! + alongZ[k]! * STEP);
    const beside = Math.floor(x[k]!);
    // In the deep there is nothing left that could be in its way.
    if (toZ < FIRST || isOpen(world, row * WIDTH + beside, Math.floor(toZ) * WIDTH + beside)) z[k] = Math.max(0, toZ);
    else alongZ[k] = 0;

    const rests = Math.max(wet ? surface - soaked : -Infinity, ground - soaked);
    if (y[k]! > rests && soaked === 0) {
      down[k]! += gravity * STEP;
      y[k] = Math.max(rests, y[k]! - down[k]! * STEP);
      if (y[k] === rests) down[k] = 0;
    } else {
      down[k] = 0;
      y[k]! += (rests - y[k]!) * ease;
    }
    k++;
  }
}

/** Takes the pieces along when the land slides one row toward the deep. */
export function slideWood({ wood: { count, z } }: GameState): void {
  for (let k = 0; k < count; k++) z[k] = Math.max(0, z[k]! - 1);
}
