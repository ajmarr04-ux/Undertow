import { emptyBuilding, placeBuilding } from './buildings';
import { CLIFF_TOP, DT, NX, NZ, TICKS_PER_SECOND, WATER_END, Z0 } from './constants';
import type { Content, HamletsContent } from './content';
import { BELL, BOAT, BUILDING, chooseName, createHamletPlan, findPlaces, planHamlet, type HamletPlan } from './hamlet-plan';
import { buildJetty, clearJetties, createJetties, slideJetties, type Jetties } from './jetties';
import { createFinds, leaveKeepsakes, type Finds } from './keepsakes';
import { latticeHash, mixSeed } from './noise';
import type { GameState, World } from './state';

// Hamlets on the cliff top, and the people who live there. A hamlet belongs to the land: it comes with it from
// inland, building by building. When the cliff has come near, its bell rings and everybody moves on inland, each with
// a lantern, some with a boat, and the last one with the bell. They are gone before the first building falls. Nothing
// here holds the cliff up or keeps a building standing: people see to it by leaving in time.
//
// The ground of a hamlet begins some rows before its first building, at a fence. That is where the 8 rows of spec 6.7
// are measured from. A cove can already be as near as that when a hamlet has only begun to come with the land. Then the
// bell waits for the last home, or there would be nobody yet who could leave. It can wait, because the sea does not get
// farther than row `WATER_END`, and the homes stand so close together that the first building is behind that row for as
// long as the last home is on its way. See docs/decisions.md, 4.5.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const CLIFF = CLIFF_TOP;
const STEP = DT;
const TICKS = TICKS_PER_SECOND;
const SEA_END = WATER_END;

/** It was never there: the coast had gone past it before there were hamlets in the game. */
export const NEVER = 0;
/** It is still to come, or is there and people live in it. */
export const LIVED_IN = 1;
/** The bell rings and people are leaving. */
export const LEAVING = 2;
/** Everybody has gone, and it stands empty. */
export const EMPTY = 3;
/** Nothing of it is left on the cliff. */
export const FALLEN = 4;

/** What somebody carries besides a lantern. */
export const LANTERN = 0;
export const WITH_BOAT = 1;
export const WITH_BELL = 2;

/** People who leave, each with a lantern. They are at home until `wait` is over, and then on their way. */
export interface Lanterns {
  count: number;
  readonly hamlet: Uint8Array;
  /** What they carry. */
  readonly kind: Uint8Array;
  /** The same as long as somebody is there. For how fast they walk, and for the picture. */
  readonly look: Uint8Array;
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Seconds until they leave. 0 for those who are on their way. */
  readonly wait: Float32Array;
}

/** The arrays of `Lanterns`, in the order of a save. */
export const LANTERN_ARRAYS = ['hamlet', 'kind', 'look', 'x', 'z', 'wait'] as const satisfies readonly (keyof Lanterns)[];

/** In all arrays but `name` there is a number for each hamlet, from the first that comes to the last. */
export interface Hamlets {
  /** What the first one is called: numbers in the two lists of parts. */
  readonly name: Int32Array;
  /** The column in its middle, and the row of the land, which does not slide, where its ground begins. */
  readonly x: Int32Array;
  readonly row: Int32Array;
  /** One of the numbers above. */
  readonly stage: Uint8Array;
  /** Steps since the bell began to ring. */
  readonly rung: Int32Array;
  readonly lanterns: Lanterns;
  readonly jetties: Jetties;
}

export const createHamlets = ({ most, lanterns }: HamletsContent): Hamlets => ({
  name: new Int32Array(2),
  x: new Int32Array(most),
  row: new Int32Array(most),
  stage: new Uint8Array(most),
  rung: new Int32Array(most),
  lanterns: {
    count: 0,
    hamlet: new Uint8Array(lanterns.most),
    kind: new Uint8Array(lanterns.most),
    look: new Uint8Array(lanterns.most),
    x: new Float32Array(lanterns.most),
    z: new Float32Array(lanterns.most),
    wait: new Float32Array(lanterns.most),
  },
  jetties: createJetties(most),
});

export function clearHamlets(hamlets: Hamlets): void {
  const { name, x, row, stage, rung, lanterns } = hamlets;
  for (const array of [name, x, row, stage, rung]) array.fill(0);
  lanterns.count = 0;
  for (const key of LANTERN_ARRAYS) lanterns[key].fill(0);
  clearJetties(hamlets.jetties);
}

// Names.

/** What hamlet `k` is called. Each that the coast has had before it moves the name on by one. */
export function nameOf({ name, stage }: Hamlets, { names }: HamletsContent, k: number): string {
  let before = 0;
  for (let n = 0; n < k; n++) if (stage[n] !== NEVER) before++;
  const next = names.next[Math.min(before, names.next.length - 1)]!;
  return next.replace('{}', names.first[name[0]!]! + names.last[name[1]!]!);
}

// Coming with the land.

/** What was asked for last of each hamlet, so that it is not worked out again in each step. It follows from the state. */
const plans: HamletPlan[] = [];

/** The layout of hamlet `k`. */
export function layoutOf({ seed, hamlets }: GameState, content: Content, k: number): Readonly<HamletPlan> {
  while (plans.length <= k) plans.push(createHamletPlan());
  const plan = plans[k]!;
  planHamlet(plan, content, mixSeed(seed), k, hamlets.x[k]!, hamlets.row[k]!);
  return plan;
}

/** Whether any of the ground of hamlet `k` has come with the land. */
export const hasCome = ({ offset, hamlets }: GameState, k: number): boolean => hamlets.row[k]! - offset < ROWS;

const spot = { style: 0, size: 0, x: 0, z: 0, look: 0, home: false };

/** Puts up the buildings of hamlet `k` whose last row is one of the last `rows` of the land. */
export function putUp(state: GameState, content: Content, k: number, rows: number): void {
  const { hamlets, offset } = state;
  const { styles } = content.buildings;
  const { people } = content.hamlets;
  const { count, kind, style, size, x, z, deep, look } = layoutOf(state, content, k);
  for (let n = 0; n < count; n++) {
    if (kind[n] !== BUILDING) continue;
    const first = hamlets.row[k]! + z[n]! - offset;
    const end = first + deep[n]!;
    if (end > ROWS || end <= ROWS - rows) continue;
    spot.style = style[n]!;
    spot.size = size[n]!;
    spot.x = x[n]!;
    spot.z = first;
    spot.look = look[n]!;
    // Once the bell has rung nobody moves in any more. All homes have come by then.
    spot.home = hamlets.stage[k] === LIVED_IN && (people[styles[spot.style]!.id] ?? 0) > 0;
    placeBuilding(state, content.buildings, spot);
  }
}

/** Decides where the hamlets of the coast are, and what they are called. */
export function foundHamlets({ seed, hamlets }: GameState, content: Content): void {
  clearHamlets(hamlets);
  if (content.hamlets.rows.length === 0) return;
  chooseName(content.hamlets, seed, hamlets.name);
  findPlaces(content, seed, hamlets.x, hamlets.row);
  hamlets.stage.fill(LIVED_IN, 0, content.hamlets.rows.length);
}

/**
 * Founds the hamlets of a coast that has just been built, and puts up those that are already there. The sea has been
 * past all that would stand near the cliff.
 */
export function settleCoast(state: GameState, content: Content): void {
  const { hamlets, offset } = state;
  const { rings, clear } = content.hamlets;
  foundHamlets(state, content);
  for (let k = 0; k < content.hamlets.rows.length; k++) {
    if (!hasCome(state, k)) continue;
    if (hamlets.row[k]! - offset < Z0 + content.land.cliffLine.amount / 2 + rings + clear) hamlets.stage[k] = FALLEN;
    else putUp(state, content, k, ROWS);
  }
}

/** Takes people and jetties along when the land has slid one row toward the deep, and puts up what has come with it. */
export function slideHamlets(state: GameState, content: Content): void {
  const { hamlets, offset } = state;
  const { lanterns } = hamlets;
  for (let n = 0; n < lanterns.count; n++) lanterns.z[n]!--;
  slideJetties(state, content);
  for (let k = 0; k < content.hamlets.rows.length; k++) {
    if (hamlets.stage[k] === NEVER || hamlets.stage[k] === FALLEN || !hasCome(state, k)) continue;
    if (hamlets.row[k]! - offset + layoutOf(state, content, k).back + 1 >= ROWS) putUp(state, content, k, 1);
  }
}

// Leaving.

/** Whether the ground in column `i` will stay for now: cliff that the sea has neither undercut nor worn. */
export const isWhole = ({ rock, capTop, health }: World, sound: number, i: number): boolean =>
  rock[i]! > CLIFF && capTop[i] === 0 && health[i]! >= sound;

/**
 * How many rows or columns there are from the ground of hamlet `k` to the cliff, on any side. 0 when it is there.
 * Only as far as the bell needs to know: a cliff that is farther away counts as one row more than that.
 */
export function cliffTo(state: GameState, content: Content, k: number): number {
  const { world, hamlets, offset } = state;
  const { rings, aside, sound } = content.hamlets;
  const { left, right, back } = layoutOf(state, content, k);
  const front = hamlets.row[k]! - offset;
  const last = Math.min(ROWS - 1, front + back);
  const from = left - aside;
  const to = right + aside;
  let nearest = rings + 1;
  for (let x = Math.max(0, from - rings); x <= Math.min(WIDTH - 1, to + rings); x++) {
    const beside = Math.max(0, from - x, x - to);
    let z = last;
    while (z > front - nearest && z >= 0 && isWhole(world, sound, z * WIDTH + x)) z--;
    if (z <= front - nearest || z < 0) continue;
    nearest = Math.min(nearest, Math.max(beside, front - z));
  }
  return Math.max(0, nearest);
}

/** Whether it is time for the bell of hamlet `k`: the cliff is near, and everybody who lives there has come. */
export const isTime = (state: GameState, content: Content, k: number): boolean =>
  state.hamlets.row[k]! - state.offset + layoutOf(state, content, k).homes <= ROWS &&
  cliffTo(state, content, k) <= content.hamlets.rings;

/**
 * How much the people of hamlet `k` have to hurry, from 0 to 1: by how near the cliff is to its ground, but never more
 * than by how near its first building is to the row where the sea ends. Until it is there nothing can fall.
 */
function hurryOf(state: GameState, content: Content, k: number): number {
  const { from, to, beyond } = content.hamlets.lanterns.haste;
  const row = state.hamlets.row[k]! - state.offset + layoutOf(state, content, k).first;
  const byCliff = (from - cliffTo(state, content, k)) / (from - to);
  const bySea = 1 - (row - SEA_END) / beyond;
  return Math.max(0, Math.min(1, byCliff, bySea));
}

/** Whether column `x`, row `z` is part of the layout of hamlet `k`. */
const isIn = (state: GameState, { left, right, back }: Readonly<HamletPlan>, k: number, x: number, z: number): boolean =>
  x >= left && x <= right && z >= state.hamlets.row[k]! - state.offset && z <= state.hamlets.row[k]! - state.offset + back;

/**
 * Whether column `x`, row `z` is ground of a hamlet that people live in, or fewer than `clear` rows or columns farther
 * out than where the cliff makes them leave. While they leave, which takes a few seconds, every column is, as what is
 * worn anywhere makes the land slide and brings their homes nearer to the sea. In a trial of abrasives no stone does
 * anything there: how soon the bell rings was measured with what water can wear, and stones wear faster. See `strike`
 * in cliff.ts.
 */
export function isLivedOn(state: GameState, content: Content, clear: number, x: number, z: number): boolean {
  const { hamlets, offset } = state;
  const { rows, rings, aside } = content.hamlets;
  for (let k = 0; k < rows.length; k++) {
    if (hamlets.stage[k] === LEAVING) return true;
    if (hamlets.stage[k] !== LIVED_IN) continue;
    if (z < hamlets.row[k]! - offset - rings - clear) continue;
    const { left, right, back } = layoutOf(state, content, k);
    const beside = aside + rings + clear;
    if (x >= left - beside && x <= right + beside && z <= hamlets.row[k]! - offset + back + clear) return true;
  }
  return false;
}

/** Whether building number `n` of the state is one of hamlet `k`. */
export const isOf = (state: GameState, content: Content, k: number, n: number): boolean =>
  isIn(state, layoutOf(state, content, k), k, state.buildings.x[n]!, state.buildings.z[n]!);

/** How many buildings of hamlet `k` there are, falling ones too. */
export function buildingsOf(state: GameState, content: Content, k: number): number {
  let count = 0;
  for (let n = 0; n < state.buildings.count; n++) if (isOf(state, content, k, n)) count++;
  return count;
}

function addLantern({ lanterns }: Hamlets, k: number, kind: number, x: number, z: number, wait: number): void {
  if (lanterns.count === lanterns.hamlet.length) return;
  const n = lanterns.count++;
  const look = n * 16 + k;
  lanterns.hamlet[n] = k;
  lanterns.kind[n] = kind;
  lanterns.look[n] = look;
  lanterns.x[n] = x;
  lanterns.z[n] = z;
  lanterns.wait[n] = wait;
}

/** The bell of hamlet `k` begins to ring, and everybody gets ready. */
function ring(state: GameState, content: Content, k: number): void {
  const { hamlets, buildings, seed, offset } = state;
  const { people, lanterns: numbers } = content.hamlets;
  const { first, perRow, next, chance, bell } = numbers.wait;
  const { styles } = content.buildings;
  hamlets.stage[k] = LEAVING;
  hamlets.rung[k] = 0;
  const layout = layoutOf(state, content, k);
  const front = hamlets.row[k]! - offset;
  const mixed = mixSeed(seed);
  let longest = 0;
  const waitAt = (z: number, n: number): number => {
    const wait = first + perRow * Math.max(0, z - front) + next * n + chance * latticeHash(mixed, hamlets.lanterns.count, k);
    longest = Math.max(longest, wait);
    return wait;
  };
  for (let n = 0; n < buildings.count; n++) {
    const x = buildings.x[n]!;
    const z = buildings.z[n]!;
    if (buildings.home[n] === 0 || !isIn(state, layout, k, x, z)) continue;
    const { id, sizes } = styles[buildings.style[n]!]!;
    const { wide } = sizes[buildings.size[n]!]!;
    // They come out beside the house, one on each side.
    for (let one = 0; one < (people[id] ?? 0); one++) {
      addLantern(hamlets, k, LANTERN, (one + buildings.look[n]!) % 2 === 0 ? x - 0.5 : x + wide + 0.5, z + 1.5, waitAt(z, one));
    }
  }
  for (let n = 0; n < layout.count; n++) {
    const z = front + layout.z[n]!;
    if (layout.kind[n] !== BOAT) continue;
    addLantern(hamlets, k, WITH_BOAT, layout.x[n]! + layout.wide[n]! / 2, z + 1, waitAt(z, 0));
  }
  // Whoever takes the bell along goes last.
  for (let n = 0; n < layout.count; n++) {
    if (layout.kind[n] !== BELL) continue;
    addLantern(hamlets, k, WITH_BELL, layout.x[n]! + layout.wide[n]! / 2, front + layout.z[n]! + 1.5, longest + bell);
  }
}

/** Whether lantern `n` is, or was as it left, at one of the sides of building `k`. */
function isBeside({ buildings, hamlets: { lanterns } }: GameState, { styles }: Content['buildings'], n: number, k: number): boolean {
  const { wide } = styles[buildings.style[k]!]!.sizes[buildings.size[k]!]!;
  const aside = lanterns.x[n]! - buildings.x[k]!;
  return Math.floor(lanterns.z[n]!) - 1 === buildings.z[k] && (aside === -0.5 || aside === wide + 0.5);
}

/** Puts out the light of the home that lantern `n` leaves, if nobody else is in it. */
function leaveHome(state: GameState, { buildings: content }: Content, n: number): void {
  const { buildings, hamlets: { lanterns } } = state;
  for (let k = 0; k < buildings.count; k++) {
    if (buildings.home[k] === 0 || !isBeside(state, content, n, k)) continue;
    let left = 0;
    for (let other = 0; other < lanterns.count; other++) {
      if (lanterns.kind[other] === LANTERN && lanterns.wait[other]! > 0 && isBeside(state, content, other, k)) left++;
    }
    if (left === 0) emptyBuilding(state, k);
    return;
  }
}

/** So far ahead they look for what is in their way. */
const AHEAD = 0.4;
/**
 * Decimal numbers that go from one function to another here, in an array so that none has to be put on the heap: the
 * columns beside what is in the way, how far this step takes a lantern, and how fast time and people go in a hamlet
 * that the cliff is near to.
 */
const way = new Float64Array(5);
const [LEFT, RIGHT, STRIDE, HURRY, HASTE] = [0, 1, 2, 3, 4] as const;

/** Whether a building of hamlet `k` stands on column `x`, row `z`, or will when the land there has come. */
function isInWay(state: GameState, content: Content, k: number, x: number, z: number): boolean {
  const { count, kind, x: left, z: front, wide, deep } = layoutOf(state, content, k);
  const row = z + state.offset - state.hamlets.row[k]!;
  for (let n = 0; n < count; n++) {
    if (kind[n] !== BUILDING || x < left[n]! || x >= left[n]! + wide[n]!) continue;
    if (row < front[n]! || row >= front[n]! + deep[n]!) continue;
    way[LEFT] = left[n]! - 0.5;
    way[RIGHT] = left[n]! + wide[n]! + 0.5;
    return true;
  }
  return false;
}

/** Takes lantern `n` on by `way[STRIDE]`: inland, and around the buildings. */
function walk(state: GameState, content: Content, n: number): void {
  const { x, z, hamlet } = state.hamlets.lanterns;
  // As whole numbers, and not as decimal ones that happen to be whole.
  const column = x[n]! | 0;
  const row = (z[n]! + AHEAD + way[STRIDE]!) | 0;
  if (!isInWay(state, content, hamlet[n]!, column, row)) {
    z[n]! += way[STRIDE]!;
  } else if (x[n]! - way[LEFT]! <= way[RIGHT]! - x[n]!) {
    x[n]! -= way[STRIDE]!;
    if (x[n]! < way[LEFT]!) x[n] = way[LEFT]!;
  } else {
    x[n]! += way[STRIDE]!;
    if (x[n]! > way[RIGHT]!) x[n] = way[RIGHT]!;
  }
}

/** Lantern `n` has left the picture, on its way to the next hamlet. The last one gets its number. */
function removeLantern(lanterns: Lanterns, n: number): void {
  const last = --lanterns.count;
  for (let a = 0; a < LANTERN_ARRAYS.length; a++) {
    const array = lanterns[LANTERN_ARRAYS[a]!];
    array[n] = array[last]!;
    array[last] = 0;
  }
}

/** Lets time go by for lantern `n`, at home or on the way. Returns whether it is still in the picture. */
function stepLantern(state: GameState, content: Content, n: number): boolean {
  const { wait, kind, look, z } = state.hamlets.lanterns;
  if (wait[n]! > 0) {
    wait[n]! -= STEP * way[HURRY]!;
    if (wait[n]! > 0) return true;
    wait[n] = 0;
    if (kind[n] === LANTERN) leaveHome(state, content, n);
  } else {
    const { pace, uneven } = content.hamlets.lanterns;
    way[STRIDE] = pace * (1 + uneven * (((look[n]! * 7) % 11) / 5 - 1)) * way[HASTE]! * STEP;
    walk(state, content, n);
  }
  // Whoever lives at the very end of the land is there at once.
  return z[n]! < ROWS - 0.5;
}

/** Whether a stroke of the bell is due in this step in hamlet `k`. It hangs until the last one takes it along. */
export function strikes({ hamlets }: GameState, content: HamletsContent, k: number): boolean {
  if (hamlets.stage[k] !== LEAVING || hamlets.rung[k]! % Math.round(content.bell.seconds * TICKS) !== 0) return false;
  return hangs(hamlets, k);
}

/** Whether the bell of hamlet `k` hangs at its place, with the sign. */
export function hangs({ stage, lanterns }: Hamlets, k: number): boolean {
  if (stage[k] !== LEAVING) return stage[k] === LIVED_IN;
  for (let n = 0; n < lanterns.count; n++) {
    if (lanterns.hamlet[n] === k && lanterns.kind[n] === WITH_BELL) return lanterns.wait[n]! > 0;
  }
  return false;
}

/** What happened to hamlets in a step. -1 where nothing did, and otherwise the number of the hamlet. */
export interface HamletNews {
  /** The bell has struck. */
  struck: number;
  /** The last of the people have gone. */
  left: number;
  /** The last building has fallen. */
  fallen: number;
  /** What has been found of what was left behind. */
  readonly finds: Finds;
}

export const createHamletNews = (content: Content): HamletNews => (
  { struck: -1, left: -1, fallen: -1, finds: createFinds(content) }
);

/** How many hamlets of the coast still stand, or are still to come. */
function standing({ hamlets }: GameState, { rows }: HamletsContent): number {
  let count = 0;
  for (let k = 0; k < rows.length; k++) if (hamlets.stage[k] !== NEVER && hamlets.stage[k] !== FALLEN) count++;
  return count;
}

/**
 * Gives what the hamlets that are down on this coast have left, for a game that was saved before they left anything.
 */
export function leftBefore(state: GameState, content: Content): void {
  const { stage } = state.hamlets;
  let waiting = standing(state, content.hamlets);
  for (let k = 0; k < content.hamlets.rows.length; k++) waiting += Number(stage[k] === FALLEN);
  for (let k = 0; k < content.hamlets.rows.length; k++) {
    if (stage[k] === FALLEN) leaveKeepsakes(state, content, k, --waiting);
  }
}

/**
 * Rings the bell of every hamlet that the cliff has come near to, and moves those who leave. Call it when the cliff
 * has done what it does in a step, and before the buildings.
 */
export function stepHamlets(state: GameState, content: Content, news: HamletNews): void {
  const { hamlets } = state;
  const { lanterns, stage, rung } = hamlets;
  const { lanterns: { haste }, rows } = content.hamlets;
  news.struck = news.left = news.fallen = -1;
  news.finds.count = 0;
  for (let k = 0; k < rows.length; k++) {
    if (stage[k] === NEVER || stage[k] === FALLEN || !hasCome(state, k)) continue;
    if (stage[k] === LIVED_IN) {
      if (!isTime(state, content, k)) {
        buildJetty(state, content, k);
        continue;
      }
      ring(state, content, k);
    }
    if (stage[k] === LEAVING) {
      if (strikes(state, content.hamlets, k)) news.struck = k;
      rung[k]!++;
      const hurry = hurryOf(state, content, k);
      way[HURRY] = 1 + (haste.wait - 1) * hurry;
      way[HASTE] = 1 + (haste.walk - 1) * hurry;
      let left = 0;
      for (let n = 0; n < lanterns.count; ) {
        if (lanterns.hamlet[n] !== k) {
          n++;
        } else if (stepLantern(state, content, n)) {
          left++;
          n++;
        } else {
          removeLantern(lanterns, n);
        }
      }
      if (left > 0) continue;
      stage[k] = EMPTY;
      news.left = k;
    }
    if (stage[k] === EMPTY && hamlets.row[k]! - state.offset + layoutOf(state, content, k).back < ROWS && buildingsOf(state, content, k) === 0) {
      stage[k] = FALLEN;
      news.fallen = k;
      leaveKeepsakes(state, content, k, standing(state, content.hamlets), news.finds);
    }
  }
}
