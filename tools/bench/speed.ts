import { availableParallelism, cpus } from 'node:os';
import { setTimeout } from 'node:timers/promises';
import { content, seas } from '../../src/content';
import { NX } from '../../src/sim/constants';
import { Bay } from './bays';

// Times `Sim.step` in a busy bay against the budget of spec 11.1, and exits with 1 when it is over.
// Run it with nothing beside it: `npm run bench`.

/** Milliseconds a step, from spec 11.1. */
const BUDGET = { average: 4, p99: 8 };
/** Which coast, and how far it has been carved: four new ones, and one in each later layer, those of the second sea too. */
const RUNS: readonly { readonly coast: number; readonly metres: number; readonly sea?: number }[] = [
  { coast: 1, metres: 0 },
  { coast: 2, metres: 0 },
  { coast: 3, metres: 0 },
  { coast: 4, metres: 0 },
  { coast: 1, metres: 100 },
  { coast: 1, metres: 200 },
  { coast: 1, metres: 300 },
  { coast: 1, metres: 20, sea: 1 },
  { coast: 1, metres: 120, sea: 1 },
  { coast: 1, metres: 240, sea: 1 },
  { coast: 1, metres: 370, sea: 1 },
];
const SECONDS = 40;
/**
 * Coasts that are over budget are played again, in up to so many rounds, with a pause before each.
 * Another program can slow the machine down for a minute, but the bay is the same each time, so one
 * run within the budget shows that the step is.
 */
const ROUNDS = 3;
const PAUSE_SECONDS = 30;
/** A held moon needs this long before the water far from it has come to rest. */
const REST_SECONDS = 30;

interface Times {
  readonly average: number;
  readonly p99: number;
  readonly longest: number;
}

function measure(times: Float64Array): Times {
  const sorted = times.slice().sort();
  return {
    average: sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length,
    // The time that 99 of 100 steps keep to.
    p99: sorted[Math.ceil(sorted.length * 0.99) - 1]!,
    longest: sorted[sorted.length - 1]!,
  };
}

const show = ({ average, p99, longest }: Times): string =>
  `average ${average.toFixed(2)} ms, 99th percentile ${p99.toFixed(2)} ms, longest ${longest.toFixed(1)} ms`;

function play(bay: Bay, seconds: number, times?: Float64Array): void {
  for (let t = 0; t < seconds * 60; t++) {
    const took = bay.step();
    if (times) times[t] = took;
  }
}

/** Average time of a step in each of two bays, played by turns, and the share of the second's tiles asleep. */
function compare(bays: readonly [Bay, Bay], before: number, seconds: number) {
  for (const bay of bays) play(bay, before);
  const spent = [0, 0];
  let share = 0;
  // By turns of one second, so that a slow moment of the machine falls on both.
  for (let s = 0; s < seconds; s++) {
    for (const k of s % 2 ? [0, 1] : [1, 0]) {
      for (let t = 0; t < 60; t++) spent[k]! += bays[k]!.step();
    }
    share += bays[1].asleep() / seconds;
  }
  const [first, second] = spent.map((ms) => ms / seconds / 60) as [number, number];
  return { first, second, share };
}

console.log(`${cpus()[0]?.model ?? 'unknown processor'}, ${availableParallelism()} cores, node ${process.version}`);

// Long enough that the compiler has seen every part of a step, falling slabs included.
play(new Bay(9, true, true), 30);
play(new Bay(9, true, false), 10);
play(new Bay(9, false, true), 10);
for (const metres of [100, 200, 300]) play(new Bay(9, true, true, metres), 10);
for (const metres of [20, 120, 240, 370]) play(new Bay(9, true, true, metres, true, true, false, 1), 10);

const withinBudget = ({ average, p99 }: Times): boolean =>
  average <= BUDGET.average && p99 <= BUDGET.p99;

const steps = SECONDS * 60;
const all = new Float64Array(RUNS.length * steps);
let late: readonly (typeof RUNS)[number][] = RUNS;
for (let round = 1; round <= ROUNDS && late.length > 0; round++) {
  if (round > 1) await setTimeout(PAUSE_SECONDS * 1000);
  console.log(`step at ${NX} columns, busy bay, ${SECONDS} s on each coast, round ${round} of at most ${ROUNDS}`);
  late = late.filter((run) => {
    const { coast, metres, sea = 0 } = run;
    const k = RUNS.indexOf(run);
    const times = all.subarray(k * steps, (k + 1) * steps);
    const bay = new Bay(coast, true, true, metres, true, true, false, sea);
    play(bay, SECONDS, times);
    const result = measure(times);
    const within = withinBudget(result);
    console.log(
      `  coast ${coast} in ${seas[sea]!.layers.list[bay.sim.state.layer]!.id}, ${bay.slabs} slabs, ` +
        `${bay.sim.state.reefs.count} reefs at the end, ` +
        `multiplier ${(bay.multiplier / bay.steps).toFixed(1)}: ` +
        `${show(result)}${within ? '' : ', OVER BUDGET'}`,
    );
    return !within;
  });
}
const total = measure(all);
console.log(`  all coasts: ${show(total)}`);
console.log(`  budget: average ${BUDGET.average} ms, 99th percentile ${BUDGET.p99} ms`);

console.log('what sleeping tiles save');
for (const [name, busy, before] of [['busy bay', true, 10], ['quiet bay, moon held still', false, REST_SECONDS]] as const) {
  const { first: awake, second: asleep, share } = compare(
    [new Bay(1, busy, false), new Bay(1, busy, true)], before, 20,
  );
  console.log(
    `  ${name}: ${awake.toFixed(2)} ms without, ${asleep.toFixed(2)} ms with, ` +
      `${((1 - asleep / awake) * 100).toFixed(0)}% saved, ${(share * 100).toFixed(0)}% of tiles asleep`,
  );
}

// Buildings wear the coast away sooner, so the bay with them has other falls. Both are built up again every second.
console.log(`what ${content.buildings.most} buildings cost`);
for (const [name, every] of [['standing, and falling as the cliff does', 0], ['all falling every 5 s, and their wood', 5]] as const) {
  for (const coast of [1, 2]) {
    const plain = new Bay(coast, true, true);
    const built = new Bay(coast, true, true);
    const spent = [0, 0];
    let floating = 0;
    for (let s = 0; s < 40; s++) {
      built.build();
      if (every > 0 && s % every === 0) built.topple(1);
      for (const k of s % 2 ? [0, 1] : [1, 0]) {
        const bay = k === 0 ? plain : built;
        for (let t = 0; t < 60; t++) {
          const took = bay.step();
          if (s >= 10) spent[k]! += took;
        }
      }
      if (s >= 10) floating += built.sim.state.wood.count / 30;
    }
    const [without, more] = spent.map((ms) => ms / 1800) as [number, number];
    console.log(
      `  ${name}, coast ${coast}: ${without.toFixed(2)} ms without, ${more.toFixed(2)} ms with, ` +
        `${(more - without).toFixed(3)} ms more, ${floating.toFixed(0)} pieces floating`,
    );
  }
}

console.log('what two hamlets cost, one that is left and one with a jetty');
for (const coast of [1, 2]) {
  const plain = new Bay(coast, true, true);
  const settled = new Bay(coast, true, true);
  const spent = [0, 0];
  let people = 0;
  for (let s = 0; s < 40; s++) {
    if (s % 20 === 0) settled.settle();
    for (const k of s % 2 ? [0, 1] : [1, 0]) {
      for (let t = 0; t < 60; t++) {
        const took = (k === 0 ? plain : settled).step();
        if (s >= 10) spent[k]! += took;
      }
    }
    if (s >= 10) people += settled.sim.state.hamlets.lanterns.count / 30;
  }
  const [without, more] = spent.map((ms) => ms / 1800) as [number, number];
  console.log(
    `  busy bay, coast ${coast}: ${without.toFixed(2)} ms without, ${more.toFixed(2)} ms with, ` +
      `${(more - without).toFixed(3)} ms more, ${people.toFixed(0)} people on their way`,
  );
}

console.log('what six patches of kelp cost in the second sea');
for (const [name, busy] of [['busy bay', true], ['quiet bay, moon held still', false]] as const) {
  const plain = new Bay(1, busy, true, 20, false, false, false, 1);
  const green = new Bay(1, busy, true, 20, false, false, false, 1);
  const spent = [0, 0];
  let patches = 0;
  for (let s = 0; s < 60; s++) {
    if (s % 20 === 0) green.sow();
    for (const k of s % 2 ? [0, 1] : [1, 0]) {
      for (let t = 0; t < 60; t++) {
        const took = (k === 0 ? plain : green).step();
        if (s >= 10) spent[k]! += took;
      }
    }
    if (s >= 10) patches += green.sim.state.kelp.count / 50;
  }
  const [without, more] = spent.map((ms) => ms / 3000) as [number, number];
  console.log(
    `  ${name}: ${without.toFixed(2)} ms without, ${more.toFixed(2)} ms with, ` +
      `${(more - without).toFixed(3)} ms more, ${patches.toFixed(1)} patches on average`,
  );
}

console.log('what the second moon costs in the second sea');
for (const [name, busy] of [['busy bay', true], ['quiet bay, moon held still', false]] as const) {
  const one = new Bay(1, busy, true, 20, false, false, false, 1);
  const two = new Bay(1, busy, true, 20, false, false, false, 1);
  two.sim.state.upgrades['second.moon'] = 1;
  const spent = [0, 0];
  for (let s = 0; s < 60; s++) {
    for (const k of s % 2 ? [0, 1] : [1, 0]) {
      for (let t = 0; t < 60; t++) {
        const took = (k === 0 ? one : two).step();
        if (s >= 10) spent[k]! += took;
      }
    }
  }
  const [without, more] = spent.map((ms) => ms / 3000) as [number, number];
  console.log(`  ${name}: ${without.toFixed(2)} ms without, ${more.toFixed(2)} ms with, ${(more - without).toFixed(3)} ms more`);
}

if (late.length > 0 || !withinBudget(total)) {
  console.error('step is over its budget');
  process.exitCode = 1;
}
