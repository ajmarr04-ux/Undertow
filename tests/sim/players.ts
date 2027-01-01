import { content } from '../../src/content';
import { averageFace, faceRow } from '../../src/sim/coast';
import { NX, SEA, TICKS_PER_SECOND } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState, type World } from '../../src/sim/state';

/** Picks the column to play at, from the coast as it is now. */
export type Player = (world: World) => number;

/** Never leaves the middle, where the moon starts, and digs one cove there. */
export const stayer: Player = () => NX / 2;

/** Goes where the cliff is furthest behind, averaged over the columns the moon reaches. */
export const seeker: Player = (world) => {
  const { radius } = content.moon.pull;
  let best = 0;
  let least = Infinity;
  for (let x = radius; x < NX - radius; x++) {
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += faceRow(world, x + k);
    if (sum < least) {
      least = sum;
      best = x;
    }
  }
  return best;
};

/** The player looks for a place once in this many swings. */
const SWINGS_PER_PLACE = 5;

export interface Result {
  /** Seconds until the first slab let go, or Infinity. */
  firstSlab: number;
  /** Sand earned. */
  sand: number;
  /** Rows the average face has moved. */
  advance: number;
  /** Standard deviation of the face, in rows. */
  uneven: number;
  multiplier: number;
  /** Loose sand as a share of the still water the bay began with: at the end, and at its most. */
  loose: number;
  mostLoose: number;
}

const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);

/**
 * Plays on the beat: the moon swings between the rows it drifts between by itself, and each half
 * swing takes half the slosh time that resonance measures.
 */
export function playOnBeat(
  numbers: Content,
  seed: number,
  resonance: number,
  seconds: number,
  player: Player,
  stopAtSlab = false,
  from: GameState = createState(numbers, seed),
): Result {
  const sim = new Sim(numbers, from);
  const { state } = sim;
  const { world, moon } = state;
  state.resonance.level = resonance;
  const { middle, sway } = numbers.moon.drift.z;
  let still = 0;
  for (const bed of world.bed) still += Math.max(0, SEA - bed);
  const start = averageFace(world);
  const result: Result = {
    firstSlab: Infinity, sand: 0, advance: 0, uneven: 0, multiplier: 0, loose: 0, mostLoose: 0,
  };
  const ticks = seconds * 60;
  let turnAt = 0;
  let toCoast = false;
  let swings = 0;
  let x = NX / 2;
  for (let t = 0; t < ticks; t++) {
    if (t >= turnAt) {
      toCoast = !toCoast;
      if (toCoast && swings++ % SWINGS_PER_PLACE === 0) x = player(world);
      turnAt = t + state.resonance.slosh / 2;
    }
    const z = middle + (toCoast ? sway : -sway);
    const events = sim.step({ held: true, moveX: x - moon.targetX, moveZ: z - moon.targetZ }, []);
    if (result.firstSlab === Infinity && events.some((event) => event.type === 'slab')) {
      result.firstSlab = state.tick / 60;
      if (stopAtSlab) break;
    }
    result.multiplier += state.multiplier / ticks;
    if (t % 60 === 59) result.mostLoose = Math.max(result.mostLoose, total(world.sand) / still);
  }
  const face = averageFace(world);
  let spread = 0;
  for (let column = 0; column < NX; column++) spread += (faceRow(world, column) - face) ** 2;
  result.sand = state.sand;
  result.advance = state.offset + face - start;
  result.uneven = Math.sqrt(spread / NX);
  result.loose = total(world.sand) / still;
  return result;
}

/** What one tempo earned. */
export interface TempoResult {
  readonly sand: number;
  /** Averaged over the time played. */
  readonly multiplier: number;
  /** The slosh time `T` in seconds that the game found, averaged in the same way. */
  readonly slosh: number;
}

/**
 * The player of the tempo table in spec 4.1: Resonance 2 on a new coast, the moon swung smoothly in
 * front of the middle, each half swing taking `half` seconds, whatever the water does. `ear` is the
 * level of `res.ear`, which widens the window of the rhythm, and `numbers` the sea.
 *
 * The spec does not say between which rows. Rows 10 to 50 are what the prototype's own code, 62
 * columns wide, gives the table back with, measured there and not on our coast. See
 * docs/decisions.md, 1.5.
 */
export function playTempo(seed: number, half: number, ear = 0, seconds = 40, numbers: Content = content): TempoResult {
  const sim = new Sim(numbers, createState(numbers, seed));
  const { state } = sim;
  const { moon } = state;
  state.resonance.level = 2;
  state.upgrades['res.ear'] = ear;
  const ticks = seconds * 60;
  let multiplier = 0;
  let slosh = 0;
  for (let t = 0; t < ticks; t++) {
    const z = 30 + 20 * Math.sin((Math.PI * t) / 60 / half);
    sim.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: z - moon.targetZ }, []);
    multiplier += state.multiplier / ticks;
    slosh += state.resonance.slosh / TICKS_PER_SECOND / ticks;
  }
  return { sand: state.sand, multiplier, slosh };
}

const percent = (share: number): string => `${(share * 100).toFixed(1)}%`;

export function report(name: string, r: Result): void {
  console.log(
    `${name}: sand ${r.sand.toFixed(0)}, advance ${r.advance.toFixed(1)} rows, uneven ` +
      `${r.uneven.toFixed(1)}, multiplier ${r.multiplier.toFixed(2)}, loose sand ` +
      `${percent(r.loose)} (most ${percent(r.mostLoose)})`,
  );
}
