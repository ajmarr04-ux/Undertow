import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { NX } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { playOnBeat, seeker, stayer } from './players';

// Runs in a thread of its own, one for each coast and job. idle.test.ts starts them.

export interface IdleJob {
  readonly seed: number;
  readonly resonance: number;
  /** Seconds played on the beat before the moon is let go of. 0 for a game that is never touched. */
  readonly active: number;
  /** Seconds left alone after that. */
  readonly alone: number;
  /** Whether to play the good on-beat player on the same coast, for `active + alone` seconds. */
  readonly compare: boolean;
}

export interface IdleResult {
  /** Sand when the moon was let go of. */
  readonly atRelease: number;
  /** Sand at each whole minute left alone. */
  readonly minutes: readonly number[];
  /** Sand of the on-beat player who goes where the coast is furthest behind, and of one who stays. */
  readonly seeking: number;
  readonly staying: number;
}

const { seed, resonance, active, alone, compare } = workerData as IdleJob;
const sim = new Sim(content, createState(content, seed));
const { state } = sim;
const { moon } = state;
state.resonance.level = resonance;

const { middle, sway } = content.moon.drift.z;
let toCoast = false;
let turnAt = 0;
for (let t = 0; t < active * 60; t++) {
  if (t >= turnAt) {
    toCoast = !toCoast;
    turnAt = t + state.resonance.slosh / 2;
  }
  const z = middle + (toCoast ? sway : -sway);
  sim.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: z - moon.targetZ }, []);
}
const atRelease = state.sand;
const LET_GO: MoonInput = { held: false, moveX: 0, moveZ: 0 };
const minutes: number[] = [];
for (let t = 1; t <= alone * 60; t++) {
  sim.step(LET_GO, []);
  if (t % 3600 === 0) minutes.push(state.sand);
}

const played = (player: typeof seeker): number =>
  compare ? playOnBeat(content, seed, resonance, active + alone, player).sand : 0;
const result: IdleResult = { atRelease, minutes, seeking: played(seeker), staying: played(stayer) };
parentPort!.postMessage(result);
