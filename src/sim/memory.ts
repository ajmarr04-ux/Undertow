import { DT } from './constants';
import type { MemoryContent, ResonanceContent } from './content';
import type { MoonInput } from './moon';
import type { Resonance } from './resonance';
import type { GameState } from './state';

// Tide memory, spec 6.5. It writes down where the player's hand takes the moon, keeps the last full
// swings, and moves the moon the same way again once she is let go of. The water does all the rest: nothing
// here earns anything.
//
// A full swing goes from a turn at the deep to the cliff and back to the next turn at the deep. So a tap, a
// moon held still, a way along the coast or a boulder that is carried is none, and leaves what is kept alone.
//
// Places are whole hundredths of a column or row, so that a save holds them exactly in little room.
const UNIT = 100;

export interface TideMemory {
  /** `x` and `z` of the points of each swing, spread evenly over its time. `x` is from where it began. */
  readonly points: Int32Array;
  /** How long each swing took, in slosh times. */
  readonly beats: Float32Array;
  /** The most steps the streak had during each. */
  readonly reached: Float32Array;
  /** How many swings are kept, and which of them the next one takes the place of. */
  count: number;
  next: number;

  /** The way of the hand since its last turn at the deep, `x` and `z` for each point. */
  readonly track: Int32Array;
  tracked: number;
  /** Steps until the next point. */
  wait: number;
  /** The most steps of the streak since then. */
  best: number;
  /** Whether the track began at a turn. The first one of a touch has not come yet. */
  begun: boolean;
  /** On the way to the deep, and not to the cliff. */
  falling: boolean;
  /** The row farthest that way so far, and where in the track the one nearest the deep is. */
  high: number;
  low: number;
  lowAt: number;

  /** The moon is repeating: which swing, how much of it is done, and at which column. */
  playing: boolean;
  swing: number;
  phase: number;
  place: number;
  /** Rows between where she was when it began and where the swing was then. It fades. */
  aside: number;
}

/** Points that a swing can have, up to the longest there is in the slowest water. */
const roomFor = ({ longest, everyTicks }: MemoryContent, { slosh }: ResonanceContent): number =>
  Math.ceil((longest * slosh.maxTicks) / everyTicks) + 1;

export function createMemory(content: MemoryContent, resonance: ResonanceContent): TideMemory {
  const { swings, points } = content;
  return {
    points: new Int32Array(swings * points * 2),
    beats: new Float32Array(swings),
    reached: new Float32Array(swings),
    count: 0, next: 0,
    track: new Int32Array(roomFor(content, resonance) * 2),
    tracked: 0, wait: 0, best: 0, begun: false, falling: false, high: 0, low: 0, lowAt: 0,
    playing: false, swing: 0, phase: 0, place: 0, aside: 0,
  };
}

/** Forgets the swing that is being made, but none that is kept. */
export function dropTrack(memory: TideMemory): void {
  if (memory.tracked > 0) memory.track.fill(0);
  memory.tracked = memory.wait = memory.best = memory.high = memory.low = memory.lowAt = 0;
  memory.begun = memory.falling = false;
}

export function stopRepeating(memory: TideMemory): void {
  memory.playing = false;
  memory.swing = memory.phase = memory.place = memory.aside = 0;
}

export function clearMemory(memory: TideMemory): void {
  memory.points.fill(0);
  memory.beats.fill(0);
  memory.reached.fill(0);
  memory.count = memory.next = 0;
  dropTrack(memory);
  stopRepeating(memory);
}

/** The most steps of the streak in any of the swings that are kept. */
export function reachedOf({ reached }: TideMemory): number {
  let most = 0;
  for (let k = 0; k < reached.length; k++) if (reached[k]! > most) most = reached[k]!;
  return most;
}

/**
 * How far the track is at `way` of `parts` parts from its point `i` to the next, in those parts. `side` is 0 for
 * `x` and 1 for `z`. All of it in whole numbers: the engine puts decimal ones on the heap until it has compiled
 * what they pass through.
 */
function trackAt(track: Int32Array, i: number, side: number, way: number, parts: number): number {
  const from = track[i * 2 + side]!;
  // Past the last point there is nothing, but then none of the way is left either.
  return way === 0 ? from * parts : from * (parts - way) + track[i * 2 + 2 + side]! * way;
}

/** Keeps the track up to its point `lowAt` as a swing, spread over `points` points, in the place of the oldest. */
function keep(memory: TideMemory, { swings, points, everyTicks }: MemoryContent, slosh: number): void {
  const { track, lowAt, next } = memory;
  const parts = points - 1;
  const from = track[0]!;
  const along = track[lowAt * 2]! - from;
  const first = next * points * 2;
  for (let k = 0; k < points; k++) {
    const way = (k * lowAt) % parts;
    const i = (k * lowAt - way) / parts;
    // What the whole swing went along the coast is taken out, so that she stays where she is let go of.
    const x = trackAt(track, i, 0, way, parts) - from * parts - along * k;
    memory.points[first + k * 2] = Math.round(x / parts);
    memory.points[first + k * 2 + 1] = Math.round(trackAt(track, i, 1, way, parts) / parts);
  }
  memory.beats[next] = (lowAt * everyTicks) / slosh;
  memory.reached[next] = memory.best;
  memory.next = (next + 1) % swings;
  memory.count = Math.min(swings, memory.count + 1);
}

/**
 * Follows one step of the player's hand, once the moon's target has moved. `after` seconds without a touch
 * end the swing. Fingers let go for a moment between two keys, and that does not.
 */
export function recordSwing({ memory, moon, resonance }: GameState, content: MemoryContent): void {
  if (memory.playing) return;
  if (memory.wait > 0) {
    memory.wait--;
    return;
  }
  if (moon.idle >= content.after) return;
  memory.wait = content.everyTicks - 1;
  const { track } = memory;
  if (resonance.steps > memory.best) memory.best = resonance.steps;
  const rows = content.rows * UNIT;
  const z = Math.round(moon.targetZ * UNIT);
  if (memory.begun || memory.falling) {
    const { tracked } = memory;
    const tooLong = tracked * content.everyTicks > content.longest * resonance.slosh;
    if (tooLong || tracked * 2 === track.length) dropTrack(memory);
    else {
      track[memory.tracked * 2] = Math.round(moon.targetX * UNIT);
      track[memory.tracked * 2 + 1] = z;
      memory.tracked++;
    }
  }
  if (!memory.falling) {
    if (z > memory.high) memory.high = z;
    if (memory.high - z < rows) return;
    memory.falling = true;
    memory.low = z;
    memory.lowAt = Math.max(0, memory.tracked - 1);
  } else if (z <= memory.low) {
    memory.low = z;
    memory.lowAt = memory.tracked - 1;
  } else if (z - memory.low >= rows) {
    if (memory.begun) keep(memory, content, resonance.slosh);
    // The new swing begins where the moon turned, which only shows now.
    const { lowAt } = memory;
    track.copyWithin(0, lowAt * 2, memory.tracked * 2);
    memory.tracked -= lowAt;
    track.fill(0, memory.tracked * 2);
    memory.lowAt = 0;
    memory.begun = true;
    memory.falling = false;
    memory.high = z;
    memory.best = resonance.steps;
  }
}

/** Where the loop is now: columns from its place along the coast, and the row. */
const at = new Float64Array(2);

function readLoop({ points: kept, swing, phase }: TideMemory, { swings, points }: MemoryContent): void {
  const place = phase * (points - 1);
  const k = Math.min(points - 2, Math.floor(place));
  const part = place - k;
  const first = swing * points * 2;
  const i = first + k * 2;
  at[0] = (kept[i]! + (kept[i + 2]! - kept[i]!) * part) / UNIT;
  // Each swing leans toward where the next begins. Those made in one go already meet there.
  const next = ((swing + 1) % swings) * points * 2;
  const lean = kept[next + 1]! - kept[first + points * 2 - 1]!;
  at[1] = (kept[i + 1]! + (kept[i + 3]! - kept[i + 1]!) * part + lean * phase) / UNIT;
}

/**
 * Moves the moon's target along the loop, if the player has let go of her and all swings are there. It says
 * whether it did: if not, she drifts by herself.
 *
 * The loop is timed in slosh times, so a swing that was on the beat stays on it while the cliff moves and
 * the water takes longer to come back.
 */
export function repeatSwing({ memory, moon, resonance }: GameState, content: MemoryContent, input: MoonInput): boolean {
  const touched = input.held || input.moveX !== 0 || input.moveZ !== 0;
  if (!content.unlocked || touched || moon.idle + DT < content.after) {
    if (memory.playing) letGo(memory, resonance);
    return false;
  }
  if (memory.count < content.swings) {
    dropTrack(memory);
    return false;
  }
  if (!memory.playing) {
    memory.playing = true;
    memory.swing = memory.next;
    // As if the hand had gone on. What it has done of a swing is done.
    const ticks = memory.begun ? memory.tracked * content.everyTicks : 0;
    memory.phase = (ticks / (resonance.slosh * memory.beats[memory.swing]!)) % 1;
    dropTrack(memory);
    readLoop(memory, content);
    memory.place = moon.targetX - at[0]!;
    memory.aside = moon.targetZ - at[1]!;
  }
  memory.phase += 1 / (resonance.slosh * memory.beats[memory.swing]!);
  if (memory.phase >= 1) {
    memory.phase -= 1;
    memory.swing = (memory.swing + 1) % content.swings;
  }
  memory.aside *= 1 - content.ease;
  readLoop(memory, content);
  moon.targetX = memory.place + at[0]!;
  moon.targetZ = at[1]! + memory.aside;
  return true;
}

/** The player has her again, at once and where she is. The streak goes on in whole steps. */
function letGo(memory: TideMemory, resonance: Resonance): void {
  stopRepeating(memory);
  resonance.steps = Math.round(resonance.steps);
}

/**
 * While the moon repeats, sets the streak to its share of the steps the player reached. Nothing else moves it
 * then: see `held` in resonance.ts. It never has more than Resonance allows.
 */
export function holdStreak({ memory, resonance }: GameState, { share }: MemoryContent, perLevel: number): void {
  if (memory.playing) resonance.steps = Math.min(perLevel * resonance.level, share * reachedOf(memory));
}
