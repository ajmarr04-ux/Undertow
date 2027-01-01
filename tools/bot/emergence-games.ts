import { content as played } from '../../src/content';
import { layBall, toHand } from '../../src/sim/ball';
import { averageFace, faceRow } from '../../src/sim/coast';
import { NX, ROWS_PER_METRE, TICKS_PER_SECOND, Z0 } from '../../src/sim/constants';
import type { AbrasivesContent, Content } from '../../src/sim/content';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { addStone, kindOf, layFirst, next, STONE_ARRAYS, TO_DEEP, WORN } from '../../src/sim/stones';
import { Player, PLAYERS } from './players';

// What arises by itself in a game with stones: spec 6.9. Everything here only watches a game, or plays the same moment
// twice, once with a thing and once without it. The game itself knows of none of this. emergence.ts prints it.

/** The iron ball is there from the start, whatever is bought. */
const numbers = { ...played.abrasives, ball: { ...played.abrasives.ball, count: 1 } };
export const content: Content = { ...played, abrasives: numbers };
const MINUTE = 60 * TICKS_PER_SECOND;

/** The row before the middle where the ball lies then. */
const BALL = 44;

/** Where a game begins and with what: as a tester's game with stones does, and in the layer after that. */
export const ROCKS = {
  flint: { rows: 220, resonance: 3, stones: 40, upgrades: { 'moon.mass': 4, 'cliff.salt': 2 } },
  clay: { rows: 420, resonance: 4, stones: 40, upgrades: { 'moon.mass': 5, 'cliff.salt': 3 } },
} as const;
export type Rock = keyof typeof ROCKS;

/** The game with some of the numbers of abrasives changed. */
export const having = (changed: Partial<AbrasivesContent>): Content => ({ ...content, abrasives: { ...numbers, ...changed } });
/** With no stones but those that are laid. */
export const NO_MORE = having({ rocks: {}, drift: { ...numbers.drift, seconds: { min: 1e6, span: 0 } } });

export function begin(from: Content, rock: Rock, coast: number, stones = true): GameState {
  const { rows, resonance, stones: count, upgrades } = ROCKS[rock];
  const state = createState(from, coast, rows);
  state.resonance.level = resonance;
  Object.assign(state.upgrades, upgrades);
  layBall(state, from.abrasives.ball, NX / 2, BALL);
  if (stones) layFirst(state, from, count);
  return state;
}

/** How far the coast has been carved, in metres. */
const carved = ({ offset, world }: GameState): number => (offset + averageFace(world) - Z0) / ROWS_PER_METRE;

/** Where the face of each column is in the land, which does not slide. */
const facesOf = ({ offset, world }: GameState): number[] => Array.from({ length: NX }, (_, x) => faceRow(world, x) + offset);

const mean = (list: readonly number[]): number => list.reduce((sum, one) => sum + one, 0) / list.length;

/** On the beat before column `x`, `far` rows to each side of the middle: 17 is what the best swing does, 10 a moderate sea. */
function swing(sim: Sim, x: number, far: number, steps: number, each?: () => void): void {
  const { state } = sim;
  const { moon, resonance } = state;
  let toCoast = false;
  let turn = 0;
  for (let t = 0; t < steps; t++) {
    if (t >= turn) {
      toCoast = !toCoast;
      turn = t + resonance.slosh / 2;
    }
    sim.step({ held: true, moveX: x - moon.targetX, moveZ: 28 + (toCoast ? far : -far) - moon.targetZ }, []);
    each?.();
  }
}

// Beaches.

/** A beach is looked for in a stretch of so many columns, and so many rows before the cliff. */
const STRETCH = 12;
const ROWS = 10;
/** The share of that floor which stones cover in a dense beach. From about here on it shelters the cliff in a moderate sea. */
export const DENSE = 0.6;

/** The share of the floor before the cliff that stones cover, in the stretch that begins at each column. */
export function coverOf({ world, abrasives }: GameState): Float64Array {
  const { stones } = abrasives;
  const inColumn = new Float64Array(NX);
  for (let k = 0; k < stones.count; k++) {
    const x = Math.floor(stones.x[k]!);
    const out = faceRow(world, x) - stones.z[k]!;
    if (out >= 0 && out < ROWS) inColumn[x]! += (stones.size[k]! * stones.size[k]!) / (STRETCH * ROWS);
  }
  const cover = new Float64Array(NX - STRETCH + 1);
  for (let x = 0; x < cover.length; x++) for (let n = 0; n < STRETCH; n++) cover[x]! += inColumn[x + n]!;
  return cover;
}

const densest = (cover: Float64Array): number => cover.indexOf(Math.max(...cover));

/** A dense beach that has been seen. */
export interface Beach {
  /** Seconds into the game when it became dense, and how many it stayed so. */
  readonly at: number;
  readonly lasted: number;
  readonly most: number;
  /** Seconds in which it then went down to half of the most, or Infinity, and strong crests in a row at that time. */
  readonly stripped: number;
  readonly crests: number;
}

/** Follows one beach at a time: the densest there is, until it is half gone. */
class BeachWatch {
  readonly beaches: Beach[] = [];
  best = 0;
  private at = -1;
  private began = 0;
  private lasted = 0;
  private most = 0;
  private mostAt = 0;
  private crests = 0;

  /** Once a second. */
  look(state: GameState, seconds: number): void {
    const cover = coverOf(state);
    const here = densest(cover);
    this.best = Math.max(this.best, cover[here]!);
    if (this.at < 0) {
      if (cover[here]! < DENSE) return;
      this.at = here;
      this.began = this.mostAt = seconds;
      this.lasted = this.most = this.crests = 0;
    }
    // It may have moved a little.
    let now = 0;
    for (let x = Math.max(0, this.at - 3); x <= Math.min(cover.length - 1, this.at + 3); x++) now = Math.max(now, cover[x]!);
    if (now >= DENSE) this.lasted++;
    if (now > this.most) {
      this.most = now;
      this.mostAt = seconds;
      this.crests = 0;
    }
    this.crests = Math.max(this.crests, state.resonance.steps);
    if (now <= this.most / 2) this.end(seconds - this.mostAt);
  }

  end(stripped = Infinity): void {
    if (this.at < 0) return;
    this.beaches.push({ at: this.began, lasted: this.lasted, most: this.most, stripped, crests: this.crests });
    this.at = -1;
  }
}

/** Takes away the stones before the cliff in columns `from` to `to`, and everything about them. */
function clear({ world, abrasives }: GameState, from: number, to: number): void {
  const { stones } = abrasives;
  for (let k = stones.count - 1; k >= 0; k--) {
    const x = Math.floor(stones.x[k]!);
    if (x < from || x > to || faceRow(world, x) - stones.z[k]! > 2 * ROWS) continue;
    const last = --stones.count;
    for (const name of STONE_ARRAYS) {
      stones[name][k] = stones[name][last]!;
      stones[name][last] = 0;
    }
  }
}

/** The same moment played on twice, with the stones before the cliff there and without them. */
function twice<T>(state: GameState, from: number, to: number, play: (sim: Sim) => T): { with: T; without: T } {
  const [kept, bare] = [structuredClone(state), structuredClone(state)];
  clear(bare, from, to);
  const run = (one: GameState): T => {
    if (one.abrasives.ball.out === 1) toHand(one, one.abrasives.ball);
    return play(new Sim(NO_MORE, one));
  };
  return { with: run(kept), without: run(bare) };
}

/** Rows that the cliff behind a beach loses in 16 s of a moderate sea, with it and without it. */
export interface Shelter {
  readonly cover: number;
  readonly with: number;
  readonly without: number;
}
const SHELTER_SECONDS = 16;

function shelterOf(state: GameState): Shelter {
  const cover = coverOf(state);
  const at = densest(cover);
  const lost = twice(state, at - STRETCH, at + 2 * STRETCH, (sim) => {
    const before = facesOf(sim.state);
    swing(sim, at + STRETCH / 2, 10, SHELTER_SECONDS * TICKS_PER_SECOND);
    const after = facesOf(sim.state);
    return mean(after.slice(at, at + STRETCH).map((row, n) => row - before[at + n]!));
  });
  return { cover: cover[at]!, ...lost };
}

/** Random numbers from 0 to 1, the same for the same coast. */
function luck(coast: number): () => number {
  let seed = coast * 7919 + 17;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function put(state: GameState, x: number, z: number, size: number): void {
  const i = Math.floor(z) * NX + x;
  Object.assign(next, { x: x + 0.5, y: state.world.rock[i]! + state.world.sand[i]!, z, alongX: 0, alongZ: 0, up: 0, size, sand: 0, gold: 0 });
  addStone(state, kindOf(numbers, 'flint'));
}

export interface LaidBeach {
  /** Rows that the cliff loses, and the cover at the end. */
  readonly lost: number;
  readonly left: number;
}

/** A beach that covers `cover` of the floor before 40 columns of cliff in packed clay, and 16 s of swings by `far` rows. */
export function layBeach(coast: number, cover: number, far: number): LaidBeach {
  const middle = NX / 2;
  const state = begin(NO_MORE, 'clay', coast, false);
  toHand(state, state.abrasives.ball);
  const random = luck(coast);
  for (let room = cover * 40 * ROWS; room > 0 && state.abrasives.stones.count < numbers.most;) {
    const size = 1.2 + random();
    const x = Math.floor(middle - 20 + 40 * random());
    put(state, x, faceRow(state.world, x) - 0.5 - Math.floor(ROWS * random()), size);
    room -= size * size;
  }
  const before = facesOf(state);
  swing(new Sim(NO_MORE, state), middle, far, SHELTER_SECONDS * TICKS_PER_SECOND);
  const after = facesOf(state);
  const lost = mean(after.slice(middle - 15, middle + 15).map((row, n) => row - before[middle - 15 + n]!));
  return { lost, left: mean([...coverOf(state).slice(middle - 15, middle + 15 - STRETCH)]) };
}

// Coves.

/** A cove is at least so many rows deeper than the coast around it, evened out over a few columns. */
const DEEP = 3;
/** How far on each side of its deepest place it reaches, and from where to where the coast beside it is. */
const HALF = 5;
const BESIDE = { from: 11, to: 24 } as const;

/** Each number evened out with those up to `far` to each side. */
const evened = (list: readonly number[], far: number): number[] =>
  list.map((_, x) => mean(list.slice(Math.max(0, x - far), x + far + 1)));

/** What a cove and the coast beside it lose on the beat, in rows, in the first 10 s and in the 20 s after that. */
export interface Dig {
  readonly early: number;
  readonly earlyBeside: number;
  readonly late: number;
  readonly lateBeside: number;
}
export interface Cove {
  readonly at: number;
  readonly deep: number;
  readonly stones: number;
  readonly with: Dig;
  readonly without: Dig;
}

const besideOf = (faces: readonly number[], at: number): number =>
  mean(faces.filter((_, x) => Math.abs(x - at) >= BESIDE.from && Math.abs(x - at) <= BESIDE.to));
const insideOf = (faces: readonly number[], at: number): number => mean(faces.slice(at - HALF, at + HALF + 1));

function dig(sim: Sim, at: number): Dig {
  const { state } = sim;
  const marks = [facesOf(state)];
  for (const seconds of [10, 20]) {
    swing(sim, at, 17, seconds * TICKS_PER_SECOND);
    marks.push(facesOf(state));
  }
  const [start, early, late] = marks as [number[], number[], number[]];
  return {
    early: insideOf(early, at) - insideOf(start, at),
    earlyBeside: besideOf(early, at) - besideOf(start, at),
    late: insideOf(late, at) - insideOf(early, at),
    lateBeside: besideOf(late, at) - besideOf(early, at),
  };
}

/** Finds the cove with the most stones, if there is any with at least `least` of them, and plays it on with and without. */
export function coveOf(state: GameState, least: number): Cove | null {
  const faces = facesOf(state);
  const evenedOut = evened(faces, 3);
  const { stones } = state.abrasives;
  const near = new Float64Array(NX);
  for (let k = 0; k < stones.count; k++) {
    const x = Math.floor(stones.x[k]!);
    if (faces[x]! - state.offset - stones.z[k]! < ROWS) near[x]!++;
  }
  let best = { at: -1, deep: 0, stones: least - 1 };
  for (let at = BESIDE.to; at < NX - BESIDE.to; at++) {
    const deep = insideOf(evenedOut, at) - besideOf(evenedOut, at);
    if (deep < DEEP || evenedOut[at] !== Math.max(...evenedOut.slice(at - HALF, at + HALF + 1))) continue;
    const count = near.slice(at - HALF, at + HALF + 1).reduce((sum, one) => sum + one, 0);
    if (count > best.stones) best = { at, deep, stones: count };
  }
  if (best.at < 0) return null;
  return { ...best, ...twice(state, best.at - HALF - 3, best.at + HALF + 3, (sim) => dig(sim, best.at)) };
}

/**
 * A straight cliff with one hollow in it, so many rows deep, and `stones` flints spread evenly before all of it. It
 * is played on the beat. What the cove and the coast beside it lose.
 */
export function hollow(rock: Rock, coast: number, stones: number, deep = 9): Dig {
  const state = begin(NO_MORE, rock, coast, false);
  toHand(state, state.abrasives.ball);
  const { rock: ground, floor, sand, health, capTop, bed, water } = state.world;
  const at = NX / 2;
  for (let x = 0; x < NX; x++) {
    const face = Math.round(Z0 - 2 + deep * Math.exp(-((x - at) ** 2) / 98));
    for (let z = 40; z < 65; z++) {
      const i = z * NX + x;
      const low = z < face;
      if (low === (health[i] === 0 && capTop[i] === 0)) continue;
      ground[i] = low ? Math.max(floor[i]!, 9) : 33;
      health[i] = low ? 0 : 1;
      sand[i] = capTop[i] = 0;
      bed[i] = ground[i]!;
      water[i] = Math.max(0, 18 - ground[i]!);
    }
  }
  for (let k = 0; k < stones; k++) {
    const x = Math.floor(at - 30 + (60 * k) / stones);
    put(state, x, faceRow(state.world, x) - 2.5 - ((k * 7) % 9), 1.4 + (0.8 * ((k * 13) % 10)) / 10);
  }
  return dig(new Sim(NO_MORE, state), at);
}

// Games.

export interface PlayJob {
  readonly kind: 'play';
  readonly rock: Rock;
  readonly player: string;
  readonly coast: number;
  readonly seconds: number;
  /** What it also plays some moments on with and without. That takes longer than the game. */
  readonly probes?: readonly ('beaches' | 'coves')[];
  /** The moon has been left alone for long, so that the first long swing of a new game is over. */
  readonly waits?: boolean;
  /** Levels of upgrades besides those that the rock begins with. The ball is in the hand then. */
  readonly levels?: Readonly<Record<string, number>>;
}
export interface Play {
  readonly job: PlayJob;
  /** Metres carved in each minute, and in all. */
  readonly minutes: readonly number[];
  readonly pace: number;
  /** The share of the rock that stones broke, how uneven the coast was, and the farthest that a column got behind the average. */
  readonly struck: number;
  /** The health of rock that stones broke, and the flints that wore to sand and that went into the deep, each minute. */
  readonly broken: number;
  readonly worn: number;
  readonly lost: number;
  readonly uneven: number;
  readonly farthest: number;
  /** The strong crests in a row, on average, and the milliseconds that a step took. */
  readonly streak: number;
  readonly step: number;
  readonly best: number;
  readonly beaches: readonly Beach[];
  readonly shelters: readonly Shelter[];
  readonly coves: readonly Cove[];
}
/** An idle moon swings in earnest again a third of the way into its long rest. */
const WAITED = 170;

export function play(job: PlayJob): Play {
  const { rock, coast, seconds, probes = [] } = job;
  const state = begin(content, rock, coast);
  if (job.levels) {
    Object.assign(state.upgrades, job.levels);
    // It breaks rock as well, and only the stones are wanted.
    toHand(state, state.abrasives.ball);
  }
  if (job.waits) state.moon.idle = WAITED;
  const sim = new Sim(content, state);
  const player = new Player(content, PLAYERS.find(({ name }) => name === job.player)!, coast);
  const watch = new BeachWatch();
  const [minutes, shelters, coves]: [number[], Shelter[], Cove[]] = [[], [], []];
  const start = carved(state);
  let [last, streak, uneven, farthest, nanoseconds, sheltered] = [start, 0, 0, 0, 0n, -Infinity];
  let [worn, lost] = [0, 0];
  const FLINT = kindOf(content.abrasives, 'flint');
  const { news } = state.abrasives;
  for (let t = 1; t <= seconds * TICKS_PER_SECOND; t++) {
    const before = process.hrtime.bigint();
    sim.step(player.move(state), []);
    nanoseconds += process.hrtime.bigint() - before;
    streak += state.resonance.steps;
    for (let n = 0; n < news.ended; n++) {
      if (news.kind[n] !== FLINT) continue;
      if (news.why[n] === WORN) worn++;
      if (news.why[n] === TO_DEEP) lost++;
    }
    if (t % MINUTE === 0) {
      minutes.push(carved(state) - last);
      last = carved(state);
    }
    if (t % TICKS_PER_SECOND !== 0) continue;
    const now = t / TICKS_PER_SECOND;
    const faces = facesOf(state);
    const average = mean(faces);
    uneven += Math.sqrt(mean(faces.map((row) => (row - average) ** 2))) / seconds;
    farthest = Math.max(farthest, Math.max(...faces) - average);
    watch.look(state, now);
    if (probes.includes('beaches') && now >= sheltered + 60 && Math.max(...coverOf(state)) >= DENSE) {
      sheltered = now;
      shelters.push(shelterOf(state));
    }
    if (probes.includes('coves') && now % 90 === 45) {
      const cove = coveOf(state, 4);
      if (cove) coves.push(cove);
    }
  }
  watch.end();
  const pace = (carved(state) - start) / (seconds / 60);
  const each = 60 / seconds;
  return {
    job, minutes, pace, broken: state.abrasives.struck * each, worn: worn * each, lost: lost * each,
    struck: state.abrasives.struck / ((carved(state) - start) * ROWS_PER_METRE * NX),
    uneven, farthest, streak: streak / (seconds * TICKS_PER_SECOND), step: Number(nanoseconds) / 1e6 / (seconds * TICKS_PER_SECOND),
    best: watch.best, beaches: watch.beaches, shelters, coves,
  };
}

/** Hits of the iron ball in so many seconds on the beat: put before the cliff again and again, or left where it began. */
export function ballHits(rock: Rock, coast: number, placed: boolean, seconds: number): number {
  const state = begin(content, rock, coast);
  const sim = new Sim(content, state);
  const { ball } = state.abrasives;
  const places = [70, 120, 170];
  for (let t = 0; t < seconds; t += 5) {
    // The moon goes to another place every 30 s, and so does a player with the ball.
    const x = places[Math.floor(t / 30) % places.length]!;
    if (placed && (ball.out === 0 || Math.abs(ball.x - x) > 10 || faceRow(state.world, Math.floor(ball.x)) - ball.z > 12)) {
      if (ball.out === 1) toHand(state, ball);
      const face = Math.min(...Array.from({ length: numbers.ball.wide }, (__, n) => faceRow(state.world, x - 3 + n)));
      layBall(state, numbers.ball, x, face - 6);
    }
    swing(sim, x, 17, 5 * TICKS_PER_SECOND);
  }
  return ball.hits;
}
