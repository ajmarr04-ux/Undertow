import { describe, expect, it } from 'vitest';
import { content, idle, screen, seas } from '../../src/content';
import { newProgress, restoreGame } from '../../src/save/progress';
import { averageFace } from '../../src/sim/coast';
import { N, NX, SEA, WATER_END, Z0 } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { withHours } from '../../src/sim/idle';
import { strengthOf } from '../../src/sim/moon';
import { offersOf } from '../../src/sim/shop';
import { Sim } from '../../src/sim/sim';
import { buildWorld, createState, type GameState } from '../../src/sim/state';
import { createTuning } from '../../src/sim/tuning';
import { statOf } from '../../src/sim/upgrades';
import { playOnBeat, stayer } from './players';
import { withPull } from './ten-minutes';

// What the moon, resonance, cliff and sand upgrades change in a sim that runs. Where a row of the shop
// shows a number, the change is measured against that number.

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const NO_PULL = withPull(0);
const { list } = content.upgrades;
type Levels = Readonly<Record<string, number>>;

const at = (x: number, z: number): number => z * NX + x;
const total = (array: Float32Array): number => array.reduce((sum, v) => sum + v, 0);
const mostOf = (id: string): number => list.find((row) => row.id === id)!.max;

function setLevels(state: GameState, levels: Levels): void {
  for (const [id, level] of Object.entries(levels)) {
    if (id === 'res.level') state.resonance.level = level;
    else state.upgrades[id] = level;
  }
}

function start(levels: Levels, numbers: Content = content, seed = 1): Sim {
  const state = createState(numbers, seed);
  setLevels(state, levels);
  return new Sim(numbers, state);
}

/** The number the shop shows for a row with that level. */
function shown(id: string, level: number): number {
  const state = createState(content, 1);
  setLevels(state, { 'res.level': 1, [id]: level });
  state.sand = state.gold = 1e12;
  return offersOf(state, content.upgrades).find((offer) => offer.id === id)!.now;
}
/** The same as a factor, for a row that shows `+N%`. */
const factor = (id: string, level: number): number => 1 + shown(id, level) / 100;

describe('the moon', () => {
  /** How much higher the water stands right under a still moon and 14 columns beside it than far away. */
  function lift(levels: Levels): { under: number; beside: number } {
    const sim = start(levels);
    for (let t = 0; t < 900; t++) sim.step(HOLD, []);
    const { bed, water } = sim.state.world;
    const top = (x: number) => bed[at(x, 22)]! + water[at(x, 22)]!;
    const [middle, far] = [NX / 2, top(20)];
    return { under: top(middle) - far, beside: (top(middle - 14) + top(middle + 14)) / 2 - far };
  }

  it('that is heavier raises the water as much higher as the shop says', () => {
    const base = lift({}).under;
    for (const level of [1, 10, 20]) {
      expect(lift({ 'moon.mass': level }).under / base).toBeCloseTo(factor('moon.mass', level), 2);
    }
  });

  it('that is wider pulls as many columns further, and as high', () => {
    // The pull fades as exp(-(columns / radius)²).
    const radius = ({ under, beside }: ReturnType<typeof lift>) =>
      14 / Math.sqrt(Math.log(under / beside));
    const base = lift({});
    for (const level of [1, 3, 6]) {
      const wide = lift({ 'moon.reach': level });
      expect(Math.abs(radius(wide) - radius(base) - shown('moon.reach', level))).toBeLessThan(0.1);
      expect(wide.under / base.under).toBeCloseTo(1, 2);
    }
  });

  it('has a limit on its pull that no level goes past, and every level still adds something', () => {
    const { safe } = content.moon.pull;
    const state = createState(content, 1);
    const tuning = createTuning(content);
    const pull = (levels: Levels, multiplier: number) => {
      setLevels(state, { 'moon.mass': 0, ...levels });
      tuning.follow(state);
      const { pull: numbers } = tuning.numbers.moon;
      return numbers.height * strengthOf(numbers, multiplier);
    };
    for (const multiplier of [1, 3, 7]) {
      for (let level = 1; level <= mostOf('moon.mass'); level++) {
        const now = pull({ 'moon.mass': level }, multiplier);
        expect(now).toBeGreaterThan(pull({ 'moon.mass': level - 1 }, multiplier) + 0.03);
        expect(now).toBeLessThan(safe.to);
        // The number of the shop is exact until a streak takes the pull past the limit's start.
        const full = 6 * factor('moon.mass', level) * (1 + (multiplier - 1) * 0.1);
        if (full <= safe.from) expect(now).toBeCloseTo(full, 10);
      }
    }
    expect(pull({}, 7)).toBeCloseTo(6 * 1.6, 10);
    // More levels than there are, as a changed save can have.
    expect(pull({ 'moon.mass': 1000 }, 7)).toBe(pull({ 'moon.mass': 20 }, 7));
    expect(pull({ 'moon.mass': 1000 }, 1e9)).toBeLessThanOrEqual(safe.to);
  });
});

describe('sand', () => {
  /** Rock that nothing wears, so that only the sand that is laid out can be earned. */
  const LASTING: Content = {
    ...content,
    cliff: {
      ...content.cliff,
      undercut: { ...content.cliff.undercut, rate: 0 },
      shelf: { ...content.cliff.shelf, rate: 0 },
    },
  };

  /** Swings in front of a beach for 5 s. */
  function swing(levels: Levels, seed: number): GameState {
    const sim = start(levels, LASTING, seed);
    const { state } = sim;
    const { rock, sand, gold } = state.world;
    for (let i = at(0, 25); i < at(0, 45); i++) {
      if (Math.abs((i % NX) - NX / 2) > 20 || rock[i]! > SEA - 3) continue;
      sand[i] = 1;
      gold[i] = 0.1;
    }
    for (let t = 0; t < 300; t++) {
      const z = Math.floor(t / 68) % 2 ? 11 : 45;
      sim.step({ held: true, moveX: 0, moveZ: z - state.moon.targetZ }, []);
    }
    return state;
  }

  it('comes in faster with a stronger undertow, more with each level', () => {
    for (const seed of [1, 2]) {
      const earned = [0, 1, 2, 5, 10].map((level) => swing({ 'moon.grip': level }, seed).sand);
      for (let k = 1; k < earned.length; k++) {
        expect(earned[k]).toBeGreaterThan(earned[k - 1]! * 1.03);
      }
    }
  });

  it('is carried to the deep by the same water as much more as the shop says', () => {
    const carried = (level: number) => {
      const sim = start({ 'moon.grip': level }, NO_PULL);
      const { floor, rock, bed, water, sand, flowZ } = sim.state.world;
      // Level ground and little sand, so that none of it slides by itself.
      for (const ground of [floor, rock, bed]) ground.fill(SEA - 12, 0, at(0, 12));
      water.fill(12, 0, at(0, 12));
      sand.fill(0.3, at(0, 3), at(0, 8));
      flowZ.fill(-4, 0, at(0, 12));
      sim.step(HOLD, []);
      return sim.state.sand;
    };
    const base = carried(0);
    expect(base).toBeGreaterThan(0);
    for (const level of [1, 5, 10]) {
      expect(carried(level) / base).toBeCloseTo(factor('moon.grip', level), 3);
    }
  });

  it('holds as much more gold with the sieve as the shop says, and is the same sand', () => {
    const base = swing({}, 1);
    expect(base.gold).toBeGreaterThan(0);
    for (const level of [1, 8]) {
      const sieved = swing({ 'sand.sieve': level }, 1);
      expect(sieved.gold / base.gold).toBeCloseTo(factor('sand.sieve', level), 8);
      expect(sieved.sand).toBe(base.sand);
    }
  });
});

describe('resonance', () => {
  /** Lets the water in front of the whole coast stand `height` above `SEA`. */
  function flood({ bed, water }: GameState['world'], height: number): void {
    for (let i = at(0, Z0 - 20); i < at(0, Z0 + 10); i++) water[i] = Math.max(0, SEA + height - bed[i]!);
  }

  /**
   * A bay with no pull, where crests end `gaps` slosh times apart. Returns what the streak did, with the
   * time since the last crest in slosh times, for `after` slosh times after the last one or until the
   * streak begins to fade.
   */
  function hear(levels: Levels, gaps: readonly number[], after = 0.1) {
    const sim = start({ 'res.level': 1, ...levels }, NO_PULL);
    const { state } = sim;
    const seen: { beat: string; steps: number; gap: number; multiplier: number }[] = [];
    let last = 20;
    let k = 0;
    for (;;) {
      const { slosh } = state.resonance;
      const next = k <= gaps.length ? (k === 0 ? 20 : last + gaps[k - 1]! * slosh) : Infinity;
      const wait = next - state.tick - 1;
      flood(state.world, wait > 0 && wait <= 10 ? 6 : 0);
      for (const event of sim.step(HOLD, [])) {
        if (event.type !== 'hit' && event.type !== 'miss' && event.type !== 'fade') continue;
        const { multiplier, tick } = state;
        seen.push({ beat: event.type, steps: event.steps, gap: (tick - last) / slosh, multiplier });
      }
      if (wait <= 0) {
        last = state.tick;
        k++;
      }
      if (k > gaps.length && state.tick - last > after * slosh) return seen;
      if (seen.at(-1)?.beat === 'fade') return seen;
    }
  }
  const beats = (seen: ReturnType<typeof hear>) => seen.map(({ beat }) => beat);

  it('hears a crest further off the beat as in time, by as much as the shop says', () => {
    for (const level of [1, 4]) {
      const leeway = shown('res.ear', level) / 100;
      for (const [edge, out] of [[1.32, 1], [0.72, -1]] as const) {
        const inside = edge * (1 + out * (leeway - 0.015));
        const outside = edge * (1 + out * (leeway + 0.015));
        const heard = hear({ 'res.ear': level }, [1, inside]);
        expect(beats(heard), `level ${level}, ${inside} T`).toEqual(['miss', 'hit', 'hit']);
        expect(heard.at(-1)!.multiplier).toBe(1.5);
        expect(beats(hear({ 'res.ear': level }, [1, outside]))).toEqual(['miss', 'hit', 'miss']);
        // One level less, and the same crest breaks the streak.
        expect(beats(hear({ 'res.ear': level - 1 }, [1, inside]))).toEqual(['miss', 'hit', 'miss']);
      }
    }
  });

  it('keeps the streak longer after the last crest, by as much as the shop says', () => {
    // It fades on a beat of half a slosh time, so one streak alone shows only steps of that.
    const lasts = (level: number) => {
      const waits = Array.from({ length: 5 }, (_, k) => {
        const seen = hear({ 'res.echo': level }, [1, 0.8 + k * 0.1], 4);
        return seen.find(({ beat }) => beat === 'fade')!.gap;
      });
      return waits.reduce((sum, wait) => sum + wait, 0) / waits.length;
    };
    const base = lasts(0);
    for (const level of [1, 4]) {
      expect(Math.abs(lasts(level) - base - shown('res.echo', level))).toBeLessThan(0.1);
    }
  });

  it('is not broken by crests at half time with harmonics, and is held by two tempos', () => {
    const half = [1, 0.6, 0.6, 0.6, 0.6];
    expect(beats(hear({}, half))).toEqual(['miss', 'hit', 'miss', 'miss', 'miss', 'miss']);
    // Every other crest is on the beat, and those between do no harm.
    expect(beats(hear({ 'res.harmonic': 1 }, half))).toEqual(['miss', 'hit', 'hit', 'hit']);
    // Between the two tempos there is nothing to hold.
    expect(beats(hear({ 'res.harmonic': 1 }, [1, 0.69]))).toEqual(['miss', 'hit', 'miss']);
    // It is not for sale yet.
    expect(list.find(({ id }) => id === 'res.harmonic')!.shop).toBeUndefined();
  });
});

describe('the cliff', () => {
  /** A coast whose face is straight, at row `Z0`, of rock of layer 0. */
  function straightCoast(numbers: Content, levels: Levels, deep = 0): Sim {
    const state = createState(numbers, 1);
    setLevels(state, levels);
    const { rock, floor, health, rockType, bed, water, capTop, capBottom } = state.world;
    for (let i = 0; i < N; i++) {
      const isCliff = i >= at(0, Z0);
      rock[i] = isCliff ? 38 : floor[i]!;
      health[i] = isCliff ? 1 : 0;
      rockType[i] = 0;
      // The first `deep` rows of it hang.
      if (isCliff && i < at(0, Z0 + deep) && Math.abs((i % NX) - NX / 2) < 30) {
        capTop[i] = rock[i]!;
        capBottom[i] = SEA + 4;
        rock[i] = floor[i]!;
      }
      bed[i] = rock[i]!;
      water[i] = Math.max(0, SEA - bed[i]!);
    }
    return new Sim(numbers, state);
  }
  /** `content` with only one kind of rock. */
  const rockOf = (layer: Partial<Content['layers']['list'][number]>, pull = content): Content => ({
    ...pull,
    layers: { ...pull.layers, list: [{ ...pull.layers.list[0]!, ...layer }] },
  });

  describe('wear', () => {
    /** Health lost along the whole face in one step, under one wave. */
    function worn(hardness: number, level: number): number {
      const sim = straightCoast(rockOf({ hardness }, NO_PULL), { 'cliff.salt': level });
      const { flowZ, health } = sim.state.world;
      flowZ.fill(15, at(0, Z0 - 6), at(0, Z0));
      const before = total(health);
      sim.step(HOLD, []);
      return before - total(health);
    }

    it('is as many times as fast as the shop says, where the rock is hard enough', () => {
      const base = worn(1, 0);
      expect(base).toBeGreaterThan(0);
      for (const level of [1, 3, 5]) {
        expect(worn(1, level) / base / shown('cliff.salt', level)).toBeCloseTo(1, 1);
      }
      // The hardest rock of the game needs every level there is.
      const { hardness } = seas[2]!.layers.list.at(-1)!;
      const levels = [1, 10, 30, 39, 40];
      const each = levels.map((level) => worn(hardness, level));
      expect(each[3]! / each[2]!).toBeCloseTo(1.2 ** 9, 0);
      expect(each[4]! / each[3]!).toBeGreaterThan(1.15);
    });

    it('has a limit in soft rock, at 3.5 times that of new chalk', () => {
      const base = worn(1, 0);
      let last = worn(1, 5);
      for (const level of [6, 8, 10]) {
        const now = worn(1, level);
        expect(now).toBeGreaterThan(last);
        last = now;
      }
      expect(worn(1, 40) / base).toBeGreaterThan(3.4);
      expect(worn(1, 40) / base).toBeLessThan(3.51);
      expect(worn(1, 1000)).toBe(worn(1, 40));
    });

    it('brings the cliff down sooner', () => {
      const advance = (level: number) => {
        const sim = start({ 'cliff.salt': level });
        const { state } = sim;
        const from = averageFace(state.world);
        for (let t = 0; t < 1200; t++) {
          const z = Math.floor(t / 68) % 2 ? 11 : 45;
          sim.step({ held: true, moveX: 0, moveZ: z - state.moon.targetZ }, []);
        }
        return state.offset + averageFace(state.world) - from;
      };
      const [none, some, more] = [0, 3, 6].map(advance) as [number, number, number];
      expect(some).toBeGreaterThan(none * 1.3);
      expect(more).toBeGreaterThan(some * 1.2);
    });
  });

  describe('overhangs', () => {
    /** Whether any of an overhang of `deep` rows lets go within 2 s, with no wave near it. */
    function falls(level: number, deep: number, numbers = NO_PULL): boolean {
      const sim = straightCoast(numbers, { 'cliff.weight': level }, deep);
      for (let t = 0; t < 120; t++) {
        if (sim.step(HOLD, []).some(({ type }) => type === 'slab')) return true;
      }
      return false;
    }

    it('hang half a column further with each level before they fall', () => {
      // Without levels they hold 2 columns everywhere and 4.4 at most, whole columns only.
      for (const [level, holds, tooFar] of [[0, 2, 5], [2, 3, 6], [4, 4, 7], [5, 4, 7]] as const) {
        expect(shown('cliff.weight', level)).toBe(level / 2);
        expect(falls(level, holds), `level ${level}, ${holds} deep`).toBe(false);
        expect(falls(level, tooFar), `level ${level}, ${tooFar} deep`).toBe(true);
      }
      expect(falls(0, 4)).toBe(true);
    });

    it('hang as much further in ironstone, which hangs furthest', () => {
      const { hang } = content.cliff.slab;
      const most = { ...hang, base: hang.base + hang.vary, vary: 0 };
      const iron = rockOf(content.layers.list[3]!, {
        ...NO_PULL,
        cliff: { ...content.cliff, slab: { ...content.cliff.slab, hang: most } },
      });
      expect([falls(0, 6, iron), falls(0, 7, iron)]).toEqual([false, true]);
      // 1.5 times 4.4, and 2.5 more.
      expect([falls(5, 9, iron), falls(5, 10, iron)]).toEqual([false, true]);
    });

    it('bring down more at a time in play', () => {
      const size = (level: number) => {
        let columns = 0;
        let slabs = 0;
        for (const seed of [1, 2]) {
          const sim = start({ 'cliff.weight': level }, content, seed);
          const { moon } = sim.state;
          for (let t = 0; t < 1200; t++) {
            const z = Math.floor(t / 68) % 2 ? 11 : 45;
            for (const event of sim.step({ held: true, moveX: 0, moveZ: z - moon.targetZ }, [])) {
              if (event.type !== 'slab') continue;
              columns += event.columns;
              slabs++;
            }
          }
        }
        return columns / slabs;
      };
      const [none, most] = [size(0), size(5)];
      console.log(`columns in a slab: ${none.toFixed(1)}, with every level ${most.toFixed(1)}`);
      expect(most).toBeGreaterThan(none * 1.2);
    });
  });

  describe('splash', () => {
    /** Drops a slab into still water. Returns the push of the water, and its highest crest far out. */
    function splash(level: number): { push: number; crest: number } {
      const sim = straightCoast(NO_PULL, { 'cliff.splash': level }, 5);
      const { flowZ, water, bed } = sim.state.world;
      let push = 0;
      let crest = 0;
      for (let t = 0; t < 180; t++) {
        sim.step(HOLD, []);
        let now = 0;
        for (let i = 0; i < at(0, WATER_END); i++) now -= flowZ[i]! * water[i]!;
        push = Math.max(push, now);
        for (let i = at(0, Z0 - 35); i < at(0, Z0 - 34); i++) {
          crest = Math.max(crest, bed[i]! + water[i]! - SEA);
        }
      }
      return { push, crest };
    }

    it('throws more water with each level, and a higher wave far out', () => {
      const each = [0, 1, 2, 3, 4, 5].map(splash);
      const [none, most] = [each[0]!, each[5]!];
      console.log(`splash by level: ${each.map(({ push }) => (push / none.push).toFixed(2)).join(' ')}`);
      for (let k = 1; k < each.length; k++) {
        expect(each[k]!.push).toBeGreaterThan(each[k - 1]!.push * 1.05);
      }
      expect(most.crest).toBeGreaterThan(none.crest * 1.15);
    });

    it('of one falling column pushes the water as much more as the shop says', () => {
      const push = (level: number) => {
        const sim = straightCoast(NO_PULL, { 'cliff.splash': level });
        const { capTop, capBottom, capSpeed, rock, floor, bed, water, flowZ } = sim.state.world;
        const i = at(NX / 2, Z0 - 4);
        rock[i] = bed[i] = floor[i]!;
        [capBottom[i], capTop[i], capSpeed[i]] = [rock[i]! + 0.01, rock[i]! + 4, 5];
        sim.step(HOLD, []);
        let now = 0;
        for (let k = 0; k < at(0, WATER_END); k++) now -= flowZ[k]! * water[k]!;
        return now;
      };
      const base = push(0);
      expect(base).toBeGreaterThan(100);
      for (const level of [1, 3, 5]) {
        expect(push(level) / base).toBeCloseTo(factor('cliff.splash', level), 2);
      }
    });
  });
});

describe('the levels', () => {
  const SOME = { 'moon.mass': 5, 'moon.reach': 2, 'cliff.salt': 3, 'cliff.splash': 2, 'res.level': 2 };
  const play = (sim: Sim): number => {
    for (let t = 0; t < 400; t++) {
      const z = Math.floor(t / 68) % 2 ? 11 : 45;
      sim.step({ held: true, moveX: 0, moveZ: z - sim.state.moon.targetZ }, []);
    }
    return hashState(sim.state);
  };

  it('count from the next step on, wherever they come from', () => {
    const expected = play(start(SOME));
    const nothing = play(start({}));
    expect(expected).not.toBe(nothing);
    // A sim that has played with other levels, and is then given these.
    const sim = start({ 'moon.mass': 20, 'cliff.weight': 5 });
    play(sim);
    buildWorld(sim.state, content, 1);
    expect(play(sim)).toBe(nothing);
    const progress = { ...newProgress(1), upgrades: SOME };
    restoreGame(sim.state, seas, progress, null, screen.start.maxResonance);
    expect(play(sim)).toBe(expected);
  });

  it('leave every number as it is with nothing bought', () => {
    const tuning = createTuning(content);
    const state = createState(content, 1);
    tuning.follow(state);
    expect(tuning.numbers).toEqual(content);
    state.upgrades['moon.mass'] = 1;
    tuning.follow(state);
    expect(tuning.numbers).not.toEqual(content);
    state.upgrades['moon.mass'] = 0;
    tuning.follow(state);
    expect(tuning.numbers).toEqual(content);
  });

  it('of every row in the shop change a number of the sim, or the hours away that are paid for', () => {
    const state = createState(content, 1);
    const tuning = createTuning(content);
    for (const { id, shop } of list) {
      if (!shop || id === 'res.level') continue;
      state.upgrades[id] = 1;
      tuning.follow(state);
      // Night tide works while nobody plays, so no step of the sim can know of it.
      if (id === 'memory.sleep') {
        expect(withHours(idle, statOf(state, content.upgrades, 'memory.hours')).hours).toBeGreaterThan(idle.hours);
      } else expect(tuning.numbers, id).not.toEqual(content);
      state.upgrades[id] = 0;
    }
  });

  it('of resonance let the rhythm build up further, and earn more', () => {
    const [one, three] = [1, 3].map((level) => playOnBeat(content, 1, level, 40, stayer));
    expect(three!.multiplier).toBeGreaterThan(one!.multiplier * 1.2);
    expect(three!.sand).toBeGreaterThan(one!.sand);
  });
});
