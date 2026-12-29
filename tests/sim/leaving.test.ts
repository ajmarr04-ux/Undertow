import { expect, it } from 'vitest';
import type { Leaving } from './leaving';
import { inThreads } from './threads';

// Spec 12: no test may ever leave a lantern in the water. The runs differ in coast, hamlet and so in rock, in the levels
// of every upgrade up to all there are, in Resonance and streak, crabs, boulders, and in how the moon is played. In some
// the hamlet is there from the start, and in some it still has to come, to a cove that is as deep as they get.
const RUNS = 500;
/** What a thread plays before it is done, so that starting threads takes little of the time. */
const EACH = 20;
/** The longest that a run waits for a building to fall. */
const SECONDS = 60;
/** Runs in each thread of the trial of abrasives. */
const STONY = 12;

it(`has every lantern inland before the first building falls, in ${RUNS} random runs`, async () => {
  const jobs = Array.from({ length: RUNS / EACH }, (_, k) => ({ from: k * EACH, to: (k + 1) * EACH, seconds: SECONDS }));
  const runs = (await inThreads<Leaving[]>('./leaving.ts', jobs)).flat();
  const fell = runs.filter(({ fall }) => fall < Infinity);
  const spare = fell.map(({ fall, inland }) => fall - inland).sort((a, b) => a - b);
  const warned = fell.map(({ fall, bell }) => fall - bell).sort((a, b) => a - b);
  const seconds = runs.reduce((sum, { fall }) => sum + Math.min(SECONDS, fall), 0) / runs.length;
  console.log(
    `${runs.length} runs of ${seconds.toFixed(1)} s on average, a building fell in ${fell.length}, ` +
      `everything bought in ${runs.filter(({ strongest }) => strongest).length}, ` +
      `the hamlet still to come in ${runs.filter(({ comes }) => comes).length}.\n` +
      `Seconds from the last lantern inland to the first fall: least ${spare.slice(0, 3).map((s) => s.toFixed(1)).join(', ')}, ` +
      `middle ${spare[spare.length >> 1]!.toFixed(1)}. From the bell: least ${warned[0]!.toFixed(1)}, ` +
      `middle ${warned[warned.length >> 1]!.toFixed(1)}`,
  );
  expect(runs.map(({ run }) => run)).toEqual(Array.from({ length: RUNS }, (_, k) => k));
  expect(runs.filter(({ late, wrong }) => late > 0 || wrong !== '')).toEqual([]);
  // A run in which nobody had to leave, or nothing fell, shows nothing.
  expect(fell.length).toBeGreaterThan(RUNS * 0.95);
  expect(fell.filter(({ comes }) => comes).length).toBeGreaterThan(RUNS * 0.3);
  for (const { people, bell, inland, fall } of fell) {
    expect(people).toBeGreaterThan(3);
    expect(bell).toBeLessThan(inland);
    expect(inland).toBeLessThan(fall);
  }
  for (const hamlet of [0, 1, 2, 3, 4]) expect(fell.filter((run) => run.hamlet === hamlet).length).toBeGreaterThan(80);
});

it('has every lantern inland in a trial of abrasives too, with a beach full of flints and the iron ball', async () => {
  const jobs = Array.from({ length: 4 }, (_, k) => ({ from: k * STONY, to: (k + 1) * STONY, seconds: SECONDS, stony: true }));
  const runs = (await inThreads<Leaving[]>('./leaving.ts', jobs)).flat();
  const fell = runs.filter(({ fall }) => fall < Infinity);
  const spare = fell.map(({ fall, inland }) => fall - inland).sort((a, b) => a - b);
  console.log(`A building fell in ${fell.length} of ${runs.length}. From the last lantern inland: least ${spare.slice(0, 3).map((s) => s.toFixed(1)).join(', ')} s`);
  expect(runs.filter(({ late, wrong }) => late > 0 || wrong !== '')).toEqual([]);
  expect(fell.length).toBeGreaterThan(runs.length * 0.9);
});
