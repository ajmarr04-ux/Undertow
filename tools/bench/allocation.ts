import { getHeapStatistics } from 'node:v8';
import { content } from '../../src/content';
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
/**
 * Start-up: until then the engine is still compiling, and boxes far more numbers. It was 9000 before every coast had
 * stones. Their code runs for the few that there are and not for a whole bay, so the engine comes back to it later: up to
 * 16000 steps after a bay begins there were stretches with 400 to 600 bytes a step, and then 170 to 230, as before.
 */
const WARM_UP = 16000;
/**
 * For the first bay, which starts up all that the others use as well. In 13 stretches after 9000 steps the engine kept
 * 5 to 16 bytes a step until about step 15000, and then about 0, with the code of session 4.4 as with that of 4.5.
 * Since session 4.8 the rhythm counts on every coast and the bay plays differently: slabs, fallen caps and thrown stones
 * come along late, and the engine throws away what it compiled and compiles it again up to about step 38000. In 30
 * stretches from the start a step allocated 190 to 270 bytes from then on, but for one with 349.
 */
const WARM_UP_FIRST = 44000;
/**
 * With buildings, which run code that no bay before them has. In 25 stretches from the start the engine was done after
 * 18000 steps, and from then on a step allocated as much with buildings as without.
 */
const WARM_UP_BUILDINGS = 24000;
/**
 * With hamlets, whose code runs for a few people and not for a whole bay, so that the engine takes longer to be done
 * with it: about 12000 steps, and up to 24000 when nothing has run before. After that their step alone allocated 0.3
 * bytes with 16 people on their way, and the whole step 134 to 213, against 127 to 167 without hamlets, but for
 * stretches in which the engine compiled something again, which came with and without them.
 */
const WARM_UP_HAMLETS = 32000;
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

/**
 * Plays a bay until the engine is done with starting up, and then measures it. `prepare` is called before each
 * stretch, and now and then before the first one. What it allocates is not counted.
 */
function judgeBay(name: string, bay: Bay, prepare: () => void = () => undefined, warmUp = WARM_UP): void {
  const play = (steps: number): void => {
    for (let t = 0; t < steps; t++) bay.step();
  };
  for (let t = 0; t < warmUp; t += STEPS / 4) {
    prepare();
    play(STEPS / 4);
  }
  const grew: number[] = [];
  const kept: number[] = [];
  for (let k = 0; k < STRETCHES; k++) {
    prepare();
    const stretch = growth(() => play(STEPS));
    grew.push(stretch.grown / STEPS);
    kept.push(stretch.kept / STEPS);
  }
  if (Math.min(...grew) < 0) throw new Error('the engine collected during a stretch: give it more room');
  judge(`${name}, allocated`, grew, LIMIT);
  judge(`${name}, kept`, kept, KEPT_LIMIT);
}

// A bare bay first. With all else from the start the engine is still compiling rare paths of the code while this
// measures. After the first bay it is done with them, so the second has all of it, as the coast of a player does.
judgeBay('a busy bay', new Bay(1, true, true, 0, false, false), undefined, WARM_UP_FIRST);
const full = new Bay(1, true, true, 0, true, false);
judgeBay('a busy bay with every boulder and reef placed', full);

// Now with all the buildings there can be. Every fourth falls as a stretch begins and more fall in it, so that there
// are some that stand, some that fall and pieces that float.
const fell = { floating: 0, paid: 0 };
const raze = (): void => {
  const { wood, gold } = full.sim.state;
  fell.floating += wood.count;
  fell.paid = gold;
  if (full.build() !== content.buildings.most) throw new Error('there is no room for all buildings');
  full.topple(4);
};
judgeBay('the same bay with every building, many falling and floating', full, raze, WARM_UP_BUILDINGS);
console.log(`${fell.floating} pieces floated as the stretches began, and ${fell.paid.toFixed(0)} gold was paid`);
if (fell.floating === 0 || fell.paid === 0) throw new Error('nothing floated');
full.letGo();
// With its buildings built up and razed as before. The last ones would fall one by one, too seldom for the engine to keep
// that code compiled, and until it has it boxes the numbers there.
judgeBay('the same while the moon repeats the last swings', full, raze);
if (!full.sim.state.memory.playing) throw new Error('the moon does not repeat them');

// And a bay where people leave a hamlet all the time, with the jetty of another. No bay before it has hamlets, or the
// first would come with the land while something else is measured, and the engine would compile their code just then.
const settled = new Bay(1, true, true);
const walked = { people: 0, jetties: 0 };
judgeBay('a bay with a hamlet that people leave, and the jetty of another', settled, () => {
  const { lanterns, jetties } = settled.sim.state.hamlets;
  walked.people += lanterns.count;
  settled.settle();
  for (const posts of jetties.posts) if (posts !== 0) walked.jetties++;
}, WARM_UP_HAMLETS);
console.log(`${walked.people} people were still on their way as the stretches ended, and a jetty stood ${walked.jetties} times as they began`);
if (walked.people === 0 || walked.jetties === 0) throw new Error('nobody left, or there was no jetty');

// The same with 250 stones and the iron ball. The code of the bay itself has long been
// compiled by now.
const stony = new Bay(1, true, true, 0, true, false, true);
let thrown = 0;
judgeBay('a bay full of stones', stony, () => {
  thrown += stony.strew();
});
const { struck } = stony.sim.state.abrasives;
console.log(`${thrown} stones were thrown in, and took ${struck.toFixed(0)} health`);
if (struck < 100) throw new Error('no stone struck');

// The second sea, whose swell never rests, in the layer that grows back. Its rock falls in the same code as that of the
// first, but for the growth, which runs every half second and so is compiled late.
// Its kelp is filled up again before each stretch, so that crests release its light. Both moons are there.
const coral = new Bay(1, true, true, 370, true, false, false, 1);
coral.sim.state.upgrades['second.moon'] = 1;
const kelp = { stood: 0, shone: 0 };
judgeBay('a bay of the second sea, in coral stone, with all kelp and the second moon', coral, () => {
  const { charge, count } = coral.sim.state.kelp;
  for (let k = 0; k < count; k++) if (charge[k]! < coral.sim.numbers.kelp.charge.most) kelp.shone++;
  kelp.stood += coral.sow();
}, WARM_UP_BUILDINGS);
console.log(`${kelp.stood} patches stood as the stretches began, and ${kelp.shone} had lost light in the one before`);
if (coral.sim.state.second.out === 0) throw new Error('there was no second moon');
if (kelp.stood === 0 || kelp.shone === 0) throw new Error('there was no kelp, or none released its light');
