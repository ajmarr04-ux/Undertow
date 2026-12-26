import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { leaveBoulder } from '../../src/sim/boulders';
import { faceRow } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, SEA } from '../../src/sim/constants';
import type { Content, CrabsContent } from '../../src/sim/content';
import { isFloor } from '../../src/sim/crab-paths';
import {
  ARRIVES, CARRIES, CLIMBS, createLoosened, DIGS, GOES, LOOKS, POURS, PUSHES, stepCrabs,
} from '../../src/sim/crabs';
import { hashState } from '../../src/sim/hash';
import { stepSand } from '../../src/sim/sand';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { Bay } from '../../tools/bench/bays';

const FREE = { held: false, moveX: 0, moveZ: 0 };
const HOLD = { held: true, moveX: 0, moveZ: 0 };
const { crabs: numbers } = content;
const { value } = content.sand;

const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);

/** A coast that no wave wears, so that every grain of sand on it comes from crabs or from the test. */
const HARD: Content = {
  ...content,
  cliff: {
    ...content.cliff,
    undercut: { ...content.cliff.undercut, rate: 0 },
    shelf: { ...content.cliff.shelf, rate: 0 },
  },
};
const withCrabs = (base: Content, change: Partial<CrabsContent>): Content => ({
  ...base, crabs: { ...numbers, ...change },
});
const NO_BURROWS = { burrow: { ...numbers.burrow, lowest: 1e6 } };
/** Crabs that have only the sand on the floor. */
const ONLY_PUSH = withCrabs(HARD, NO_BURROWS);
/** Crabs that find no pile large enough, so they always dig. */
const NO_PILES = { pile: { ...numbers.pile, least: 1e9, enough: 1e9 } };
const ONLY_DIG = withCrabs(content, NO_PILES);

type Levels = Readonly<Record<string, number>>;

function start(content: Content, crabs: number, seed = 1, levels: Levels = {}): Sim {
  const state = createState(content, seed);
  Object.assign(state.upgrades, { 'crab.count': crabs, ...levels });
  return new Sim(content, state);
}

/** All sand there is: on the coast, on the backs of crabs, and delivered with no multiplier. */
const allSand = ({ world, crabs, sand }: GameState): number =>
  total(world.sand) + total(crabs.load) + sand / value;
const allGold = ({ world, crabs, gold }: GameState): number =>
  world.sand.reduce((sum, n, i) => sum + n * world.gold[i]!, 0) +
  crabs.load.reduce((sum, n, k) => sum + n * crabs.gold[k]!, 0) +
  gold / content.sand.goldValue;

/** Lays sand on the floor, `deep` in each column up to `half` from the middle. */
function layPile({ world }: GameState, x: number, z: number, half: number, deep: number): void {
  for (let row = z - half; row <= z + half; row++) {
    for (let i = at(x - half, row); i <= at(x + half, row); i++) {
      if (!isFloor(world, i)) continue;
      world.sand[i] = deep;
      world.gold[i] = 0.1;
    }
  }
}

/**
 * Crabs in a sea that stands still, so that nothing but they moves any sand. The moon is far away until
 * a test moves it.
 */
class StillSea {
  readonly state: GameState;
  private readonly tuning;
  private readonly loosened = createLoosened();
  constructor(base: Content, crabs: number, levels: Levels = {}, seed = 1) {
    this.state = createState(base, seed);
    this.tuning = createTuning(base);
    Object.assign(this.state.upgrades, { 'crab.count': crabs, ...levels });
    const { moon, world } = this.state;
    moon.x = -1000;
    world.water.forEach((_, i) => (world.water[i] = Math.max(0, SEA - world.rock[i]!)));
  }
  step(): void {
    this.state.tick++;
    this.tuning.follow(this.state);
    stepCrabs(this.state, this.tuning.numbers, this.loosened);
    stepSand(this.state, content.sand, undefined, this.loosened.ease);
  }
  play(seconds: number, each?: (t: number) => void): void {
    for (let t = 0; t < seconds * 60; t++) {
      this.step();
      each?.(t);
    }
  }
  /** Puts crab `k` there, on the ground and with nothing to do for `rest` steps. */
  place(k: number, x: number, z: number, rest = 0): void {
    const { crabs, world } = this.state;
    while (crabs.count <= k) this.step();
    [crabs.x[k], crabs.z[k]] = [x + 0.5, z + 0.5];
    crabs.y[k] = world.rock[at(x, z)]! + world.sand[at(x, z)]!;
    [crabs.doing[k], crabs.left[k], crabs.load[k], crabs.backup[k]] = [LOOKS, rest, 0, 0];
  }
  get delivered(): number {
    return this.state.sand / value;
  }
}

const columnOf = ({ crabs }: GameState, k: number): number => at(Math.floor(crabs.x[k]!), Math.floor(crabs.z[k]!));

describe('crabs on the sea floor', () => {
  it('push floor sand into the deep that would otherwise lie there, on several coasts', () => {
    for (const seed of [0, 1, 2]) {
      const run = (crabs: number) => {
        const sea = new StillSea(ONLY_PUSH, crabs, {}, seed);
        for (const x of [40, 90, 140, 190]) layPile(sea.state, x, 35, 4, 1);
        const [sand, gold] = [allSand(sea.state), allGold(sea.state)];
        sea.play(60);
        // Nothing is lost on the way, and nothing is made.
        expect(allSand(sea.state) / sand).toBeCloseTo(1, 4);
        expect(allGold(sea.state) / gold).toBeCloseTo(1, 3);
        return sea;
      };
      const [none, some] = [run(0), run(8)];
      console.log(`coast ${seed}, a minute of still sea: ${none.delivered.toFixed(0)} without, ${some.delivered.toFixed(0)} with 8 crabs`);
      expect(none.delivered).toBe(0);
      expect(some.delivered).toBeGreaterThan(200);
      // With the gold of the sand they pushed.
      expect(some.state.gold / content.sand.goldValue / some.delivered).toBeCloseTo(0.1, 3);
    }
  });

  it('add to what a coast earns by itself, on real coasts', () => {
    const earn = (crabs: number) =>
      [0, 1, 2].map((seed) => {
        const sim = start(content, crabs, seed);
        for (let t = 0; t < 75 * 60; t++) sim.step(FREE, []);
        return sim.state.sand;
      });
    const [none, all] = [earn(0), earn(numbers.most)];
    console.log(`alone for 75 seconds on coasts 0 to 2: ${none.map(Math.round)} sand without crabs, ` +
      `${all.map(Math.round)} with ${numbers.most}`);
    none.forEach((sand, k) => expect(all[k]).toBeGreaterThan(sand * 1.3));
  });

  it('move real sand along the bed, a load at a time', () => {
    const sea = new StillSea(ONLY_PUSH, 1);
    const { state } = sea;
    const { world, crabs } = state;
    layPile(state, 120, 30, 2, 1);
    sea.place(0, 120, 33);
    const before = world.sand.slice();
    let most = 0;
    sea.play(4, () => {
      expect(crabs.load[0]).toBe(0);
      if (crabs.doing[0] !== PUSHES || crabs.z[0]! > 20 || crabs.z[0]! < 10) return;
      let ahead = 0;
      for (let z = Math.floor(crabs.z[0]!) - 5; z <= crabs.z[0]!; z++) {
        for (let x = 114; x <= 126; x++) ahead += world.sand[at(x, z)]!;
      }
      most = Math.max(most, ahead);
    });
    // Where there was none before, it now lies in front of the crab, and the bed is as much higher.
    console.log(`in front of a crab in open floor: ${most.toFixed(1)} sand`);
    expect(before[at(120, 15)]).toBe(0);
    expect(most).toBeGreaterThan(numbers.load * 0.6);
    expect(most).toBeLessThan(numbers.load * 1.5);
    expect(sea.delivered).toBeGreaterThan(numbers.load * 0.5);
  });
});

describe('a crab chooses', () => {
  /** Where a crab in the middle goes when these piles lie there, by the number of the pile. */
  const chosen = (...piles: readonly (readonly [x: number, half: number])[]): number => {
    const sea = new StillSea(ONLY_PUSH, 1);
    for (const [x, half] of piles) layPile(sea.state, x, 30, half, 2);
    sea.place(0, 120, 30);
    sea.step();
    expect(sea.state.crabs.doing[0]).toBe(GOES);
    const goal = sea.state.crabs.goalX[0]!;
    return piles.findIndex(([x]) => Math.abs(goal - x) <= 5);
  };

  it('a large pile before a small one as near, on whichever side', () => {
    expect(chosen([100, 1], [140, 2])).toBe(1);
    expect(chosen([100, 2], [140, 1])).toBe(0);
  });

  it('a near pile before a far one as large, on whichever side', () => {
    expect(chosen([108, 2], [146, 2])).toBe(0);
    expect(chosen([94, 2], [132, 2])).toBe(1);
  });

  it('a pile that no other crab is after', () => {
    const sea = new StillSea(ONLY_PUSH, 4);
    const piles = [100, 113, 127, 140];
    for (const x of piles) layPile(sea.state, x, 30, 2, 2);
    sea.place(3, 120, 30);
    for (let k = 0; k < 4; k++) sea.place(k, 118 + k, 30);
    for (let t = 0; t < 8; t++) sea.step();
    const goals = [0, 1, 2, 3].map((k) => sea.state.crabs.goalX[k]!);
    const taken = goals.map((goal) => piles.findIndex((x) => Math.abs(goal - x) <= 5));
    expect(taken.sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('water and the moon', () => {
  it('not even the strongest swell moves a crab', () => {
    const path = (speed: number) => {
      const state = createState(HARD, 1);
      const { world, crabs } = state;
      const loosened = createLoosened();
      state.moon.x = -1000;
      world.water.fill(12);
      world.flowX.fill(speed);
      world.flowZ.fill(-speed);
      world.sand.fill(0);
      layPile(state, 120, 30, 3, 1);
      const steps: number[] = [];
      for (let t = 0; t < 1200; t++) {
        stepCrabs(state, { ...HARD, crabs: { ...numbers, count: 6 } }, loosened);
        for (let k = 0; k < 6; k++) steps.push(crabs.x[k]!, crabs.y[k]!, crabs.z[k]!, crabs.doing[k]!);
      }
      return steps;
    };
    expect(path(content.water.maxSpeed)).toEqual(path(0));

    // In a real storm, beside the moon, one that rests stays where it is.
    const sim = start(HARD, 1, 1, { 'moon.mass': 20 });
    const { state } = sim;
    const { crabs, moon, world } = state;
    state.resonance.level = 6;
    sim.step(HOLD, []);
    const x = 100;
    [crabs.x[0], crabs.z[0], crabs.y[0]] = [x + 0.5, 40.5, world.rock[at(x, 40)]!];
    [crabs.doing[0], crabs.left[0]] = [LOOKS, 1e6];
    let fastest = 0;
    let toCoast = false;
    let turnAt = 0;
    for (let t = 0; t < 60 * 60; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + state.resonance.slosh / 2;
      }
      sim.step({ held: true, moveX: x + 18 - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      const i = columnOf(state, 0);
      fastest = Math.max(fastest, Math.hypot(world.flowX[i]!, world.flowZ[i]!));
      expect([crabs.x[0], crabs.z[0]]).toEqual([x + 0.5, 40.5]);
    }
    console.log(`water over a crab that rests: up to ${fastest.toFixed(0)} a second`);
    // It swept them off at 16 before.
    expect(fastest).toBeGreaterThan(16);
  });

  it('a moon close by nudges a crab a little, outward, and one farther away does not', () => {
    const { speed, reach } = numbers.nudge;
    const widest = { 'moon.reach': content.upgrades.list.find(({ id }) => id === 'moon.reach')!.max };
    const nudged = (distance: number, seconds: number, levels: Levels = {}): number => {
      const sea = new StillSea(HARD, 1, levels);
      sea.place(0, 120, 30, 1e6);
      Object.assign(sea.state.moon, { x: 120.5 - distance, z: 30.5 });
      const { crabs } = sea.state;
      let last = crabs.x[0]!;
      sea.play(seconds, () => {
        // Slowly and never back, so it is not a throw.
        const step = crabs.x[0]! - last;
        expect(step).toBeGreaterThanOrEqual(0);
        expect(step).toBeLessThanOrEqual(speed / 60 + 1e-4);
        last = crabs.x[0]!;
      });
      return crabs.x[0]! - 120.5;
    };
    const [second, long] = [nudged(4, 1), nudged(4, 30)];
    console.log(`4 columns from the moon: ${second.toFixed(1)} columns aside in a second, ${long.toFixed(1)} in 30`);
    expect(second).toBeGreaterThan(1.5);
    expect(second).toBeLessThan(speed);
    // Out to the end of its reach, and no farther: about twice the ball that the player sees.
    expect(long + 4).toBeGreaterThan(reach * 0.9);
    expect(long + 4).toBeLessThanOrEqual(reach);
    expect(long + 4).toBeLessThan(10);
    expect(nudged(reach + 0.5, 30)).toBe(0);
    expect(nudged(0, 1)).toBeGreaterThan(1.5);
    // A moon that pulls the sea from farther away nudges no farther.
    const tuning = createTuning(content);
    const wide = createState(content, 1);
    Object.assign(wide.upgrades, widest);
    tuning.follow(wide);
    expect(tuning.numbers.moon.pull.radius).toBeGreaterThan(content.moon.pull.radius + 3);
    expect(nudged(4, 30, widest)).toBe(long);
    expect(nudged(reach + 0.5, 30, widest)).toBe(0);
  });

  it('a crab that walks past the ball is turned aside by a few columns', () => {
    const aside = (moonIsNear: boolean): number => {
      const sea = new StillSea(ONLY_PUSH, 1);
      const { crabs, moon } = sea.state;
      layPile(sea.state, 120, 8, 1, 2);
      sea.place(0, 120, 46);
      // The edge of the ball is right beside its way.
      if (moonIsNear) Object.assign(moon, { x: 120.5 - 4.5, z: 28 });
      let farthest = 0;
      sea.play(4, () => {
        farthest = Math.max(farthest, crabs.x[0]! - 120.5);
      });
      return farthest;
    };
    const [far, near] = [aside(false), aside(true)];
    console.log(`past the ball: ${near.toFixed(1)} columns aside, ${far.toFixed(1)} without the moon`);
    expect(near - far).toBeGreaterThan(1);
    expect(near - far).toBeLessThan(6);
  });

  it('a crab gets on with its work under a moon that swings over it all the time', () => {
    const brings = (swings: boolean): number => {
      const sea = new StillSea(ONLY_PUSH, 1);
      layPile(sea.state, 120, 35, 5, 2);
      sea.place(0, 120, 44);
      const { moon } = sea.state;
      sea.play(60, (t) => {
        if (swings) Object.assign(moon, { x: 120, z: 28 + 17 * Math.sin((t / 60) * 2.6) });
      });
      return sea.delivered;
    };
    const [calm, busy] = [brings(false), brings(true)];
    console.log(`one crab in a minute: ${calm.toFixed(0)} sand, ${busy.toFixed(0)} under a swinging moon`);
    expect(busy).toBeGreaterThan(calm * 0.4);
    expect(busy).toBeLessThan(calm);
  });

  it('it never nudges them into rock, off the map or into the deep', () => {
    for (const seed of [0, 3]) {
      const sea = new StillSea(HARD, 24, {}, seed);
      const { state } = sea;
      const { crabs, moon, world } = state;
      for (let x = 15; x < NX; x += 18) leaveBoulder(state, content, x, 20 + (x % 25));
      const wasOnFloor = new Uint8Array(24);
      let nudges = 0;
      sea.play(60, (t) => {
        // The moon keeps after one crab and then another.
        const k = Math.floor(t / 120) % 24;
        moon.x += Math.sign(crabs.x[k]! - moon.x) * Math.min(1, Math.abs(crabs.x[k]! - moon.x));
        moon.z += Math.sign(crabs.z[k]! + 3 - moon.z) * Math.min(1, Math.abs(crabs.z[k]! + 3 - moon.z));
        if (t === 0) moon.x = crabs.x[0]!;
        for (let n = 0; n < 24; n++) {
          const doing = crabs.doing[n]!;
          const onFloor = isFloor(world, columnOf(state, n));
          if (wasOnFloor[n] && [LOOKS, GOES, PUSHES].includes(doing)) expect(onFloor).toBe(true);
          wasOnFloor[n] = onFloor ? 1 : 0;
          expect(crabs.z[n]).toBeGreaterThanOrEqual(DEEP);
          expect(crabs.x[n]).toBeGreaterThanOrEqual(0);
          expect(crabs.x[n]).toBeLessThan(NX);
          if (Math.hypot(crabs.x[n]! - moon.x, crabs.z[n]! - moon.z) < numbers.nudge.reach) nudges++;
        }
      });
      console.log(`coast ${seed}: ${nudges} nudges`);
      expect(nudges).toBeGreaterThan(3000);
    }
  });
});

describe('the way around rock', () => {
  /** Builds a wall of cliff between two columns and rows. */
  const wall = ({ world }: GameState, x0: number, x1: number, z0: number, z1: number): void => {
    for (let z = z0; z <= z1; z++) world.rock.fill(CLIFF_TOP + 9, at(x0, z), at(x1, z) + 1);
  };
  /** What a crab at column 120, row 40 brings in within a minute, and whether it ever left the floor. */
  const work = (build: (state: GameState) => void) => {
    const sea = new StillSea(ONLY_PUSH, 1);
    const { state } = sea;
    sea.step();
    build(state);
    sea.place(0, 120, 40);
    let climbed = false;
    sea.play(60, () => (climbed ||= !isFloor(state.world, columnOf(state, 0))));
    return { brings: sea.delivered, climbed };
  };

  it('is found past walls, through a gap, out of a dead end and between fallen stones', () => {
    const cases: Record<string, (state: GameState) => void> = {
      wall: (state) => wall(state, 100, 140, 25, 26),
      gap: (state) => {
        wall(state, 0, NX - 1, 25, 26);
        for (let z = 25; z <= 26; z++) state.world.rock[at(131, z)] = state.world.floor[at(131, z)]!;
      },
      'dead end': (state) => {
        wall(state, 105, 135, 25, 26);
        wall(state, 105, 106, 25, 46);
        wall(state, 134, 135, 25, 46);
      },
      stones: (state) => {
        for (let x = 101; x < 140; x += 5) for (const z of [18, 24, 30]) leaveBoulder(state, content, x + (z % 4), z);
      },
    };
    for (const [name, build] of Object.entries(cases)) {
      const { brings, climbed } = work((state) => {
        build(state);
        layPile(state, 120, 36, 4, 2);
      });
      console.log(`${name}: ${brings.toFixed(0)} sand in a minute`);
      expect(brings, name).toBeGreaterThan(10);
      expect(climbed, name).toBe(false);
    }
  });

  it('leads over the rock when there is no other, so that no crab is ever stuck', () => {
    // Walled in with sand, walled in with none, and with a stone fallen on it.
    const ring = (state: GameState): void => {
      wall(state, 112, 128, 32, 33);
      wall(state, 112, 128, 47, 48);
      wall(state, 112, 113, 32, 48);
      wall(state, 127, 128, 32, 48);
    };
    const cases: Record<string, (state: GameState) => void> = {
      'walled in with sand': (state) => {
        ring(state);
        layPile(state, 120, 40, 3, 2);
      },
      'walled in': ring,
      'under a stone': (state) => leaveBoulder(state, content, 120, 40),
    };
    for (const [name, build] of Object.entries(cases)) {
      const { brings, climbed } = work((state) => {
        build(state);
        layPile(state, 120, 22, 3, 2);
      });
      expect(climbed, name).toBe(true);
      expect(brings, name).toBeGreaterThan(10);
    }
  });

  it('is found by every crab on a coast full of fallen stone, under a moon that never rests', () => {
    const sim = start(HARD, 24, 2, { 'moon.mass': 10 });
    const { state } = sim;
    const { crabs, moon } = state;
    state.resonance.level = 3;
    for (let x = 12; x < NX; x += 6) leaveBoulder(state, content, x, 24 + ((x * 7) % 22));
    expect(state.boulders.count).toBeGreaterThan(25);
    const begins = new Int32Array(24);
    const last = new Int32Array(24);
    let longest = 0;
    for (let t = 0; t < 80 * 60; t++) {
      const doing = crabs.doing.slice();
      sim.step({
        held: true, moveX: 120 + 90 * Math.sin(t / 900) - moon.targetX,
        moveZ: 28 + 17 * Math.sin(t / 25) - moon.targetZ,
      }, []);
      for (let k = 0; k < 24; k++) {
        const now = crabs.doing[k]!;
        if (now === doing[k] || (now !== PUSHES && now !== DIGS)) continue;
        longest = Math.max(longest, t - last[k]!);
        last[k] = t;
        begins[k]!++;
      }
    }
    console.log(`${state.boulders.count} stones: crabs began work ${Math.min(...begins)} to ${Math.max(...begins)} ` +
      `times in 80 s, at most ${(longest / 60).toFixed(0)} s apart`);
    expect(Math.min(...begins)).toBeGreaterThan(3);
    for (let k = 0; k < 24; k++) expect(80 * 60 - last[k]!).toBeLessThan(30 * 60);
    expect(longest).toBeLessThan(30 * 60);
  });
});

describe('the backup', () => {
  const PUSHING = [GOES, PUSHES];
  const DIGGING = [CLIMBS, DIGS, CARRIES, POURS];

  it('begins only when little sand is near, and ends when there is enough again', () => {
    const sea = new StillSea(HARD, 1);
    const { state } = sea;
    const { crabs, world } = state;
    const rock = world.rock.slice();
    layPile(state, 120, 30, 4, 1);
    sea.place(0, 120, 40);
    let dug = -1;
    for (let t = 0; t < 240 * 60 && dug < 0; t++) {
      sea.step();
      if (DIGGING.includes(crabs.doing[0]!)) dug = t;
      else if (crabs.doing[0] !== LOOKS) expect(PUSHING).toContain(crabs.doing[0]);
    }
    // First it pushed nearly all of it away.
    expect(dug).toBeGreaterThan(0);
    expect(world.rock).toEqual(rock);
    expect(sea.delivered).toBeGreaterThan(81 * 0.6);

    // It loosens rock and puts it down on the floor at the foot of the cliff.
    let downAt = -1;
    for (let t = 0; t < 30 * 60 && downAt < 0; t++) {
      sea.step();
      if (crabs.doing[0] === POURS) downAt = columnOf(state, 0);
    }
    expect(isFloor(world, downAt)).toBe(true);
    expect(faceRow(world, downAt % NX) - Math.floor(downAt / NX)).toBeLessThanOrEqual(3);
    expect(total(rock) - total(world.rock)).toBeGreaterThanOrEqual(numbers.load * 0.5);

    // Now there is plenty again.
    layPile(state, 120, 40, 4, 1);
    const before = sea.delivered;
    sea.play(25);
    expect(PUSHING.concat(LOOKS)).toContain(crabs.doing[0]);
    expect(crabs.backup[0]).toBe(0);
    expect(sea.delivered).toBeGreaterThan(before + numbers.load * 0.5);
  });

  it('does not flip to and fro: between the two limits a crab goes on with what it did', () => {
    const { least, enough } = numbers.pile;
    expect(enough).toBeGreaterThan(least * 2);
    const next = (sand: number, backup: number): number => {
      const sea = new StillSea(HARD, 1);
      sea.place(0, 120, 40);
      sea.state.world.sand[at(120, 36)] = sand;
      sea.state.crabs.backup[0] = backup;
      sea.step();
      return sea.state.crabs.doing[0]!;
    };
    const between = (least + enough) / 2;
    expect([next(between, 0), next(between, 1)]).toEqual([GOES, CLIMBS]);
    expect([next(least - 0.5, 0), next(least - 0.5, 1)]).toEqual([CLIMBS, CLIMBS]);
    expect([next(enough + 0.5, 0), next(enough + 0.5, 1)]).toEqual([GOES, GOES]);
  });

  it('leaves nothing on the back of a crab that goes back to pushing', () => {
    const sea = new StillSea(HARD, 1);
    const { crabs } = sea.state;
    layPile(sea.state, 120, 30, 3, 2);
    sea.place(0, 120, 34);
    [crabs.load[0], crabs.gold[0], crabs.backup[0]] = [2, 0.5, 1];
    const [sand, gold] = [allSand(sea.state), allGold(sea.state)];
    for (let t = 0; t < 120 && crabs.doing[0] !== PUSHES; t++) sea.step();
    expect([crabs.doing[0], crabs.load[0]]).toEqual([PUSHES, 0]);
    expect(allSand(sea.state)).toBeCloseTo(sand, 3);
    expect(allGold(sea.state)).toBeCloseTo(gold, 3);
  });

  it('gives a voxel of sand for a voxel of rock, and never more or less', () => {
    const sim = start(HARD, 24);
    const { state } = sim;
    const { world } = state;
    const all = () => total(world.rock) + allSand(state);
    const before = all();
    const rock = world.rock.slice();
    for (let t = 0; t < 90 * 60; t++) sim.step(FREE, []);
    expect(state.sand / value).toBeGreaterThan(100);
    expect(all() / before).toBeCloseTo(1, 5);
    let dug = 0;
    world.rock.forEach((height, i) => {
      if (height === rock[i]) return;
      dug += rock[i]! - height;
      // Whole voxels, from the top of the cliff, which stays cliff.
      expect(rock[i]! - height).toBe(Math.round(rock[i]! - height));
      expect(height).toBeGreaterThanOrEqual(SEA + numbers.burrow.lowest);
    });
    expect(dug).toBeGreaterThan(100);
  });
});

describe('what upgrades do for crabs', () => {
  /** Sand that 3 crabs push into the deep in a minute, with plenty of it on the floor. */
  const pushed = (levels: Levels): number => {
    const sea = new StillSea(ONLY_PUSH, 3, levels);
    for (const x of [60, 120, 208]) layPile(sea.state, x, 34, 7, 2);
    sea.play(60);
    return sea.delivered;
  };
  /** Sand that 3 crabs that only dig bring down to the floor in a minute. */
  const dug = (levels: Levels): number => {
    const sea = new StillSea(
      withCrabs(HARD, { ...NO_PILES, burrow: { ...numbers.burrow, mostSand: 1e9 } }), 3, levels,
    );
    sea.play(60);
    return total(sea.state.world.sand) + sea.delivered;
  };

  for (const [name, id, most, one] of [
    ['bigger claws', 'crab.carry', 8, 0.4], ['quick feet', 'crab.grip', 5, 0.2],
  ] as const) {
    for (const [what, brings] of [['pushing', pushed], ['digging', dug]] as const) {
      it(`${name} make ${what} bring in more`, () => {
        const [none, first, all] = [brings({}), brings({ [id]: 1 }), brings({ [id]: most })];
        console.log(`${name}, ${what}: ${none.toFixed(0)} sand a minute, ${first.toFixed(0)} with one ` +
          `level, ${all.toFixed(0)} with ${most}`);
        expect(none).toBeGreaterThan(50);
        // At least half of what the shop says, for the first level and for all of them.
        expect(first / none).toBeGreaterThan(1 + one / 2);
        expect(all / none).toBeGreaterThan(1 + (one * most) / 2);
      });
    }
  }

  it('surfing does nothing, and as many come as were bought', () => {
    const play = (levels: Levels) => {
      const sea = new StillSea(HARD, 3, levels);
      sea.play(20);
      return { ...sea.state, upgrades: {} };
    };
    expect(hashState(play({ 'crab.surf': 1 }))).toBe(hashState(play({})));
    const sim = start(content, 1000);
    sim.step(HOLD, []);
    expect(sim.state.crabs.count).toBe(24);
    expect([...sim.state.crabs.doing]).not.toContain(ARRIVES);
    // They begin on the floor.
    for (let k = 0; k < 24; k++) expect(isFloor(sim.state.world, columnOf(sim.state, k))).toBe(true);
  });
});

describe('crabs', () => {
  it('make sand around their burrows move 30% more easily', () => {
    /** How much of a heap goes in a step, with water of that speed over it. */
    const moved = (heap: number, speed: number, crabs: number): number => {
      const state = createState(HARD, 1);
      const { world } = state;
      const loosened = createLoosened();
      stepCrabs(state, withCrabs(HARD, { ...NO_PILES, count: 1 }), loosened);
      const x = state.crabs.burrowX[0]!;
      const i = at(x, faceRow(world, x) - 3);
      world.sand[i] = heap;
      world.flowZ[i] = speed;
      stepSand(state, content.sand, undefined, crabs ? loosened.ease : undefined);
      return heap - world.sand[i]!;
    };
    // Low enough to be moved by the water alone, and steep enough to slide in still water.
    for (const [heap, speed] of [[0.5, -10], [3, 0]] as const) {
      expect(moved(heap, speed, 0)).toBeGreaterThan(0);
      expect(moved(heap, speed, 1) / moved(heap, speed, 0)).toBeCloseTo(1.3, 3);
    }
    // And only there: with no crabs, sand is as it always was.
    const loosened = createLoosened();
    stepCrabs(createState(content, 1), content, loosened);
    expect([loosened.any, loosened.ease.every((ease) => ease === 1)]).toEqual([false, true]);
  });

  it('slide with the land, and find a new burrow when theirs has fallen', () => {
    const sim = start(ONLY_DIG, 24, 1, { 'moon.mass': 10, 'cliff.salt': 5 });
    const { state } = sim;
    const { crabs, moon, world } = state;
    state.resonance.level = 4;
    const { farthest } = numbers.burrow;
    /** Whether a burrow there is in whole cliff, 1 to `farthest` rows behind its edge as it is now. */
    const stands = (x: number, z: number): boolean => {
      const back = z - faceRow(world, x);
      return back >= 1 && back <= farthest &&
        world.rock[at(x, z)]! > CLIFF_TOP && world.capTop[at(x, z)] === 0;
    };
    const did = new Set<number>();
    const fallen = new Int32Array(24);
    let falls = 0;
    let slides = 0;
    let compared = 0;
    let toCoast = false;
    let turnAt = 0;
    for (let t = 0; t < 120 * 60; t++) {
      if (t >= turnAt) {
        toCoast = !toCoast;
        turnAt = t + state.resonance.slosh / 2;
      }
      const { offset } = state;
      const [doing, xs, zs] = [crabs.doing.slice(), crabs.burrowX.slice(), crabs.burrowZ.slice()];
      sim.step({ held: true, moveX: 0, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
      for (let k = 0; k < crabs.count; k++) {
        did.add(crabs.doing[k]!);
        // A burrow whose cliff has just come down is given up in the next step. The new one may fall too.
        const [x, z] = [crabs.burrowX[k]!, crabs.burrowZ[k]!];
        const same = x === xs[k] && z === zs[k]! - (state.offset - offset);
        fallen[k] = x < 0 || stands(x, z) ? 0 : same ? fallen[k]! + 1 : 1;
        if (fallen[k] === 1) falls++;
        expect(fallen[k]).toBeLessThanOrEqual(1);
      }
      if (state.offset === offset) continue;
      slides++;
      let same = 0;
      for (let k = 0; k < 24; k++) {
        if (xs[k]! < 0) continue;
        // It has another one only if it has just looked for work, or if this one has fallen.
        const looked = crabs.doing[k] !== doing[k] || doing[k] === LOOKS;
        if (looked || !stands(xs[k]!, Math.max(DEEP, zs[k]! - 1))) continue;
        expect([crabs.burrowX[k], crabs.burrowZ[k]]).toEqual([xs[k], Math.max(DEEP, zs[k]! - 1)]);
        same++;
      }
      if (same > 0) compared++;
    }
    for (const doing of [CLIMBS, DIGS, CARRIES, POURS]) expect(did).toContain(doing);

    // The sea takes the loose sand and calms down, and every crab looks for work again.
    world.sand.fill(0);
    const looked = new Set<number>();
    for (let t = 0; t < 24 * 60; t++) {
      const doing = crabs.doing.slice();
      const left = crabs.left.slice();
      sim.step(HOLD, []);
      if (t < 8 * 60) continue;
      for (let k = 0; k < 24; k++) {
        const now = crabs.doing[k];
        const again = now === LOOKS && crabs.left[k]! > left[k]!;
        if ((now === CLIMBS && doing[k] !== CLIMBS) || again) looked.add(k);
      }
    }
    const housed = Array.from({ length: 24 }, (_, k) => k).filter((k) => crabs.burrowX[k]! >= 0);
    console.log(`${slides} slides, burrows compared in ${compared}, ${falls} burrows fell, ` +
      `${housed.length} crabs have one after a calm`);
    expect(slides).toBeGreaterThan(20);
    expect(compared).toBeGreaterThan(20);
    expect(falls).toBeGreaterThan(0);
    expect(looked.size).toBe(24);
    // Every burrow is in rock, near the edge of the cliff as it is now.
    expect(housed.length).toBeGreaterThanOrEqual(18);
    for (const k of housed) {
      expect(stands(crabs.burrowX[k]!, crabs.burrowZ[k]!), `burrow ${k}`).toBe(true);
    }
  });

  it('do the same each time', () => {
    const play = () => {
      const sim = start(content, 24, 3, { 'moon.mass': 5 });
      for (let t = 0; t < 2400; t++) sim.step(FREE, []);
      return hashState(sim.state);
    };
    expect(play()).toBe(play());
  });

  it('cost less than 0.3 ms a step, all 24 of them', () => {
    // A second step of the crabs alone after each step of a busy bay. The median of the seconds, so
    // that neither the compiler nor another program counts.
    const bay = new Bay(1, true, true);
    const loosened = createLoosened();
    const { state } = bay.sim;
    const tuned = createTuning(content);
    for (let t = 0; t < 600; t++) bay.step();
    tuned.follow(state);
    const seconds: number[] = [];
    for (let s = 0; s < 30; s++) {
      let spent = 0;
      for (let t = 0; t < 60; t++) {
        bay.step();
        const before = performance.now();
        stepCrabs(state, tuned.numbers, loosened);
        spent += performance.now() - before;
      }
      seconds.push(spent / 60);
    }
    expect(state.crabs.count).toBe(24);
    const cost = seconds.sort((a, b) => a - b)[15]!;
    console.log(`24 crabs: ${cost.toFixed(3)} ms a step`);
    expect(cost).toBeLessThan(0.3);
  });
});
