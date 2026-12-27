import { parentPort, workerData } from 'node:worker_threads';
import { content, idle } from '../../src/content';
import { applyMemory, takeMemory, type SavedMemory } from '../../src/save/memory';
import { NX } from '../../src/sim/constants';
import { IdleMeter } from '../../src/sim/idle';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { playOnBeat, seeker } from './players';

// Runs in a thread of its own, one for each coast and job. memory-income.test.ts starts them.

export interface MemoryJob {
  readonly seed: number;
  /**
   * Who moves the moon. `repeat` leaves her with a recording that somebody made on another coast, `drift` leaves
   * her without the upgrade, and `play` is the good player of idle.test.ts, who seeks the part furthest behind.
   */
  readonly moon: 'repeat' | 'drift' | 'play';
  /** How long each half swing of the recording took, as a share of the right time. 1 is on the beat. */
  readonly tempo: number;
  readonly seconds: number;
  /** Levels the player has, besides Resonance 2. */
  readonly levels: Readonly<Record<string, number>>;
}

export interface MemoryResult {
  /** Sand earned in all. */
  readonly sand: number;
  /** Sand a second, as the time away would be paid from. */
  readonly idle: number;
  /** The most steps of the streak in the recording. */
  readonly reached: number;
}

const RESONANCE = 2;
/** The coast on which every recording is made. */
const ELSEWHERE = 50;
const RECORDED_SECONDS = 40;

/** Swings in front of the middle, turning at once, as the player of `playOnBeat` does. */
function record(tempo: number): SavedMemory {
  const state = createState(content, ELSEWHERE);
  state.resonance.level = RESONANCE;
  state.upgrades['memory.unlock'] = 1;
  const sim = new Sim(content, state);
  const { moon, resonance } = state;
  const { middle, sway } = content.moon.drift.z;
  let toCoast = false;
  let turnAt = 0;
  for (let t = 0; t < RECORDED_SECONDS * 60; t++) {
    if (t >= turnAt) {
      toCoast = !toCoast;
      turnAt = t + (resonance.slosh / 2) * tempo;
    }
    const z = middle + (toCoast ? sway : -sway);
    sim.step({ held: true, moveX: NX / 2 - moon.targetX, moveZ: z - moon.targetZ }, []);
  }
  return takeMemory(state.memory);
}

function leave(state: GameState, seconds: number, reached: number): MemoryResult {
  const sim = new Sim(content, state);
  const meter = new IdleMeter(idle, content.moon.drift);
  for (let t = 0; t < seconds * 60; t++) {
    const { sand, gold } = state;
    sim.step({ held: false, moveX: 0, moveZ: 0 }, []);
    meter.add(state.sand - sand, state.gold - gold, state.moon.idle);
  }
  if (state.memory.playing !== reached >= 0) throw new Error('the moon did not do what she was meant to');
  return { sand: state.sand, idle: meter.rates().idle?.sand ?? 0, reached };
}

const { seed, moon, tempo, seconds, levels } = workerData as MemoryJob;
let result: MemoryResult;
if (moon === 'play') {
  result = { sand: playOnBeat(content, seed, RESONANCE, seconds, seeker).sand, idle: 0, reached: 0 };
} else {
  const state = createState(content, seed);
  state.resonance.level = RESONANCE;
  Object.assign(state.upgrades, levels);
  if (moon === 'repeat') {
    const recording = record(tempo);
    state.upgrades['memory.unlock'] = 1;
    // On a coast that nobody has touched, so that only the recording makes the difference.
    applyMemory(state, recording, false);
    result = leave(state, seconds, Math.max(...recording.reached));
  } else result = leave(state, seconds, -1);
}
parentPort!.postMessage(result);
