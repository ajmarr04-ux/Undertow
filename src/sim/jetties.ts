import { CLIFF_TOP, DEEP, DT, NX, NZ, SEA, TICKS_PER_SECOND } from './constants';
import type { Content, HamletsContent } from './content';
import { wake } from './placed';
import type { GameState, World } from './state';
import { leavePiece } from './wood';

// Jetties. Each post is a column of the rock for as long as it stands, so the water has to go around it, sand settles
// against it, and crabs and boulders do not get past it. The columns of the world are as wide as a post, too coarse for
// the solver to find by itself what piles do to a swell: measured, bare posts leave the crest behind them as it was. In
// the sea, water that streams through piles loses speed to them, by the square of it. So that loss is taken from the
// speed of the water under the deck, in the numbers that the solver goes on with. That the crest behind is lower, by a
// few hundredths, is what the solver makes of it. See docs/decisions.md, 4.5.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const STEP = DT;
const LEVEL = SEA;
const CLIFF = CLIFF_TOP;

/** A number for the jetty of each hamlet. */
export interface Jetties {
  /** How many of its posts have had their turn as it was built. 0 while there is none, and it is built once only. */
  readonly built: Uint8Array;
  /** Bit `n` says that post `n` of the list stands. */
  readonly posts: Int32Array;
  /** The column in its middle, and the row of its head. It slides with the land. */
  readonly x: Int32Array;
  readonly z: Int32Array;
}

/** The arrays of `Jetties`, in the order of a save. */
export const JETTY_ARRAYS = ['built', 'posts', 'x', 'z'] as const satisfies readonly (keyof Jetties)[];

export const createJetties = (most: number): Jetties => ({
  built: new Uint8Array(most),
  posts: new Int32Array(most),
  x: new Int32Array(most),
  z: new Int32Array(most),
});

export function clearJetties(jetties: Jetties): void {
  for (const key of JETTY_ARRAYS) jetties[key].fill(0);
}

export const stands = ({ posts }: Jetties, k: number, n: number): boolean => ((posts[k]! >> n) & 1) === 1;

/** The column where post `n` of a jetty with its head there stands, or -1 off the coast. */
function columnOf({ jetty }: HamletsContent, headX: number, headZ: number, n: number): number {
  const { at } = jetty.posts[n]!;
  const x = headX + at[0]!;
  const z = headZ + at[1]!;
  return x < 0 || x >= WIDTH || z < FIRST || z >= ROWS ? -1 : z * WIDTH + x;
}

/** Whether a post can stand in column `i`: on low ground, with nothing over it or in its way. */
const isFree = ({ rock, capTop, boulder, coral, ruin, post }: World, deepest: number, i: number): boolean =>
  rock[i]! <= deepest && capTop[i] === 0 && boulder[i] === 0 && coral[i] === 0 && ruin[i] === 0 && post[i] === 0;

function layPost({ rock, post }: World, above: number, i: number): void {
  const top = Math.min(CLIFF, LEVEL + above);
  post[i] = Math.max(0, top - rock[i]!);
  rock[i]! += post[i]!;
}

function liftPost({ rock, floor, post }: World, i: number): void {
  const ground = rock[i]! - post[i]!;
  // The difference of two 32-bit numbers can miss the sea bed by a hair.
  rock[i] = ground < floor[i]! + 0.001 ? floor[i]! : ground;
  post[i] = 0;
}

/** Post `n` of jetty `k` is gone. */
const forgetPost = ({ posts }: Jetties, k: number, n: number): void => {
  posts[k]! &= ~(1 << n);
};

/** What post `n`, which stood in column `i`, leaves in the water. */
function leavePlank(state: GameState, content: Content, n: number, i: number): void {
  const { gold, piece, above } = content.hamlets.jetty;
  const x = i % WIDTH;
  leavePiece(state, content.buildings, piece, gold, n * 7919, x + 0.5, LEVEL + above, Math.floor(i / WIDTH) + 0.5);
}

/**
 * After a save has been read: a post that is not in the coast does not stand, and one in the coast that no jetty has is
 * taken off it.
 */
export function keepPosts({ hamlets: { jetties }, world }: GameState, content: HamletsContent): void {
  const known = new Uint8Array(WIDTH * ROWS);
  for (let k = 0; k < jetties.posts.length; k++) {
    for (let n = 0; n < content.jetty.posts.length; n++) {
      if (!stands(jetties, k, n)) continue;
      const i = columnOf(content, jetties.x[k]!, jetties.z[k]!, n);
      if (i >= 0 && world.post[i]! > 0 && known[i] === 0) known[i] = 1;
      else forgetPost(jetties, k, n);
    }
  }
  for (let i = 0; i < known.length; i++) if (world.post[i] !== 0 && known[i] === 0) liftPost(world, i);
}

// Building.

/** The row of the head of a jetty at column `x`, so that it ends at the shore. */
function headFor({ rock, capTop }: World, { long, deepest }: HamletsContent['jetty'], x: number): number {
  let z = FIRST;
  while (z < ROWS && rock[z * WIDTH + x]! <= deepest && capTop[z * WIDTH + x] === 0) z++;
  return z - long;
}

/** Looks for a place for the jetty of hamlet `k`, where the most of its posts can stand. */
function findPlace({ world, hamlets }: GameState, content: Content, k: number): boolean {
  const { jetty } = content.hamlets;
  const { posts, columns, least, deepest } = jetty;
  const { jetties, x: middles } = hamlets;
  let most = 0;
  for (let n = 0; n <= 2 * columns; n++) {
    // From the middle outward, to the left and to the right by turns.
    const x = middles[k]! + (n % 2 === 0 ? -n / 2 : (n + 1) / 2);
    if (x < 0 || x >= WIDTH) continue;
    const z = headFor(world, jetty, x);
    if (z < content.cliff.slide.clearRows + 1) continue;
    let count = 0;
    for (let p = 0; p < posts.length; p++) {
      const i = columnOf(content.hamlets, x, z, p);
      if (i >= 0 && isFree(world, deepest, i)) count++;
    }
    if (count <= most) continue;
    most = count;
    jetties.x[k] = x;
    jetties.z[k] = z;
  }
  return most >= least * posts.length;
}

/** Goes on building the jetty of hamlet `k`, whose people live there: a post at a time, from the shore out. */
export function buildJetty(state: GameState, content: Content, k: number): void {
  const { hamlets, world, tick, offset } = state;
  const { jetties } = hamlets;
  const { after, above, everySeconds, trySeconds, deepest, posts } = content.hamlets.jetty;
  const n = jetties.built[k]!;
  if (n === posts.length || hamlets.row[k]! - offset + after > ROWS) return;
  if (tick % Math.round((n === 0 ? trySeconds : everySeconds) * TICKS_PER_SECOND) !== 0) return;
  if (n === 0 && !findPlace(state, content, k)) return;
  jetties.built[k]!++;
  const i = columnOf(content.hamlets, jetties.x[k]!, jetties.z[k]!, n);
  if (i < 0 || Math.floor(i / WIDTH) < content.cliff.slide.clearRows || !isFree(world, deepest, i)) return;
  layPost(world, above, i);
  jetties.posts[k]! |= 1 << n;
  wake(state, i % WIDTH, Math.floor(i / WIDTH));
}

// The water.

/** Takes from the water under the decks what it loses to the posts. Call it before the water moves. */
export function slowWater({ hamlets: { jetties }, world }: GameState, content: HamletsContent): void {
  const { flowX, flowZ } = world;
  const { posts, drag } = content.jetty;
  for (let k = 0; k < jetties.posts.length; k++) {
    if (jetties.posts[k] === 0) continue;
    for (let n = 0; n < posts.length; n++) {
      if (!stands(jetties, k, n)) continue;
      const { deck } = posts[n]!;
      const left = Math.max(0, jetties.x[k]! + deck[0]!);
      const right = Math.min(WIDTH, jetties.x[k]! + deck[0]! + deck[2]!);
      const front = Math.max(FIRST, jetties.z[k]! + deck[1]!);
      const back = Math.min(ROWS, jetties.z[k]! + deck[1]! + deck[3]!);
      for (let z = front; z < back; z++) {
        for (let i = z * WIDTH + left; i < z * WIDTH + right; i++) {
          const x = flowX[i]!;
          const y = flowZ[i]!;
          if (x === 0 && y === 0) continue;
          const kept = 1 / (1 + drag * Math.sqrt(x * x + y * y) * STEP);
          flowX[i] = x * kept;
          flowZ[i] = y * kept;
        }
      }
    }
  }
}

/** Whether water next to column `i` is faster than `speed`. */
function isStruck({ flowX, flowZ }: World, speed: number, i: number): boolean {
  const most = speed * speed;
  const x = i % WIDTH;
  for (let side = 0; side < 4; side++) {
    if ((side === 0 && x === 0) || (side === 1 && x === WIDTH - 1)) continue;
    const j = side === 0 ? i - 1 : side === 1 ? i + 1 : side === 2 ? i - WIDTH : i + WIDTH;
    if (flowX[j]! * flowX[j]! + flowZ[j]! * flowZ[j]! > most) return true;
  }
  return false;
}

/** Breaks the posts that the water strikes too hard. Nobody mends them. */
export function breakPosts(state: GameState, content: Content): void {
  const { hamlets: { jetties }, world } = state;
  const { posts, breaks } = content.hamlets.jetty;
  for (let k = 0; k < jetties.posts.length; k++) {
    if (jetties.posts[k] === 0) continue;
    for (let n = 0; n < posts.length; n++) {
      if (!stands(jetties, k, n)) continue;
      const i = columnOf(content.hamlets, jetties.x[k]!, jetties.z[k]!, n);
      if (!isStruck(world, breaks, i)) continue;
      liftPost(world, i);
      forgetPost(jetties, k, n);
      leavePlank(state, content, n, i);
      wake(state, i % WIDTH, Math.floor(i / WIDTH));
    }
  }
}

// The slide of the land.

/** Takes the posts off the ground, so that the land can slide. `slideJetties` puts them back. */
export function liftJetties({ hamlets: { jetties }, world }: GameState, content: HamletsContent): void {
  for (let k = 0; k < jetties.posts.length; k++) {
    if (jetties.posts[k] === 0) continue;
    for (let n = 0; n < content.jetty.posts.length; n++) {
      if (stands(jetties, k, n)) liftPost(world, columnOf(content, jetties.x[k]!, jetties.z[k]!, n));
    }
  }
}

/** Puts the posts back one row nearer the deep. Those that come too near to it fall apart, as the cliff does there. */
export function slideJetties(state: GameState, content: Content): void {
  const { hamlets: { jetties }, world } = state;
  const { posts, above } = content.hamlets.jetty;
  for (let k = 0; k < jetties.posts.length; k++) {
    if (jetties.built[k] === 0) continue;
    jetties.z[k]!--;
    if (jetties.posts[k] === 0) continue;
    for (let n = 0; n < posts.length; n++) {
      if (!stands(jetties, k, n)) continue;
      const i = columnOf(content.hamlets, jetties.x[k]!, jetties.z[k]!, n);
      if (i >= 0 && Math.floor(i / WIDTH) >= content.cliff.slide.clearRows) {
        layPost(world, above, i);
        continue;
      }
      forgetPost(jetties, k, n);
      if (i >= 0) leavePlank(state, content, n, i);
    }
  }
}
