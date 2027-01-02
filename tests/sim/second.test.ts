import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX, TICKS_PER_SECOND } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { strengthOf } from '../../src/sim/moon';
import { aimPulls, createPulls, createSecond, orbitWithin } from '../../src/sim/second';
import { Sim, type SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { STANDS } from '../../src/sim/wall';
import { bay, beat, circle, harbour, highest, HOLD, numbers, PLACES, play, toward, type Played } from './second-coast';
import { atWall, nearFall, onBeat, wrongNumber } from './wall-coast';
import { randomInput } from './random-input';

const { orbit } = numbers;
const FREE = { held: false, moveX: 0, moveZ: 0 };

describe('the second moon', () => {
  it('is nowhere, and does nothing, until she is bought', () => {
    const state = bay(false);
    const sim = new Sim(harbour, state);
    for (let t = 0; t < 200; t++) for (const { type } of sim.step(HOLD, [circle(100, 30, 12)])) expect(type).not.toBe('orbited');
    expect(state.second).toEqual(createSecond());
    state.pearls = 250;
    sim.step(HOLD, [{ type: 'buy', id: 'second.moon' }]);
    expect([state.pearls, state.second.out]).toEqual([0, 1]);
  });

  it('is not there in the first sea, whatever a code says', () => {
    const state = createState(content, 1);
    state.upgrades['second.moon'] = 1;
    const sim = new Sim(content, state);
    for (let t = 0; t < 60; t++) sim.step(HOLD, []);
    expect(state.second).toEqual(createSecond());
  });

  it('comes up on a circle before the first moon, which works as it is, and runs round it at a steady pace', () => {
    const state = bay();
    Object.assign(state.moon, { x: 170, targetX: 170 });
    const sim = new Sim(harbour, state);
    sim.step(HOLD, []);
    const { second } = state;
    expect([second.orbitX, second.orbitZ, second.radius]).toEqual([170, orbit.start.z, orbit.start.radius]);
    let round = 0;
    let before = second.turn;
    const rounds: number[] = [];
    for (let t = 1; t < 1800; t++) {
      sim.step(HOLD, []);
      if (second.turn < before) {
        rounds.push((t - round) / state.resonance.slosh);
        round = t;
      }
      before = second.turn;
      expect(Math.hypot(second.x - 170, second.z - orbit.start.z)).toBeCloseTo(orbit.start.radius, 6);
    }
    expect(second.rise).toBe(1);
    expect(rounds.length).toBeGreaterThan(4);
    for (const beats of rounds.slice(1)) expect(Math.abs(beats - numbers.beats)).toBeLessThan(0.05);
    // No whole number of beats, or she would be a clock to swing by.
    expect(Math.abs(numbers.beats - Math.round(numbers.beats))).toBeGreaterThan(0.1);
  });

  it('runs on any circle that lies over the water, and on the nearest such one when asked for another', () => {
    const found = new Float64Array(3);
    const fits = (x: number, z: number, radius: number): void => {
      expect(radius).toBeGreaterThanOrEqual(orbit.least);
      expect(radius).toBeLessThanOrEqual(orbit.most);
      expect(Math.min(x, z, NX - x) - radius).toBeGreaterThanOrEqual(orbit.edge - 1e-9);
      expect(z + radius).toBeLessThanOrEqual(orbit.cliff + 1e-9);
    };
    for (const [x, z, radius] of [[-50, 20, 10], [900, 900, 900], [120, 0, 0], [120, 90, 18], [3, 3, -5], [237, 50, 15]] as const) {
      orbitWithin(orbit, x, z, radius, found);
      fits(found[0]!, found[1]!, found[2]!);
    }
    orbitWithin(orbit, 100, 26, 12, found);
    expect([...found]).toEqual([100, 26, 12]);

    const state = bay();
    const sim = new Sim(harbour, state);
    sim.step(HOLD, []);
    const { second } = state;
    for (const wrong of [circle(NaN, 30, 12), circle(100, Infinity, 12), circle(100, 30, NaN)]) {
      expect(sim.step(HOLD, [wrong]).some(({ type }) => type === 'orbited')).toBe(false);
    }
    expect(sim.step(HOLD, [circle(30, 90, 99)]).some(({ type }) => type === 'orbited')).toBe(true);
    // She goes there at her own pace, as no hand may throw the water with her.
    let steps = 0;
    for (; second.orbitX !== second.wantX && steps < 2000; steps++) {
      const { orbitX, orbitZ } = second;
      sim.step(HOLD, []);
      fits(second.orbitX, second.orbitZ, second.radius);
      expect(Math.hypot(second.orbitX - orbitX, second.orbitZ - orbitZ)).toBeLessThanOrEqual(orbit.speed / TICKS_PER_SECOND + 1e-9);
    }
    expect(steps).toBeGreaterThan(200);
    expect([second.orbitX, second.radius]).toEqual([30, orbit.most]);
  });

  it('moves the water by herself, in a low swell wherever her circle is', () => {
    const two = new Sim(harbour, bay());
    const one = new Sim(harbour, bay(false));
    const away = (state: GameState) => () => toward(state, 200, 6);
    for (const sim of [two, one]) {
      sim.step(HOLD, []);
      sim.step(HOLD, [circle(60, 30, 16)]);
      play(sim, away(sim.state), 12);
    }
    const heights: number[] = [];
    const without: number[] = [];
    for (let t = 0; t < 600; t++) {
      for (const [sim, list] of [[two, heights], [one, without]] as const) {
        sim.step(away(sim.state)(), []);
        list.push(highest(sim.state));
      }
    }
    console.log(`alone she raises ${Math.max(...heights).toFixed(1)} at the coast, and without her it is ${Math.max(...without).toFixed(1)}`);
    expect(Math.max(...heights)).toBeGreaterThan(Math.max(...without) + 2);
    expect(Math.max(...heights)).toBeLessThan(11);
  });

  it('plays the same each time', () => {
    const hashes = [0, 1].map(() => {
      const state = bay(true, 5);
      const sim = new Sim(harbour, state);
      const input = randomInput(5);
      for (let t = 0; t < 1200; t++) sim.step(input(state.moon, t), t === 300 ? [circle(90, 30, 11)] : []);
      expect(wrongNumber(state)).toBe('');
      return hashState(state);
    });
    expect(hashes[0]).toBe(hashes[1]);
  });
});

describe('the streak', () => {
  it('is never hers: a moon that rests earns none, wherever the circle is', () => {
    for (const [x, z, radius] of [[120, 28, 17], [60, 32, 18], [180, 42, 8], [25, 21, 18]] as const) {
      for (const [column, row] of [[20, 5], [x, 28]] as const) {
        const state = bay(true, 1, 240, 'slate', 6);
        Object.assign(state.upgrades, { 'res.ear': 4, 'second.mass': 5 });
        const sim = new Sim(harbour, state);
        sim.step(HOLD, []);
        sim.step(HOLD, [circle(x, z, radius)]);
        const { mostSteps, sand } = play(sim, () => toward(state, column, row), 25);
        // One crest now and then is no streak.
        expect(mostSteps, `circle ${x}, ${z}, ${radius}, moon at ${column}`).toBeLessThanOrEqual(1);
        expect(sand).toBeLessThan(60);
      }
    }
  });

  it('is as long with her as without for a player on the beat', () => {
    for (const [layer, rows] of PLACES) {
      const [one, two] = [false, true].map((own) => {
        const state = bay(own, 1, rows, layer);
        return play(new Sim(harbour, state), beat(state), 60);
      }) as [Played, Played];
      console.log(
        `${layer}: ×${one.multiplier.toFixed(2)} alone, ×${two.multiplier.toFixed(2)} with her, ` +
          `misses ${one.misses} and ${two.misses}, sand ${one.sand.toFixed(0)} and ${two.sand.toFixed(0)}`,
      );
      expect(two.multiplier).toBeGreaterThan(0.9 * one.multiplier);
      expect(two.sand).toBeGreaterThan(one.sand);
    }
  });

  it('is worth little to a player who swings half as often, though her water comes in between', () => {
    const [half, whole] = [2, 1].map((pace) => {
      const state = bay();
      return play(new Sim(harbour, state), beat(state, pace), 40);
    }) as [Played, Played];
    console.log(`half as often: ×${half.multiplier.toFixed(2)} and ${((half.sand / whole.sand) * 100).toFixed(0)}% of the sand`);
    expect(half.multiplier).toBeLessThan(0.7 * whole.multiplier);
    expect(half.sand).toBeLessThan(0.3 * whole.sand);
  });
});

describe('the wall', () => {
  it('does not fall to her, and does to the player with her there', () => {
    // She is there from the second sea on, whose wall is still to come. So this is the first one, with her there.
    const early: Content = { ...content, second: { ...numbers, sea: 0 } };
    const ready = (): GameState => {
      const state = atWall(3);
      state.upgrades['second.moon'] = 1;
      nearFall(state);
      return state;
    };
    const state = ready();
    const sim = new Sim(early, state);
    for (let t = 0; t < 40 * TICKS_PER_SECOND; t++) sim.step(HOLD, []);
    expect([state.second.out, state.crossing.stage]).toEqual([1, STANDS]);

    const played = ready();
    const mine = new Sim(early, played);
    const input = onBeat(played, 120);
    const kept: number[] = [];
    let arrived = false;
    for (let t = 0; t < 70 * TICKS_PER_SECOND && !arrived; t++) {
      arrived = mine.step(input(), t === 5 ? [circle(150, 30, 14)] : []).some(({ type }: SimEvent) => type === 'arrives');
      if (t === 6) kept.push(played.second.wantX, played.second.wantZ, played.second.wantRadius);
    }
    // She crosses with the player, and her circle is what it was.
    expect([arrived, played.sea, played.second.out]).toEqual([true, 1, 1]);
    expect([played.second.orbitX, played.second.orbitZ, played.second.radius]).toEqual(kept);
    expect(kept).toEqual([150, 30, 14]);
    expect(wrongNumber(played)).toBe('');
  });
});

describe('the other tools', () => {
  it('kelp stores while she runs and the player rests', () => {
    const state = bay();
    state.upgrades['kelp.patch'] = 1;
    const sim = new Sim(harbour, state);
    sim.step(HOLD, []);
    sim.step(HOLD, [{ type: 'plantKelp', x: 180, z: 42 }]);
    state.kelp.grown[0] = 1;
    play(sim, () => toward(state, 120, 6), 30);
    expect(state.kelp.charge[0]).toBe(1);
  });

  it('she keeps her circle while the first moon repeats a swing, and the streak holds', () => {
    const state = bay();
    state.upgrades['memory.unlock'] = 1;
    const sim = new Sim(harbour, state);
    play(sim, beat(state), 30);
    const { orbitX, orbitZ, radius } = state.second;
    const { multiplier, sand } = play(sim, () => FREE, 30);
    expect(state.memory.playing).toBe(true);
    expect([state.second.orbitX, state.second.orbitZ, state.second.radius]).toEqual([orbitX, orbitZ, radius]);
    expect(multiplier).toBeGreaterThan(1.5);
    expect(sand).toBeGreaterThan(100);
  });
});

/** The numbers as the levels in `state` make them. */
function tuned(state: GameState): Content {
  const tuning = createTuning(harbour);
  tuning.follow(state);
  return tuning.numbers;
}

describe('her pull', () => {
  const pulls = createPulls();
  const aim = (state: GameState, share?: number) => {
    const { second, moon } = tuned(state);
    aimPulls(state, share === undefined ? second : { ...second, share }, moon.pull, strengthOf(moon.pull, state.multiplier), pulls);
    return pulls;
  };

  it('is 55% of that of the first moon, and 9% more of it with each level of her weight', () => {
    expect(numbers.share).toBe(0.55);
    const state = createState(harbour, 1);
    Object.assign(state.upgrades, { 'second.moon': 1 });
    Object.assign(state.second, { out: 1, rise: 1 });
    for (const level of [0, 1, 5]) {
      state.upgrades['second.mass'] = level;
      aim(state);
      expect(pulls.second).toBeCloseTo(0.55 * (1 + 0.09 * level) * content.moon.pull.height, 6);
      expect(pulls.first).toBeCloseTo(content.moon.pull.height, 6);
    }
  });

  it('goes over to the first moon in line, and both together stay within what the bay bears', () => {
    const state = bay();
    Object.assign(state.second, { out: 1, rise: 1 });
    for (const multiplier of [1, 3, 7]) {
      state.multiplier = multiplier;
      state.second.joined = 0;
      const apart = { ...aim(state) };
      state.second.joined = 1;
      const joined = { ...aim(state) };
      expect(joined.second).toBe(0);
      expect(joined.first).toBeCloseTo(apart.first + apart.second, 9);
      expect(joined.first).toBeGreaterThan(apart.first);
    }
    Object.assign(state.upgrades, { 'moon.mass': 1000, 'second.mass': 1000 });
    state.multiplier = 1e9;
    expect(aim(state, 1e9).first).toBeLessThanOrEqual(numbers.safe.to);
  });
});
