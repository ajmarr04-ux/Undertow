import { NX, NZ } from '../sim/constants';
import type { AbrasivesContent, Content } from '../sim/content';
import { measureSill } from '../sim/sill';
import type { GameState } from '../sim/state';
import { statOf } from '../sim/upgrades';
import { clearAbrasives, createAbrasives, NEWS_ARRAYS, STONE_ARRAYS, type Abrasives } from '../sim/stones';
import { pack, unpack, type Packed } from './words';

// Stones, the iron ball and the sill in a save, to the last bit, laid out as the coast is. They are checked apart from it,
// so that damage to them does not cost it. Trails are a part of the coast, as the floor there is that much lower: see
// coast.ts. That the ball is the player's is one of the levels, so without this part, or without its coast, it is in the
// hand. Stones are gone then, and their sand with them. How rich the rock is follows from the seed.

/** The words of that part, read and checked. */
export type SavedAbrasives = Uint32Array;

/** The numbers, as they are listed in `takeNumbers`. */
const NUMBERS = 21;

const takeNumbers = ({ stones, ball, news, wait, crowd, struck, smashed, planed, made, taken, sill }: Abrasives): number[] => [
  stones.count, wait, crowd, struck, smashed, planed, made, taken, sill, news.blows, news.ended,
  ball.out, ball.still, ball.hits, ball.x, ball.y, ball.z, ball.alongX, ball.alongZ, ball.turnX, ball.turnZ,
];

type Numbers = Float32Array | Int32Array | Uint8Array;

/** Every array of it, in the order of the save. A change needs a new version and a migration. */
const arraysOf = ({ rng, stones, ball, raised, news }: Abrasives): Numbers[] => [
  rng, ...STONE_ARRAYS.map((name) => stones[name]), ball.wasX, ball.wasZ, ball.wasDeep, raised,
  ...NEWS_ARRAYS.map((name) => news[name]),
];

/** An array of the same kind over the words from `at` on. One byte takes a whole word. */
const over = (like: Numbers, words: Uint32Array, at: number): Float32Array | Int32Array =>
  like instanceof Float32Array
    ? new Float32Array(words.buffer, at * 4, like.length) : new Int32Array(words.buffer, at * 4, like.length);

function writeWords(abrasives: Abrasives): Uint32Array {
  const arrays = arraysOf(abrasives);
  const words = new Uint32Array(lengthOf(abrasives));
  new Float64Array(words.buffer, 0, NUMBERS).set(takeNumbers(abrasives));
  let at = NUMBERS * 2;
  for (const array of arrays) {
    over(array, words, at).set(array);
    at += array.length;
  }
  return words;
}

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: number, least: number, most: number): boolean => Number.isInteger(v) && within(v, least, most);
/** Nothing is so high, so fast or so wide. */
const FAR = 1e5;

/** How many words there are for arrays as long as those of `abrasives`. */
const lengthOf = (abrasives: Abrasives): number =>
  NUMBERS * 2 + arraysOf(abrasives).reduce((sum, { length }) => sum + length, 0);

/** Whether every number makes sense. `like` is any with arrays of the same length. */
function isSound(words: Uint32Array, like: Abrasives, { most, kinds, ball: { wide }, sill }: AbrasivesContent): boolean {
  const arrays = arraysOf(like);
  const numbers = new Float64Array(words.buffer, 0, NUMBERS);
  if (!numbers.every(Number.isFinite)) return false;
  const [count, wait, crowd, struck, smashed, planed, made, taken, high, blows, ended] = numbers as unknown as number[];
  const [out, still, hits, x, y, z, ...rest] = numbers.subarray(11);
  const { why, blowX } = like.news;
  if (!whole(count!, 0, most) || !whole(blows!, 0, blowX.length) || !whole(ended!, 0, why.length)) return false;
  if (!whole(wait!, 0, 1e7) || !whole(crowd!, 0, NX * NZ) || !whole(made!, count!, Number.MAX_SAFE_INTEGER)) return false;
  if (![struck!, smashed!, planed!, taken!, hits!].every((v) => v >= 0) || !within(high!, 0, sill.most)) return false;
  if (!whole(out!, 0, 1) || !whole(still!, 0, 1) || !rest.every((v) => within(v, -FAR, FAR))) return false;
  if (out === 1 && !(within(x!, wide / 2, NX - wide / 2) && within(z!, 0, NZ - 1) && within(y!, -FAR, FAR))) return false;

  let at = NUMBERS * 2;
  const read = arrays.map((array) => {
    const list = over(array, words, at);
    at += array.length;
    // What was a byte must be one again.
    return list.every((v) => (array instanceof Uint8Array ? whole(v, 0, 255) : Number.isFinite(v))) ? list : null;
  });
  if (read.includes(null)) return false;
  const stones = Object.fromEntries(STONE_ARRAYS.map((name, n) => [name, read[1 + n]!]));
  for (let k = 0; k < count!; k++) {
    if (!whole(stones.kind![k]!, 0, kinds.length - 1) || !whole(stones.rests![k]!, 0, 1)) return false;
    if (!(stones.x![k]! >= 0 && stones.x![k]! < NX && stones.z![k]! >= 0 && stones.z![k]! < NZ)) return false;
    if (!within(stones.size![k]!, 0, FAR) || !(stones.born![k]! > 0) || !within(stones.sharp![k]!, 0, 1)) return false;
    if (![stones.sand!, stones.gold!, stones.hits!, stones.age!].every((list) => list[k]! >= 0)) return false;
    if (![stones.y!, stones.alongX!, stones.alongZ!, stones.up!].every((list) => within(list[k]!, -FAR, FAR))) return false;
  }
  return true;
}

/** It as a save holds it, or undefined when it could not be read again. */
export function encodeAbrasives({ abrasives }: GameState, content: Content): Packed | undefined {
  const words = writeWords(abrasives);
  return isSound(words, abrasives, content.abrasives) ? pack(words) : undefined;
}

/** Null when it is not there, or when anything about it is wrong. */
export function decodeAbrasives(value: unknown, { abrasives: content }: Content): SavedAbrasives | null {
  if (typeof value !== 'object' || value === null) return null;
  const { check, data } = value as Partial<Packed>;
  if (typeof data !== 'string' || typeof check !== 'number') return null;
  try {
    const like = createAbrasives(content);
    const words = unpack({ check, data }, [lengthOf(like)]);
    return words && isSound(words, like, content) ? words : null;
  } catch {
    return null;
  }
}

/**
 * Puts it into a state that has its coast and its levels. Where there is none, as in a game from before there were
 * stones, there are none now and the ball is in the hand.
 */
export function applyAbrasives(state: GameState, saved: SavedAbrasives | undefined, content: Content): void {
  const { abrasives } = state;
  const { stones, ball, news } = abrasives;
  const trail = abrasives.trail.slice();
  clearAbrasives(state, content);
  abrasives.trail.set(trail);
  if (!saved) {
    abrasives.sill = measureSill(state, content);
    return;
  }
  const [
    count, wait, crowd, struck, smashed, planed, made, taken, sill, blows, ended,
    out, still, hits, x, y, z, alongX, alongZ, turnX, turnZ,
  ] = new Float64Array(saved.buffer, 0, NUMBERS) as unknown as number[];
  Object.assign(abrasives, { wait, crowd, struck, smashed, planed, made, taken, sill });
  stones.count = count!;
  Object.assign(news, { blows, ended });
  // Whoever has not bought it has none on the bed either.
  const owned = content.abrasives.ball.count + statOf(state, content.upgrades, 'ball.count') >= 1;
  Object.assign(ball, { out: owned ? out : 0, still, hits, x, y, z, alongX, alongZ, turnX, turnZ });
  let at = NUMBERS * 2;
  for (const array of arraysOf(abrasives)) {
    array.set(over(array, saved, at));
    at += array.length;
  }
}
