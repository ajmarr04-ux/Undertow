import { parentPort, workerData } from 'node:worker_threads';
import { content } from '../../src/content';
import { DEEP, NX, NZ } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { Sim, type Command } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';
import { STONE_ARRAYS } from '../../src/sim/stones';
import { randomInput } from './random-input';

// One of the games of abrasives-wild.test.ts: anything a hand can do to the moon and to the iron ball.

export interface Wild {
  /** The state after `early` steps, and at the end. */
  readonly early: number;
  readonly end: number;
  /** The first thing that was wrong. */
  readonly wrong: string;
  readonly most: number;
  readonly made: number;
  readonly struck: number;
  readonly returned: number;
  readonly placed: number;
}
export interface WildJob {
  readonly seed: number;
  readonly rows: number;
  readonly early: number;
  readonly steps: number;
}

const { seed, rows, early, steps } = workerData as WildJob;
const state = createState(content, seed, rows);
state.resonance.level = 4;
Object.assign(state.upgrades, { 'moon.mass': 7, 'cliff.salt': 4, 'crab.count': 14, 'ball.iron': 1, 'stone.sill': 2, 'stone.coarse': 3, 'stone.sharp': 2 });
const sim = new Sim(content, state);
const input = randomInput(seed);
const rng = createRandom();
seedRandom(rng, seed);
const { stones, ball, trail, raised } = state.abrasives;
const { world } = state;

function fault(): string {
  if (ball.out !== 0 && ball.out !== 1) return 'the ball is nowhere';
  if (ball.out === 1 && !(ball.x > 0 && ball.x < NX && ball.z >= DEEP && ball.z < NZ && Number.isFinite(ball.y))) return 'the ball is outside';
  if (!Number.isFinite(ball.alongX + ball.alongZ + ball.turnX + ball.turnZ)) return 'the ball has no speed';
  for (let k = 0; k < stones.count; k++) {
    for (const name of STONE_ARRAYS) if (!Number.isFinite(stones[name][k]!)) return `stone ${k} has no ${name}`;
    if (stones.x[k]! < 0 || stones.x[k]! >= NX || stones.z[k]! < 0 || stones.z[k]! >= NZ) return `stone ${k} is outside`;
    if (stones.y[k]! < -20 || stones.y[k]! > 90) return `stone ${k} is at height ${stones.y[k]}`;
  }
  for (const array of [world.rock, world.sand, world.water, world.flowX, world.flowZ, world.health, trail, raised]) {
    for (let i = 0; i < array.length; i++) if (!Number.isFinite(array[i]!)) return `column ${i} has no number`;
  }
  return Number.isFinite(state.sand + state.gold) ? '' : 'no sand or gold';
}

let [first, wrong, most, returned, placed] = [0, '', 0, 0, 0];
for (let t = 1; t <= steps && !wrong; t++) {
  const commands: Command[] = [];
  if (t % 500 === 0) {
    const [x, z] = [Math.floor(nextRandom(rng) * NX), Math.floor(6 + nextRandom(rng) * 55)];
    if (ball.out === 0) commands.push({ type: 'placeBall', x, z });
    else if (t % 2500 === 0) commands.push({ type: 'liftBall', x: Math.floor(ball.x), z: Math.floor(ball.z) });
  }
  const { count } = stones;
  for (const { type } of sim.step(input(state.moon, t), commands)) {
    if (type === 'ballReturned') returned++;
    if (type === 'ballPlaced') placed++;
  }
  if (stones.count > content.abrasives.most) wrong = `${stones.count} stones`;
  if (count > stones.count + state.abrasives.news.ended) wrong ||= 'a stone went without a word';
  most = Math.max(most, stones.count);
  if (t % 200 === 0) wrong ||= fault();
  if (t === early) first = hashState(state);
}
const { made, struck } = state.abrasives;
const result: Wild = { early: first, end: hashState(state), wrong, most, made, struck, returned, placed };
parentPort!.postMessage(result);
