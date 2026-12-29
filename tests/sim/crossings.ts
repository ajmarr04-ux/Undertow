import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { averageFace } from '../../src/sim/coast';
import { N, NX, WATER_END, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { ownedBoulders, putDown } from '../../src/sim/placed';
import { growTo, plant, plantedSeeds, sandForHeight } from '../../src/sim/reefs';
import { isBallInHand, layBall } from '../../src/sim/ball';
import { Sim } from '../../src/sim/sim';
import { FALLS, STANDS } from '../../src/sim/wall';
import { atWall, dice, levelOf, nearFall, onBeat, shareOf, strangeBed, wrongNumber } from './wall-coast';
import { randomInput } from './random-input';
import { put, withBall } from './stony-coast';

// Plays runs `from` up to `to` of crossings.test.ts: each from another state just before the wall falls, with a player
// who does a bit of everything until the next coast has been there for a while.

export interface Crossed {
  readonly run: number;
  /** Steps from the fall to the next coast, or Infinity when it did not come. */
  readonly steps: number;
  readonly wrong: string;
  /** Upgrades, boulders, seeds and keepsakes that were lost, and purses that hold less. */
  readonly lost: readonly string[];
  /** The height of the sea at its highest while it poured in, and in the last seconds of the run. */
  readonly highest: number;
  readonly level: number;
  /** All the water at the end as a share of what would lie still. */
  readonly share: number;
  /** Steps with a hand on the moon in which she did not go where it asked, though it was within the bay. */
  readonly refused: number;
  /** How far the hand asked her to go in all, and how far she went. */
  readonly asked: number;
  readonly went: number;
  readonly strangeBed: number;
  readonly face: number;
  readonly slowest: number;
  /** Most stones at once on the way. */
  readonly stones: number;
  /** Stones of the old coast that are on the new one. */
  readonly kept: number;
}

/** Steps that a coast is played after it has come, and over how many of the last its level is taken. */
const AFTER = 180;
const LAST = 60;

function play(run: number, pace: number): Crossed {
  const { between, whole, chance } = dice(run + 5000);
  const slide = { ...content.wall!.slide, seconds: content.wall!.slide.seconds / pace };
  const wall = { ...content.wall!, slide };
  const sea: Content = { ...content, wall, next: { ...content.next!, way: wall } };

  // Up to a tenth of the cliff is still there, and what was bought is anything.
  const left = whole(0, NX - 24);
  const state = atWall(run, left, left + whole(0, 23), {});
  for (const { id, max } of content.upgrades.list) if (chance(0.7)) state.upgrades[id] = whole(0, max);
  const { world } = state;
  for (const array of [world.sand, world.gold]) {
    const high = between(0, 3);
    for (let i = 3 * NX; i < 56 * NX; i++) if (world.rock[i]! < 18) array[i] = array === world.gold ? world.sand[i]! * 0.1 : between(0, high);
  }
  state.sand = between(0, 1e6);
  state.gold = between(0, 1e4);
  state.pearls = whole(0, 50);
  for (let n = 0; n < content.keepsakes.size; n++) if (chance(0.7)) state.keepsakes[n] = 1;
  const { numbers } = new Sim(sea, state);
  if (chance(0.7)) {
    state.placed.seen = true;
    state.placed.hand = whole(1, numbers.boulders.hand.placed);
    for (let k = 0; k < 4; k++) putDown(state, numbers.boulders, whole(10, NX - 10), whole(20, 48));
  }
  for (let k = 0; k < 3; k++) {
    if (!plant(state, numbers.reef, whole(15, NX - 15), whole(15, 45))) continue;
    if (chance(0.5)) growTo(state, numbers.reef, state.reefs.count - 1, sandForHeight(numbers.reef, between(1, 9)));
  }
  // Stones before the cliff, up to as many as there can be, trails that crabs have worn, and the iron ball, which is on the
  // bed in half of the runs and in the hand in the others.
  if (chance(0.7)) {
    state.upgrades['ball.iron'] = 1;
    const strewn = whole(0, sea.abrasives.most);
    for (let k = 0; k < strewn; k++) {
      put(state, sea, whole(2, NX - 3) + 0.5, whole(6, 48) + 0.5, { size: between(0.8, 2), kind: chance(0.8) ? 'flint' : 'pumice' });
    }
    if (chance(0.5)) for (let k = 0; k < 4; k++) layBall(state, withBall(sea).abrasives.ball, whole(10, NX - 10), whole(12, 48));
    for (let z = 20; z < 30; z++) for (let x = 40; x < 200; x++) state.abrasives.trail[z * NX + x] = between(0, 0.5);
  }
  const ball = state.upgrades['ball.iron'];
  nearFall(state);
  state.resonance.level = whole(4, 6);
  const sim = new Sim(sea, state);

  const upgrades = JSON.stringify(state.upgrades);
  const { level } = state.resonance;
  const beat = onBeat(state, whole(30, NX - 30));
  for (let t = 0; state.crossing.stage === STANDS; t++) {
    if (t > 60 * 60) return { ...NOTHING, run };
    // Any crest that does not count sends it back to the first. That is for wall.test.ts.
    state.crossing.crests = content.wall!.crests - 1;
    state.resonance.steps = Math.max(state.resonance.steps, 10);
    sim.step(beat(), []);
  }
  const had = { sand: state.sand, gold: state.gold, pearls: state.pearls, boulders: ownedBoulders(state) };

  const input = randomInput(run);
  let wrong = '';
  let highest = 0;
  let steps = Infinity;
  let slowest = 0;
  let stones = 0;
  let [refused, asked, went] = [0, 0, 0];
  const { moon } = state;
  const { edge, pastCliff } = content.moon.range;
  const inside = (v: number, end: number): boolean => v > edge && v < end;
  const step = (t: number): void => {
    if (t % 40 === 0) wrong ||= wrongNumber(state);
    const move = input(moon, state.tick);
    const { x, z } = moon;
    const [toX, toZ] = [moon.targetX + move.moveX, moon.targetZ + move.moveZ];
    const before = performance.now();
    sim.step(move, []);
    slowest = Math.max(slowest, performance.now() - before);
    went += Math.hypot(moon.x - x, moon.z - z);
    if (!move.held) return;
    asked += Math.hypot(move.moveX, move.moveZ);
    const off = (inside(toX, NX - edge) && Math.abs(moon.targetX - toX) > 1e-6) || (inside(toZ, Z0 + pastCliff) && Math.abs(moon.targetZ - toZ) > 1e-6);
    if (off) refused++;
  };
  for (let t = 1; steps === Infinity && t <= 60 * 60; t++) {
    const falls = state.crossing.stage === FALLS;
    step(t);
    if (falls && t % 20 === 0) highest = Math.max(highest, levelOf(state, WATER_END));
    if (state.crossing.stage === STANDS) steps = t;
    stones = Math.max(stones, state.abrasives.stones.count);
  }
  const bed = strangeBed(state);
  // The slide takes stones to the deep, where they are banked. Pumice that floats and a flint that surges throw on may ride
  // out the crossing. None is left in the rock or in the floor, and no trail is left.
  const { stones: { count, age, x, y, z }, trail } = state.abrasives;
  let kept = 0;
  let stuck = trail.some((deep) => deep > 0) ? 1 : 0;
  for (let k = 0; k < count; k++) {
    if (age[k]! > steps) kept++;
    if (y[k]! < world.rock[Math.floor(z[k]!) * NX + Math.floor(x[k]!)]! - 0.5) stuck++;
  }
  let sum = 0;
  for (let t = 1; t <= AFTER; t++) {
    step(t);
    if (t > AFTER - LAST) sum += levelOf(state, WATER_END);
  }
  const lost: string[] = [];
  if (JSON.stringify(state.upgrades) !== upgrades) lost.push('upgrades');
  if (state.resonance.level !== level) lost.push('resonance');
  if (state.sand < had.sand) lost.push('sand');
  if (state.gold < had.gold) lost.push('gold');
  if (state.pearls < had.pearls) lost.push('pearls');
  // Falls of the old cliff may have left another one.
  if (ownedBoulders(state) < had.boulders) lost.push('boulders');
  if (state.placed.count > 0 || plantedSeeds(state) > 0) lost.push('something on the bed');
  if (ball === 1 && !isBallInHand(state, sim.numbers.abrasives.ball)) lost.push('the iron ball');
  if (stuck > 0) lost.push('stones in the ground, or trails of the old coast');
  if (state.keepsakes.subarray(0, content.keepsakes.size).some((n) => n !== 1)) lost.push('keepsakes');
  return {
    run, steps, wrong: wrong || wrongNumber(state), lost, highest, level: sum / LAST, share: shareOf(state, WATER_END),
    refused, asked, went, strangeBed: bed, face: averageFace(world), slowest, stones, kept,
  };
}

const NOTHING: Omit<Crossed, 'run'> = {
  steps: Infinity, wrong: 'the wall did not fall', lost: [], highest: 0, level: 0, share: 0, refused: 0, asked: 0, went: 0, strangeBed: N, face: 0, slowest: 0, stones: 0, kept: 0,
};

const { runs, pace } = workerData as { runs: readonly number[]; pace: number };
parentPort!.postMessage(runs.map((run) => play(run, pace)));
