import { parentPort, workerData } from 'node:worker_threads';
import { content as played, seasWithAbrasives } from '../../src/content';
import { faceRow } from '../../src/sim/coast';
import { CLIFF_TOP, NX, WATER_END, Z0 } from '../../src/sim/constants';
import { BOAT, BUILDING } from '../../src/sim/hamlet-plan';
import { layoutOf, LIVED_IN } from '../../src/sim/hamlets';
import type { Moon, MoonInput } from '../../src/sim/moon';
import { putDown } from '../../src/sim/placed';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { carveTo } from './hamlet-coast';
import { randomInput } from './random-input';
import { strew } from './stony-coast';
import { holdStreak } from './ten-minutes';

// Plays runs `from` up to `to` of leaving.test.ts. Each has a coast and a sea of its own, and ends when the first
// building of the hamlet falls.

export interface Leaving {
  readonly run: number;
  readonly hamlet: number;
  readonly play: string;
  readonly strongest: boolean;
  /** Whether the hamlet came with the land in this run, behind a cove. */
  readonly comes: boolean;
  /** Seconds from the start to the bell, from there to when the last lantern was inland, and to the first fall. */
  readonly bell: number;
  readonly inland: number;
  readonly fall: number;
  /** How many lanterns were not inland when it fell. */
  readonly late: number;
  /** The first thing that was wrong with a lantern in any step. */
  readonly wrong: string;
  readonly people: number;
}

const { from, to, seconds, stony = false } = workerData as { from: number; to: number; seconds: number; stony?: boolean };
/** With `stony` there is a beach full of flints and the iron ball before the hamlet. */
const content = stony ? seasWithAbrasives[0]! : played;

/** The column of the hamlet's ground where the cliff is nearest. */
function weakest({ world }: GameState, left: number, right: number): number {
  let best = left;
  for (let x = left; x <= right; x++) if (faceRow(world, x) > faceRow(world, best)) best = x;
  return best;
}

function play(run: number): Leaving {
  const rng = createRandom();
  seedRandom(rng, run + 1000);
  const between = (least: number, most: number) => least + (most - least) * nextRandom(rng);
  const hamlet = run % content.hamlets.rows.length;
  // In some runs the coast is new and the ground of the hamlet has just come. In the others none or little of it has,
  // and a player has already dug a cove that goes far in, up to where the sea ends. That is where the hamlet will be.
  const comes = nextRandom(rng) < 0.4;
  const place = createState(content, run).hamlets.row[hamlet]!;
  const state = createState(content, run, place - Z0 - Math.round(comes ? between(28, 34) : between(20, 21)));
  const sim = new Sim(content, state);
  const { hamlets, moon, resonance, world } = state;
  if (hamlets.stage[hamlet] !== LIVED_IN) throw new Error(`nobody lives in hamlet ${hamlet} of run ${run}`);

  const strongest = nextRandom(rng) < 0.6;
  for (const { id, max: most } of content.upgrades.list) {
    state.upgrades[id] = strongest ? most : Math.round(between(most / 3, most));
  }
  resonance.level = strongest ? 6 : Math.floor(between(2, 7));
  const holds = strongest || nextRandom(rng) < 0.5;
  const kind = nextRandom(rng);
  const way = kind < 0.4 ? 'weakest' : kind < 0.6 ? 'one place' : kind < 0.75 ? 'to and fro' : kind < 0.9 ? 'by itself' : 'anything';
  const { left, right } = layoutOf(state, content, hamlet);
  const spot = Math.round(between(left, right));
  const tempo = way === 'weakest' ? 1 : between(0.85, 1.15);
  const wild = randomInput(run);
  const placesBoulders = nextRandom(rng) < 0.6;
  state.placed.hand = placesBoulders ? 2 : 0;

  if (comes) {
    const half = between(5, 35);
    carveTo(state, Math.round(between(62, WATER_END)), Math.max(0, Math.round(spot - half)), Math.min(NX, Math.round(spot + half)));
  }
  let everybody = 1;
  const { count, kind: what, style } = layoutOf(state, content, hamlet);
  for (let n = 0; n < count; n++) {
    if (what[n] === BOAT) everybody++;
    if (what[n] === BUILDING) everybody += content.hamlets.people[content.buildings.styles[style[n]!]!.id] ?? 0;
  }

  let aim = spot;
  let turn = 0;
  let toCoast = false;
  const input = (m: Moon, t: number): MoonInput => {
    if (way === 'anything') return wild(m, t);
    if (way === 'by itself' && t > 900) return { held: false, moveX: 0, moveZ: 0 };
    if (t >= turn) {
      toCoast = !toCoast;
      turn = t + (resonance.slosh / 2) * tempo;
      if (way === 'weakest') aim = weakest(state, left, right);
      if (way === 'to and fro') aim = (left + right) / 2 + ((right - left) / 2) * Math.sin(t / 300);
    }
    return { held: true, moveX: aim - m.targetX, moveZ: (toCoast ? 50 : 10) - m.targetZ };
  };
  if (placesBoulders) {
    for (const side of [-4, 4]) putDown(state, sim.numbers.boulders, Math.max(6, Math.min(NX - 7, aim + side)), 38);
  }

  if (stony) strew(state, content, spot);

  const { lanterns } = hamlets;
  let [bell, inland, wrong, people] = [NaN, NaN, '', 0];
  for (let t = 1; t <= seconds * 60; t++) {
    if (holds) holdStreak(state);
    const events = sim.step(input(moon, t), []);
    if (events.some((event) => event.type === 'bell' && event.hamlet === hamlet) && Number.isNaN(bell)) bell = t / 60;
    if (events.some((event) => event.type === 'bell') && people === 0) people = lanterns.count;
    const end = hamlets.row[hamlet]! - state.offset + layoutOf(state, content, hamlet).back + 1;
    let late = 0;
    for (let n = 0; n < lanterns.count; n++) {
      const [x, z] = [lanterns.x[n]!, lanterns.z[n]!];
      if (lanterns.hamlet[n] === hamlet && (lanterns.wait[n]! > 0 || z < end)) late++;
      if (lanterns.wait[n]! > 0 || wrong) continue;
      const i = Math.floor(z) * NX + Math.floor(x);
      if (world.capSpeed[i] !== 0) wrong = `on falling ground after ${t} steps`;
      else if (Math.max(world.rock[i]!, world.capTop[i]!) <= CLIFF_TOP) wrong = `off the cliff after ${t} steps`;
      else if (world.water[i]! > content.water.dry) wrong = `in the water after ${t} steps`;
      else if (state.buildings.over[i] !== 0) wrong = `in a wall after ${t} steps`;
    }
    if (!Number.isNaN(bell) && late === 0 && Number.isNaN(inland)) inland = t / 60;
    const { buildings } = state;
    for (let k = 0; k < buildings.count; k++) {
      const row = buildings.z[k]! + state.offset - hamlets.row[hamlet]!;
      if (buildings.falling[k] === 0 || row < 0 || row > 30) continue;
      if (Number.isNaN(bell)) wrong ||= 'it fell before the bell';
      if (people !== everybody) wrong ||= `${people} of ${everybody} have left`;
      return { run, hamlet, play: way, strongest, comes, bell, inland, fall: t / 60, late, wrong, people };
    }
  }
  return { run, hamlet, play: way, strongest, comes, bell, inland, fall: Infinity, late: 0, wrong, people };
}

const runs: Leaving[] = [];
for (let run = from; run < to; run++) runs.push(play(run));
parentPort!.postMessage(runs);
