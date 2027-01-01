import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX, SEA, Z0 } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import {
  createResonance, resetResonance, stepResonance, type Beat, type Resonance,
} from '../../src/sim/resonance';
import { Sim } from '../../src/sim/sim';
import { buildWorld, createState, type World } from '../../src/sim/state';
import { prototypeRhythm } from './prototype-rhythm';
import { randomInput } from './random-input';
import { withPull } from './ten-minutes';

const numbers = content.resonance;
/** The slosh time of a new coast before it is measured, in ticks. Kept, by asking at no other tick. */
const T = numbers.slosh.start;

function newResonance(level: number): Resonance {
  const resonance = createResonance();
  resetResonance(resonance, numbers);
  resonance.level = level;
  return resonance;
}

/** Lets the water in front of the whole coast stand `height` above `SEA`. */
function flood({ bed, water }: World, height: number): void {
  for (let i = (Z0 - 20) * NX; i < (Z0 + 10) * NX; i++) {
    water[i] = Math.max(0, SEA + height - bed[i]!);
  }
}

/** A coast where crests end at the ticks in `ends`. Returns what the streak did, and when. */
function hear(
  resonance: Resonance, ends: readonly number[], ticks: number, height = 5, { world } = createState(content, 1),
) {
  const seen: { tick: number; beat: Beat; steps: number }[] = [];
  for (let tick = 1; tick <= ticks; tick++) {
    flood(world, ends.some((end) => tick < end && tick >= end - 10) ? height : 0);
    // The ticks at which the slosh time is measured are left out, so that it stays what it is.
    if (tick % numbers.slosh.everyTicks === 1) continue;
    const beat = stepResonance(resonance, world, NX / 2, tick, numbers);
    if (beat) seen.push({ tick, beat, steps: resonance.steps });
  }
  return seen;
}

/** Ticks after `from` at which crests end that come `gaps` slosh times apart. */
function crests(from: number, gaps: readonly number[]): number[] {
  const ends = [from];
  // Even ticks are never the ones left out.
  for (const gap of gaps) ends.push(2 * Math.round((ends.at(-1)! + gap * T) / 2));
  return ends;
}

describe('the streak', () => {
  it('grows by a step for each strong crest 0.72 to 1.32 T after the last, up to 4 a level', () => {
    for (const level of [1, 2]) {
      const gaps = [0.74, 1.3, 1, 1, 1, 1, 1, 1, 1, 1];
      const ends = crests(200, gaps);
      const seen = hear(newResonance(level), ends, ends.at(-1)! + 5);
      expect(seen.map(({ tick }) => tick)).toEqual(ends);
      expect(seen[0]).toMatchObject({ beat: 'miss', steps: 0 });
      seen.slice(1).forEach(({ beat, steps }, k) => {
        expect(beat).toBe('hit');
        expect(steps).toBe(Math.min(4 * level, k + 1));
      });
    }
  });

  it('loses a step for a crest outside that window', () => {
    for (const gap of [0.55, 0.7, 1.34, 1.55]) {
      const ends = crests(200, [1, 1, 1, gap]);
      const seen = hear(newResonance(2), ends, ends.at(-1)! + 5);
      expect(seen.at(-1), `${gap} T`).toEqual({ tick: ends.at(-1), beat: 'miss', steps: 2 });
    }
  });

  it('does not count a second top of the same crest', () => {
    const ends = crests(200, [1, 1, 0.3, 0.7]);
    const seen = hear(newResonance(2), ends, ends.at(-1)! + 5);
    expect(seen.map(({ beat }) => beat)).toEqual(['miss', 'hit', 'hit', 'hit']);
  });

  it('fades by a step every half T, once none has come for 1.6 T', () => {
    const ends = crests(200, [1, 1, 1, 1]);
    const seen = hear(newResonance(2), ends, 1200).slice(5);
    expect(seen.map(({ beat, steps }) => [beat, steps])).toEqual([
      ['fade', 3], ['fade', 2], ['fade', 1], ['fade', 0],
    ]);
    const wait = seen[0]!.tick - ends.at(-1)!;
    expect(wait).toBeGreaterThan(1.6 * T);
    expect(wait).toBeLessThanOrEqual(2.1 * T + 1);
    for (let k = 1; k < 4; k++) expect(seen[k]!.tick - seen[k - 1]!.tick).toBe(T / 2);
  });

  it('takes no notice of crests that are not higher than 3.2', () => {
    expect(hear(newResonance(2), crests(200, [1, 1, 1]), 800, 3.1)).toEqual([]);
    expect(hear(newResonance(2), crests(200, [1, 1, 1]), 800, 3.3).length).toBeGreaterThan(3);
  });

  it('hears them also where a headland stands far out in the sea', () => {
    const state = createState(content, 1);
    const { rock, bed } = state.world;
    // As high as the cliff, and farther out than the 14 rows that the prototype looks at.
    for (let z = Z0 - 24; z < Z0; z++) {
      for (let x = 0; x < 12; x++) rock[z * NX + x] = bed[z * NX + x] = SEA + 4;
    }
    const seen = hear(newResonance(2), crests(200, [1, 1, 1]), 700, 5, state);
    expect(seen.map(({ beat }) => beat)).toEqual(['miss', 'hit', 'hit', 'hit']);
  });

  it('needs the upgrade', () => {
    const resonance = newResonance(0);
    const ends = crests(200, [1, 1, 1, 1, 1]);
    expect(hear(resonance, ends, 1200)).toEqual([]);
    expect(resonance.steps).toBe(0);
    expect(resonance.lastCrest).toBe(ends.at(-1));
  });
});

it('is the prototype step by step, on coasts it never had', () => {
  for (const [seed, level] of [[1, 0], [2, 1], [3, 2], [4, 6]] as const) {
    const sim = new Sim(content, createState(content, seed));
    const { world, moon } = sim.state;
    const input = randomInput(seed);
    const old = prototypeRhythm(world, level);
    const resonance = newResonance(level);
    const count = { hit: 0, miss: 0, fade: 0 };
    // Long enough for a streak to fade on each of them: in a minute one coast in four has none that does.
    for (let tick = 1; tick <= 7200; tick++) {
      // On the beat for a streak, then still while it fades, then anything.
      const part = tick % 1800;
      const row = part < 900 ? (Math.floor(tick / 72) % 2 ? 11 : 45) : moon.targetZ;
      const onBeat = { held: true, moveX: 0, moveZ: row - moon.targetZ };
      sim.step(part < 1200 ? onBeat : input(moon, tick), []);
      const before = resonance.steps;
      const beat = stepResonance(resonance, world, Math.round(moon.x), tick, content.resonance);
      const { note, ...was } = old(tick, moon.x);
      expect(resonance, `coast ${seed}, step ${tick}`).toEqual({ level, ...was });
      expect(beat === 'hit').toBe(note);
      if (resonance.steps < before) expect(['miss', 'fade']).toContain(beat);
      if (beat) count[beat]++;
    }
    if (level === 0) expect(count).toEqual({ hit: 0, miss: 0, fade: 0 });
    else for (const [name, times] of Object.entries(count)) expect(times, name).toBeGreaterThan(0);
  }
});

describe('in the game', () => {
  /** On the beat for 20 s, then hands still for 10 s. */
  function playRhythm(level: number) {
    const sim = new Sim(content, createState(content, 1));
    const { state } = sim;
    state.resonance.level = level;
    const seen: { type: string; steps: number }[] = [];
    let steps = 0;
    for (let t = 0; t < 1800; t++) {
      const z = t >= 1200 ? state.moon.targetZ : Math.floor(t / 72) % 2 ? 11 : 45;
      for (const event of sim.step({ held: true, moveX: 0, moveZ: z - state.moon.targetZ }, [])) {
        if (event.type !== 'hit' && event.type !== 'miss' && event.type !== 'fade') continue;
        seen.push({ ...event });
        const change = event.type === 'hit' ? 1 : -1;
        steps = Math.max(0, Math.min(4 * level, steps + change));
        expect(event.steps).toBe(steps);
      }
      // Each step is worth ×0.25, and no step comes or goes without an event.
      expect(state.multiplier).toBe(1 + 0.25 * steps);
    }
    return { state, seen };
  }

  it('sets the multiplier, with an event for each hit, miss and fade', () => {
    const { seen } = playRhythm(2);
    const types = new Set(seen.map(({ type }) => type));
    expect(types).toEqual(new Set(['hit', 'miss', 'fade']));
    expect(Math.max(...seen.map(({ steps }) => steps))).toBe(8);
  });

  it('stays at ×1 without the upgrade', () => {
    const { seen, state } = playRhythm(0);
    expect(seen).toEqual([]);
    expect(state.multiplier).toBe(1);
  });

  it('starts again with the coast', () => {
    const { state } = playRhythm(2);
    buildWorld(state, content, 5);
    expect(state.resonance).toEqual(newResonance(0));
    expect(state.multiplier).toBe(1);
  });
});

describe('reads the water, not the moon', () => {
  it('has no way to see the moon or the input', () => {
    // The compiler checks this line: a column, a tick and the water are all it takes.
    const takes: (r: Resonance, w: World, column: number, tick: number, c: typeof numbers) => Beat | null =
      stepResonance;
    expect(takes).toHaveLength(5);
    expect(Object.keys(createState(content, 1).world)).not.toContain('moon');
    const code = readFileSync(new URL('../../src/sim/resonance.ts', import.meta.url), 'utf8');
    const imports = [...code.matchAll(/from '(.+)'/g)].map(([, file]) => file);
    expect(imports.sort()).toEqual(['./constants', './content', './state']);
    expect(code).toContain("import type { World } from './state';");
    expect(code.replace(/\/\*[^]*?\*\/|\/\/.*/g, '')).not.toMatch(/moon|input/i);
  });

  it('hears the same in the same water, whatever the moon does', () => {
    // A moon without pull leaves the water alone, so the only crests are the ones made here.
    const play = (input: (tick: number, targetZ: number) => MoonInput) => {
      const sim = new Sim(withPull(0), createState(content, 1));
      const { state } = sim;
      state.resonance.level = 2;
      const heard: unknown[] = [];
      for (let t = 1; t <= 1500; t++) {
        if (t % 145 > 125) flood(state.world, 6);
        const events = sim.step(input(t, state.moon.targetZ), []);
        heard.push({ ...state.resonance }, events.map((event) => ({ ...event })));
      }
      return { heard, steps: state.resonance.steps };
    };
    const still = play(() => ({ held: true, moveX: 0, moveZ: 0 }));
    expect(still.steps).toBeGreaterThan(0);
    const wild = play((t) => ({ held: t % 3 === 0, moveX: 0, moveZ: 40 * Math.sin(t * 0.37) }));
    expect(wild.heard).toEqual(still.heard);
    const opposite = play((t, z) => ({ held: true, moveX: 0, moveZ: (t % 130 < 65 ? 55 : 5) - z }));
    expect(opposite.heard).toEqual(still.heard);
  });
});
