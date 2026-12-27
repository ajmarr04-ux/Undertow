import { NX, NZ } from '../sim/constants';
import type { Content } from '../sim/content';
import { clearMemory, createMemory, type TideMemory } from '../sim/memory';
import type { GameState } from '../sim/state';
import { RESONANCE } from '../sim/upgrades';

// The Tide memory in a save: the swings that are kept, the one that is being made, and how far along the
// moon is that repeats them, all to the last bit. It is the player's own and belongs to no coast, so it is
// apart from both the progress and the coast, and damage to one costs none of the others.

export interface SavedMemory {
  /** The points of the swings that are kept, `x` and `z` in turn, then their times, and the steps reached. */
  readonly points: readonly number[];
  readonly beats: readonly number[];
  readonly reached: readonly number[];
  readonly next: number;
  readonly track: readonly number[];
  /** `wait`, `best`, `begun`, `falling`, `high`, `low` and `lowAt`. */
  readonly hand: readonly number[];
  /** `swing`, `phase`, `place` and `aside`, or null when the moon does not repeat. */
  readonly loop: readonly number[] | null;
}

export function takeMemory(memory: TideMemory): SavedMemory {
  const { points, beats, reached, count, next, track, tracked, playing } = memory;
  const { wait, best, begun, falling, high, low, lowAt, swing, phase, place, aside } = memory;
  const each = points.length / beats.length;
  // They are filled from the first on, so the ones that are there come first.
  return {
    points: Array.from(points.subarray(0, count * each)),
    beats: Array.from(beats.subarray(0, count)),
    reached: Array.from(reached.subarray(0, count)),
    next,
    track: Array.from(track.subarray(0, tracked * 2)),
    hand: [wait, best, Number(begun), Number(falling), high, low, lowAt],
    loop: playing ? [swing, phase, place, aside] : null,
  };
}

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: number, least: number, most: number): boolean => Number.isInteger(v) && within(v, least, most);
const isList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((n) => typeof n === 'number' && Number.isFinite(n));
/** Places are in hundredths. None is farther along the coast than this, nor any row. */
const FAR_X = NX * 100;
const FAR_Z = NZ * 100;
const isWay = (way: readonly number[]): boolean =>
  way.every((v, k) => (k % 2 === 0 ? whole(v, -FAR_X, FAR_X) : whole(v, 0, FAR_Z)));

/** Whether `value` could be the Tide memory of a game. */
export function isSoundMemory(value: unknown, { memory, resonance, upgrades }: Content): value is SavedMemory {
  if (typeof value !== 'object' || value === null) return false;
  const { points, beats, reached, next, track, hand, loop } = value as Record<string, unknown>;
  if (![points, beats, reached, track, hand].every(isList)) return false;
  const [kept, times, steps, way, now] = [points, beats, reached, track, hand] as number[][];
  const count = times!.length;
  const { max } = upgrades.list.find(({ id }) => id === RESONANCE)!;
  const most = resonance.streak.stepsPerLevel * max;
  const room = createMemory(memory, resonance).track.length;
  if (count > memory.swings || steps!.length !== count || kept!.length !== count * memory.points * 2) return false;
  if (!isWay(kept!) || !isWay(way!) || way!.length % 2 !== 0 || way!.length > room) return false;
  // The water can grow a little slower or faster within a swing, so the longest is not exact.
  if (!times!.every((v) => v > 0 && v <= memory.longest * 2)) return false;
  if (!steps!.every((v) => within(v, 0, most))) return false;
  if (!whole(next as number, 0, memory.swings - 1) || (count < memory.swings && next !== count)) return false;
  if (now!.length !== 7) return false;
  const [wait, best, begun, falling, high, low, lowAt] = now as [number, number, number, number, number, number, number];
  if (!whole(wait, 0, memory.everyTicks) || !within(best, 0, most) || !whole(begun, 0, 1)) return false;
  if (!whole(falling, 0, 1) || !whole(high, 0, FAR_Z) || !whole(low, 0, FAR_Z)) return false;
  if (!whole(lowAt, 0, Math.max(0, way!.length / 2 - 1))) return false;
  if (loop === null) return true;
  if (!isList(loop) || loop.length !== 4 || count < memory.swings) return false;
  const [swing, phase, place, aside] = loop as [number, number, number, number];
  return (
    whole(swing, 0, memory.swings - 1) && phase >= 0 && phase < 1 &&
    within(place, -2 * NX, 3 * NX) && within(aside, -NZ, NZ)
  );
}

/**
 * Puts it into `state`, or none for null. `onCoast` is whether the coast is the one it was saved with. If
 * not, the moon has begun afresh, and only the swings that are kept come along.
 */
export function applyMemory({ memory }: GameState, saved: SavedMemory | null, onCoast: boolean): void {
  clearMemory(memory);
  if (!saved) return;
  const { points, beats, reached, next, track, hand, loop } = saved;
  memory.points.set(points);
  memory.beats.set(beats);
  memory.reached.set(reached);
  memory.count = beats.length;
  memory.next = next;
  if (!onCoast) return;
  memory.track.set(track);
  memory.tracked = track.length / 2;
  const [wait, best, begun, falling, high, low, lowAt] = hand as [number, number, number, number, number, number, number];
  Object.assign(memory, { wait, best, begun: begun === 1, falling: falling === 1, high, low, lowAt });
  if (!loop) return;
  const [swing, phase, place, aside] = loop;
  Object.assign(memory, { playing: true, swing, phase, place, aside });
}
