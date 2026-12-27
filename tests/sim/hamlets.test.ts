import { describe, expect, it } from 'vitest';
import { content, seas } from '../../src/content';
import { CLIFF_TOP, LOOSE_END, NX, NZ, ROWS_PER_METRE, WATER_END, Z0 } from '../../src/sim/constants';
import { BOAT, BUILDING } from '../../src/sim/hamlet-plan';
import {
  buildingsOf, cliffTo, EMPTY, FALLEN, hangs, layoutOf, LEAVING, LIVED_IN, nameOf, NEVER, WITH_BELL, WITH_BOAT,
} from '../../src/sim/hamlets';
import { hashState } from '../../src/sim/hash';
import { groundAt } from '../../src/sim/land';
import { mixSeed } from '../../src/sim/noise';
import { Sim } from '../../src/sim/sim';
import { buildWorld, createState, type GameState } from '../../src/sim/state';
import { carveTo, frontOf, HOLD, seeOut, slideRow, slideTo } from './hamlet-coast';

const { hamlets: numbers, buildings: built } = content;
const ALL = [0, 1, 2, 3, 4] as const;
const SEEDS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

/** A coast on which hamlet `k` has just come as a whole. */
const arrived = (seed: number, k: number, front = 72): GameState => {
  const state = createState(content, seed, createState(content, seed).hamlets.row[k]! - 80);
  slideTo(state, k, front);
  return state;
};

const spotsOf = (state: GameState, k: number, kind: number): number[] => {
  const layout = layoutOf(state, content, k);
  return Array.from({ length: layout.count }, (_, n) => n).filter((n) => layout.kind[n] === kind);
};

describe('the hamlets of a coast', () => {
  it('are five in the first sea, over the whole length of it, and the same for the same seed', () => {
    const length = content.layers.list.reduce((sum, { metres }) => sum + metres * ROWS_PER_METRE, 0);
    const places = new Set<string>();
    for (const seed of SEEDS) {
      const { hamlets } = createState(content, seed);
      expect([...hamlets.stage.subarray(0, 6)]).toEqual([1, 1, 1, 1, 1, 0]);
      const rows = ALL.map((k) => hamlets.row[k]! - Z0);
      expect(rows[0]).toBeGreaterThan(NZ - Z0);
      expect(rows[4]! + 30).toBeLessThan(length);
      expect(rows[4]).toBeGreaterThan(length * 0.8);
      // One is always gone before the next comes into the picture.
      for (const k of [1, 2, 3, 4]) expect(rows[k]! - rows[k - 1]!).toBeGreaterThan(90);
      expect(createState(content, seed).hamlets).toEqual(hamlets);
      places.add(ALL.map((k) => `${hamlets.x[k]}/${hamlets.row[k]}`).join(' '));
    }
    expect(places.size).toBe(SEEDS.length);
    for (const sea of seas.slice(1)) expect([...createState(sea, 0).hamlets.stage]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('have 4 to 9 buildings on level ground, each more than the one before, and always somebody at home', () => {
    for (const seed of SEEDS) {
      const state = createState(content, seed);
      const counts = ALL.map((k) => spotsOf(state, k, BUILDING).length);
      // Now and then a slope takes the place of one. The first hamlet has at least 4 all the same.
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(4);
      expect(Math.max(...counts)).toBeLessThanOrEqual(9);
      expect(numbers.layouts.map(({ buildings }) => buildings.length)).toEqual([5, 6, 7, 8, 9]);
      expect(counts.reduce((sum, count) => sum + count, 0)).toBeGreaterThanOrEqual(34);
      const mixed = mixSeed(seed);
      for (const k of ALL) {
        const { row } = state.hamlets;
        const { x, z, wide, deep, style } = layoutOf(state, content, k);
        const taken = new Set<string>();
        for (const n of [...spotsOf(state, k, BUILDING), ...spotsOf(state, k, BOAT)]) {
          let [lowest, highest] = [Infinity, -Infinity];
          for (let r = z[n]!; r < z[n]! + deep[n]!; r++) {
            for (let c = x[n]!; c < x[n]! + wide[n]!; c++) {
              const ground = groundAt(content.land, mixed, c, row[k]! + r);
              [lowest, highest] = [Math.min(lowest, ground), Math.max(highest, ground)];
              expect(taken.has(`${c}/${r}`)).toBe(false);
              taken.add(`${c}/${r}`);
            }
          }
          expect(highest - lowest).toBeLessThanOrEqual(built.slack);
          // The bell counts from the edge of the ground, well before the first building.
          expect(z[n]).toBeGreaterThanOrEqual(6);
        }
        // When the last home has come, the first building is still where no sea gets to.
        const { first, homes: last } = layoutOf(state, content, k);
        expect(NZ - last + first).toBeGreaterThanOrEqual(LOOSE_END);
        const homes = spotsOf(state, k, BUILDING).filter((n) => (numbers.people[built.styles[style[n]!]!.id] ?? 0) > 0);
        expect(homes.length).toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('have more boats and more windows each time, and stone from the third one on', () => {
    const boats = numbers.layouts.map((layout) => layout.boats.length);
    expect(boats).toEqual([1, 2, 3, 4, 5]);
    const windows = numbers.layouts.map(({ buildings }) => buildings.filter(({ style }) => numbers.people[style]! > 0).length);
    expect(windows).toEqual([3, 4, 4, 5, 6]);
    expect(numbers.layouts.map(({ buildings }) => buildings.filter(({ style }) => style === 'store').length)).toEqual([0, 0, 1, 1, 1]);
  });

  it('come from inland row by row, and stand as planned, with smoke and light', () => {
    for (const k of ALL) {
      const state = createState(content, k, createState(content, k).hamlets.row[k]! - NZ - 4);
      expect(buildingsOf(state, content, k)).toBe(0);
      const planned = spotsOf(state, k, BUILDING);
      let before = 0;
      while (frontOf(state, k) > 66) {
        slideRow(state);
        const now = state.buildings.count;
        expect(now).toBeGreaterThanOrEqual(before);
        before = now;
      }
      expect(state.buildings.count).toBe(planned.length);
      const { x, z, wide } = layoutOf(state, content, k);
      const { buildings } = state;
      const standing = Array.from({ length: buildings.count }, (_, n) => `${buildings.x[n]}/${buildings.z[n]! - frontOf(state, k)}`);
      expect(standing.sort()).toEqual(planned.map((n) => `${x[n]}/${z[n]}`).sort());
      expect(planned.every((n) => x[n]! >= 0 && x[n]! + wide[n]! <= NX)).toBe(true);
      expect(state.hamlets.stage[k]).toBe(LIVED_IN);
      expect(buildings.home.subarray(0, buildings.count).some((home) => home === 1)).toBe(true);
    }
  });

  it('are the same on a coast that is built where they already are, but for those that the cliff is near to', () => {
    for (const k of ALL) {
      const slid = arrived(k, k);
      const there = createState(content, k, slid.offset);
      expect(there.hamlets.stage[k]).toBe(LIVED_IN);
      expect(there.buildings.count).toBe(slid.buildings.count);
      const near = createState(content, k, slid.offset + 12);
      expect([near.hamlets.stage[k], near.buildings.count]).toEqual([FALLEN, 0]);
      for (let n = 0; n < k; n++) expect(near.hamlets.stage[n]).toBe(FALLEN);
      // Nothing of the one before is left when a coast is built again in the same arrays.
      buildWorld(slid, content, k);
      expect(hashState(slid)).toBe(hashState(createState(content, k)));
    }
  });
});

describe('the bell', () => {
  it('rings when the cliff has come within 8 rows of the ground, from any side, and not before', () => {
    expect(numbers.rings).toBe(8);
    const state = arrived(3, 1);
    const sim = new Sim(content, state);
    const { left, right } = layoutOf(state, content, 1);
    const front = frontOf(state, 1);
    const heard = (): boolean => sim.step(HOLD, []).some(({ type }) => type === 'bell');
    // A cove whose last row of water is so many rows before the ground.
    const cove = (rows: number): void => carveTo(state, front - rows + 1, left + 10, left + 14);
    cove(9);
    expect(cliffTo(state, content, 1)).toBe(9);
    expect([heard(), state.hamlets.stage[1]]).toEqual([false, LIVED_IN]);
    cove(8);
    expect(cliffTo(state, content, 1)).toBe(8);
    expect([heard(), state.hamlets.stage[1]]).toEqual([true, LEAVING]);

    const beside = arrived(3, 1);
    const edge = right + numbers.aside;
    carveTo(beside, front + 5, edge + 9, edge + 12);
    expect(cliffTo(beside, content, 1)).toBe(9);
    carveTo(beside, front + 5, edge + 8, edge + 12);
    expect(cliffTo(beside, content, 1)).toBe(8);
    // Rock that hangs, or has worn thin, is no ground to wait on.
    const worn = arrived(3, 1);
    worn.world.health[(front - 6) * NX + left] = numbers.sound - 0.01;
    expect(cliffTo(worn, content, 1)).toBe(6);
    const hanging = arrived(3, 1);
    hanging.world.capTop[(front - 4) * NX + left] = 40;
    expect(cliffTo(hanging, content, 1)).toBe(4);
  });

  it('waits for the last home where a cove is there before the hamlet, so that everybody is seen leaving', () => {
    for (const k of ALL) {
      const state = createState(content, 6, createState(content, 6).hamlets.row[k]! - NZ - 2);
      const sim = new Sim(content, state);
      const { hamlets, buildings } = state;
      const { first, homes } = layoutOf(state, content, k);
      carveTo(state, WATER_END, hamlets.x[k]! - 20, hamlets.x[k]! + 20);
      while (frontOf(state, k) + homes > NZ) {
        expect([hamlets.stage[k], hamlets.lanterns.count]).toEqual([LIVED_IN, 0]);
        // As if somebody played there all the time.
        carveTo(state, WATER_END, hamlets.x[k]! - 20, hamlets.x[k]! + 20);
        slideRow(state);
        if (frontOf(state, k) + homes > NZ) sim.step(HOLD, []);
      }
      expect(cliffTo(state, content, k)).toBeLessThan(8);
      expect(frontOf(state, k) + first).toBeGreaterThan(WATER_END);
      const lit = buildings.home.subarray(0, buildings.count).filter((home) => home === 1).length;
      const homely = spotsOf(state, k, BUILDING).filter((n) =>
        (numbers.people[built.styles[layoutOf(state, content, k).style[n]!]!.id] ?? 0) > 0).length;
      expect(lit).toBe(homely);
      expect(sim.step(HOLD, []).some(({ type }) => type === 'bell')).toBe(true);
      expect(hamlets.lanterns.count).toBeGreaterThan(homely + 1);
    }
  });

  it('goes on in strokes until the last one takes it along', () => {
    const state = arrived(5, 0);
    const sim = new Sim(content, state);
    expect(hangs(state.hamlets, 0)).toBe(true);
    carveTo(state, frontOf(state, 0) - 7);
    const strokes: number[] = [];
    let gone = 0;
    for (let t = 1; state.hamlets.stage[0] !== EMPTY; t++) {
      for (const event of sim.step(HOLD, [])) {
        if (event.type === 'bell') strokes.push(t);
        if (event.type === 'left') expect(event.hamlet).toBe(0);
      }
      if (gone === 0 && !hangs(state.hamlets, 0)) gone = t;
    }
    expect(strokes.length).toBeGreaterThan(3);
    expect(strokes[0]).toBe(1);
    const every = numbers.bell.seconds * 60;
    for (let n = 1; n < strokes.length; n++) expect(strokes[n]! - strokes[n - 1]!).toBe(every);
    expect(strokes.at(-1)).toBeLessThan(gone);
    expect(gone).toBeLessThan(sim.state.tick);
  });
});

describe('the people', () => {
  it('leave their homes one by one, with their boats and at last the bell, and walk inland on whole ground', () => {
    for (const k of [0, 2, 4]) {
      const state = arrived(k + 1, k, 66);
      const sim = new Sim(content, state);
      const { buildings, hamlets, world } = state;
      const { lanterns } = hamlets;
      const lit = (): number => buildings.home.subarray(0, buildings.count).filter((home) => home === 1).length;
      const homes = lit();
      const people = Array.from({ length: buildings.count }, (_, n) =>
        buildings.home[n]! * (numbers.people[built.styles[buildings.style[n]!]!.id] ?? 0)).reduce((sum, n) => sum + n, 0);
      carveTo(state, frontOf(state, k) - 7);
      sim.step(HOLD, []);
      const kinds = [...lanterns.kind.subarray(0, lanterns.count)];
      const boats = spotsOf(state, k, BOAT).length;
      expect(kinds.filter((kind) => kind === WITH_BOAT).length).toBe(boats);
      expect(kinds.filter((kind) => kind === WITH_BELL).length).toBe(1);
      expect(kinds.length).toBe(people + boats + 1);
      expect(lit()).toBe(homes);
      const seen = new Set<number>([homes]);
      let walked = 0;
      for (let t = 0; hamlets.stage[k] === LEAVING; t++) {
        const before = Array.from(lanterns.z.subarray(0, lanterns.count));
        sim.step(HOLD, []);
        // A home has light for as long as somebody is in it, and nobody comes back to a dark one.
        expect(lit()).toBeLessThanOrEqual(Math.min(...seen));
        seen.add(lit());
        for (let n = 0; n < lanterns.count; n++) {
          if (lanterns.wait[n]! > 0) continue;
          walked++;
          const i = Math.floor(lanterns.z[n]!) * NX + Math.floor(lanterns.x[n]!);
          expect(world.rock[i]).toBeGreaterThan(CLIFF_TOP);
          expect([world.capTop[i], world.water[i], buildings.over[i]]).toEqual([0, 0, 0]);
          // Never back toward the sea. When another one has gone its number is not the same.
          if (before.length === lanterns.count) expect(lanterns.z[n]).toBeGreaterThanOrEqual(before[n]! - 1e-6);
        }
        expect(t).toBeLessThan(60 * 60);
      }
      expect(walked).toBeGreaterThan(100);
      expect(lit()).toBe(0);
      // One by one, and not all at the same time.
      expect(seen.size).toBeGreaterThanOrEqual(Math.min(homes + 1, 3));
      expect([lanterns.count, ...lanterns.z]).toEqual(Array(numbers.lanterns.most + 1).fill(0));
      expect(buildings.falling.every((steps) => steps === 0)).toBe(true);
    }
  });

  it('take their time while the cliff keeps away, and hurry when it comes on', () => {
    const secondsAt = (rows: number): number => {
      const state = arrived(2, 1, 66);
      const sim = new Sim(content, state);
      carveTo(state, frontOf(state, 1) - rows + 1);
      // It stays where it is.
      state.world.health.fill(1e9);
      let t = 0;
      while (state.hamlets.stage[1] !== EMPTY) {
        sim.step(HOLD, []);
        t++;
      }
      return t / 60;
    };
    const calm = secondsAt(8);
    const near = secondsAt(1);
    expect(calm).toBeGreaterThan(8);
    expect(calm).toBeLessThan(25);
    expect(near).toBeLessThan(calm / 2);
  });
});

describe('the names', () => {
  it('go on from one hamlet to the next, over all five', () => {
    const all = new Set<string>();
    for (const seed of SEEDS) {
      const { hamlets } = createState(content, seed);
      const first = nameOf(hamlets, numbers, 0);
      expect(first).toMatch(/^[A-Z][a-z]+$/);
      expect(ALL.map((k) => nameOf(hamlets, numbers, k))).toEqual([
        first, `New ${first}`, `Upper ${first}`, `High ${first}`, `Far ${first}`,
      ]);
      all.add(first);
    }
    expect(all.size).toBeGreaterThan(5);
    // Saltmarrow is one of them, and each fits on a small sign.
    expect(numbers.names.first).toContain('Salt');
    expect(numbers.names.last).toContain('marrow');
    for (const a of numbers.names.first) for (const b of numbers.names.last) expect(`Upper ${a}${b}`.length).toBeLessThanOrEqual(20);
  });

  it('begin with the first hamlet that there is, where a coast had gone past some before they were in the game', () => {
    const { hamlets } = createState(content, 0);
    const first = nameOf(hamlets, numbers, 0);
    hamlets.stage.set([NEVER, NEVER, LIVED_IN, LIVED_IN, LIVED_IN]);
    expect([2, 3, 4].map((k) => nameOf(hamlets, numbers, k))).toEqual([first, `New ${first}`, `Upper ${first}`]);
  });
});

it('sees all five hamlets come, leave and fall, one after another', () => {
  const state = createState(content, 4);
  const sim = new Sim(content, state);
  const told: string[] = [];
  for (const k of ALL) {
    seeOut(sim, k, (events) => {
      for (const event of events) if (event.type === 'left' || event.type === 'fallen') told.push(`${event.type} ${event.hamlet}`);
      // Whatever falls, nobody is there any more.
      const { buildings, hamlets } = state;
      if (buildings.falling.some((steps) => steps > 0)) expect(hamlets.lanterns.count).toBe(0);
    });
    expect(buildingsOf(state, content, k)).toBe(0);
  }
  expect(told).toEqual(ALL.flatMap((k) => [`left ${k}`, `fallen ${k}`]));
  expect([...state.hamlets.stage.subarray(0, 5)]).toEqual(Array(5).fill(FALLEN));
});
