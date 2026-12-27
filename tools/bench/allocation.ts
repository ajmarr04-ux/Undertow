import { getHeapStatistics } from 'node:v8';
import { Bay } from './bays';

// Spec 11: no allocation inside `step` after start-up. This measures it: how far the heap grows while
// a busy bay is played and nothing is collected. tests/sim/allocation.test.ts starts it in a process of
// its own, with room for that growth (--min-semi-space-size, in MB) and with --expose-gc.

/**
 * Bytes a step. Not 0, because V8 may box a decimal number that is passed between functions, 12 to 16
 * bytes each. One array for a row of the bay would already be over this.
 */
const LIMIT = 256;
/** Bytes a step that may be left after a collection, for the engine's own notes. */
const KEPT_LIMIT = 8;
/** Start-up: until then the engine is still compiling, and boxes far more numbers. */
const WARM_UP = 9000;
const STEPS = 2000;
const STRETCHES = 5;

const collect = (globalThis as { gc?: () => void }).gc;
if (!collect) throw new Error('start this with --expose-gc, as tests/sim/allocation.test.ts does');
const used = (): number => {
  const { used_heap_size: heap, external_memory: outside } = getHeapStatistics();
  return heap + outside;
};

/** How far the heap grows while `work` runs, and what is left of that after a collection. */
function growth(work: () => void): { grown: number; kept: number } {
  collect!();
  collect!();
  const before = used();
  work();
  const grown = used() - before;
  collect!();
  collect!();
  return { grown, kept: used() - before };
}

// The measuring itself must be right, or 0 would mean nothing.
let sink: number[] = [];
const known = growth(() => {
  for (let k = 0; k < STEPS; k++) sink = [k, k, k, k, k, k, k, k];
}).grown;
if (known < STEPS * 64 || sink.length !== 8) {
  throw new Error(`the heap grew ${known} bytes for ${STEPS} arrays, so this cannot measure it`);
}

// The engine sometimes compiles a function again, and boxes more until it has. What a step allocates
// by itself is there in every stretch, so the middle one shows it.
const judge = (name: string, each: readonly number[], limit: number): void => {
  const middle = each.slice().sort((a, b) => a - b)[(STRETCHES - 1) / 2]!;
  console.log(
    `${name}: ${middle.toFixed(1)} bytes a step (limit ${limit}), the middle of ${STRETCHES} stretches ` +
      `of ${STEPS} busy steps (${each.map((bytes) => bytes.toFixed(1)).join(' ')})`,
  );
  if (middle <= limit) return;
  console.error('step allocates');
  process.exitCode = 1;
};

/** Plays a bay until the engine is done with starting up, and then measures it. */
function judgeBay(name: string, bay: Bay): void {
  const play = (steps: number): void => {
    for (let t = 0; t < steps; t++) bay.step();
  };
  play(WARM_UP);
  const grew: number[] = [];
  const kept: number[] = [];
  for (let k = 0; k < STRETCHES; k++) {
    const stretch = growth(() => play(STEPS));
    grew.push(stretch.grown / STEPS);
    kept.push(stretch.kept / STEPS);
  }
  if (Math.min(...grew) < 0) throw new Error('the engine collected during a stretch: give it more room');
  judge(`${name}, allocated`, grew, LIMIT);
  judge(`${name}, kept`, kept, KEPT_LIMIT);
}

// Crabs first, alone. With boulders and reefs from the start they take rare paths of the code so late that the engine
// is still compiling those while this measures. After the first bay it is done with them, so the second
// has all of it, as the coast of a player does.
judgeBay('a bay full of crabs', new Bay(1, true, true, 0, true, false));
const full = new Bay(1, true, true);
judgeBay('a bay full of crabs with every boulder and reef placed', full);
full.letGo();
judgeBay('the same bay while the moon repeats the last swings', full);
if (!full.sim.state.memory.playing) throw new Error('the moon does not repeat them');
