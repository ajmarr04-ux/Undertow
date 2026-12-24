import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { NX, TILES } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { Sim } from '../../src/sim/sim';
import { createAwake, wakeTiles } from '../../src/sim/sleep';
import { createState } from '../../src/sim/state';

// Runs in a thread of its own, one for each coast and style. sleep-sand.test.ts starts them.

/**
 * `beat`: on the beat, in front of the middle. `side`: a smooth swing near one end, far from most of
 * the bay. `rests`: on the beat for 20 s, then the moon held still for 20 s, and so on.
 */
export type Style = 'beat' | 'side' | 'rests';

export interface SleepJob {
  readonly seed: number;
  readonly style: Style;
}

export interface SleepResult {
  /** Sand after 2 minutes, with every tile awake and with sleeping ones. */
  readonly awake: number;
  readonly asleep: number;
  /** Share of the tiles that slept, averaged over the time. */
  readonly share: number;
}

const SECONDS = 120;

function play({ seed, style }: SleepJob, enabled: boolean): { sand: number; share: number } {
  const numbers: Content = { ...content, sleep: { ...content.sleep, enabled } };
  const sim = new Sim(numbers, createState(numbers, seed));
  const { state } = sim;
  const { moon } = state;
  const { middle, sway } = content.moon.drift.z;
  const awake = createAwake();
  state.resonance.level = 2;
  const x = style === 'side' ? 40 : NX / 2;
  const ticks = SECONDS * 60;
  let toCoast = false;
  let turnAt = 0;
  let share = 0;
  for (let t = 0; t < ticks; t++) {
    if (t >= turnAt) {
      toCoast = !toCoast;
      turnAt = t + state.resonance.slosh / 2;
    }
    let z = middle + (toCoast ? sway : -sway);
    if (style === 'side') z = 30 + 20 * Math.sin((Math.PI * t) / 60 / 1.25);
    if (style === 'rests' && t % 2400 >= 1200) z = content.moon.start.z;
    sim.step({ held: true, moveX: x - moon.targetX, moveZ: z - moon.targetZ }, []);
    wakeTiles(state, numbers.sleep, awake);
    share += (1 - awake.count / TILES) / ticks;
  }
  return { sand: state.sand, share };
}

const job = workerData as SleepJob;
const without = play(job, false);
const { sand, share } = play(job, true);
const result: SleepResult = { awake: without.sand, asleep: sand, share };
parentPort!.postMessage(result);
