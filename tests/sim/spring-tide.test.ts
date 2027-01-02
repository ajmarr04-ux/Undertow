import { describe, expect, it } from 'vitest';
import { TICKS_PER_SECOND, NX } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { isSpringTide } from '../../src/sim/second';
import { Sim } from '../../src/sim/sim';
import {
  bay, beat, circle, CLIFF_ROW, DEEP_ROW, harbour, highest, HOLD, mean, meet, numbers, PLACES, play, toward, type Played,
} from './second-coast';

describe('a spring tide', () => {
  it('raises crests by 30% to 50%', () => {
    const raised: number[] = [];
    const others: number[] = [];
    for (const [layer, rows] of PLACES) {
      for (const hand of [beat, meet]) {
        const here: number[] = [];
        const state = bay(true, 1, rows, layer);
        const sim = new Sim(harbour, state);
        const input = hand(state);
        let was = CLIFF_ROW;
        for (let t = 0; t < 32 * TICKS_PER_SECOND; t++) {
          sim.step(input(), []);
          const { targetZ } = state.moon;
          // The hand has just taken the moon to the deep. From here on the same swing is played twice, with her and without.
          if (t > 600 && was > 20 && targetZ < 20) {
            const swings = [true, false].map((there) => {
              const copy = structuredClone(state);
              const alone: Content = { ...harbour, second: { ...numbers, share: 0 } };
              const swing = new Sim(there ? harbour : alone, copy);
              const slosh = Math.round(copy.resonance.slosh);
              let height = 0;
              let spring = false;
              for (let k = 1; k < slosh + 12; k++) {
                const events = swing.step(toward(copy, NX / 2, k < slosh / 2 ? DEEP_ROW : CLIFF_ROW), []);
                if (k <= slosh / 2) continue;
                height = Math.max(height, highest(copy));
                spring ||= events.some(({ type }) => type === 'spring');
              }
              return { height, spring };
            });
            const more = swings[0]!.height / swings[1]!.height;
            if (swings[0]!.spring) here.push(more);
            else others.push(more);
          }
          was = targetZ;
        }
        raised.push(...here);
        console.log(`${layer}, ${hand.name}: ${here.length} spring tides, ${here.map((v) => `+${((v - 1) * 100).toFixed(0)}%`).join(' ')}`);
        expect(here.length).toBeGreaterThan(1);
      }
    }
    console.log(`on average +${((mean(raised) - 1) * 100).toFixed(0)}%, and in the other swings ${((mean(others) - 1) * 100).toFixed(0)}%`);
    expect(mean(raised)).toBeGreaterThan(1.3);
    expect(mean(raised)).toBeLessThan(1.5);
    expect(mean(others)).toBeLessThan(1.15);
  });

  it('comes only from both, within 12 columns, and the state says so', () => {
    expect(numbers.line.columns).toBe(12);
    const state = bay();
    const sim = new Sim(harbour, state);
    play(sim, meet(state), 10);
    let told = 0;
    for (let t = 0; t < 1800; t++) {
      const events = sim.step(meet(state)(), []);
      if (!events.some(({ type }) => type === 'spring')) continue;
      told++;
      expect(isSpringTide(state, numbers)).toBe(true);
      expect(state.resonance.lastCrest).toBe(state.tick);
    }
    expect(told).toBeGreaterThan(4);
    // With her circle far along the coast there is none, however well the player swings.
    sim.step(HOLD, [circle(30, 28, 12)]);
    play(sim, beat(state), 8);
    expect(play(sim, beat(state), 20)).toMatchObject({ springs: 0 });
    expect(isSpringTide(state, numbers)).toBe(false);
  });

  it('is a skill: who looks out for her meets her twice as often, and earns more', () => {
    const [chance, skill] = [beat, meet].map((hand) => {
      const state = bay(true, 1, 20, 'sandstone');
      return play(new Sim(harbour, state), hand(state), 60);
    }) as [Played, Played];
    console.log(`by chance ${chance.springs} a minute for ${chance.sand.toFixed(0)} sand, on purpose ${skill.springs} for ${skill.sand.toFixed(0)}`);
    expect(skill.springs).toBeGreaterThanOrEqual(1.6 * chance.springs);
    expect(skill.sand).toBeGreaterThan(1.05 * chance.sand);
    expect(chance.springs).toBeGreaterThan(1);
  });
});
