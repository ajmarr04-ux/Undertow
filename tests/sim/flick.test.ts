import { describe, expect, it } from 'vitest';
import { content, screen, seas } from '../../src/content';
import { NX } from '../../src/sim/constants';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

const FREE = { held: false, moveX: 0, moveZ: 0 };

const start = (sea: number, levels: Record<string, number> = {}): { state: GameState; sim: Sim } => {
  const state = createState(seas[sea]!, 4);
  Object.assign(state.upgrades, levels);
  return { state, sim: new Sim(content, state) };
};

/** Draws the moon along the coast by `columns` a second, lets go, and returns how far her target then goes by itself. */
function glide(sea: number, columns: number, levels: Record<string, number> = {}, held = true): { columns: number; steps: number } {
  const { state, sim } = start(sea, levels);
  for (let t = 0; t < 30; t++) sim.step({ held: true, moveX: 40 - state.moon.targetX, moveZ: 0 }, []);
  for (let t = 0; t < 10; t++) sim.step({ held, moveX: columns / 60, moveZ: 0 }, []);
  const from = state.moon.targetX;
  let steps = 0;
  do {
    sim.step(FREE, []);
    steps++;
  } while (state.flick.speedX !== 0 && steps < 600);
  return { columns: state.moon.targetX - from, steps };
}

describe('Flick', () => {
  it('is there from the second sea on', () => {
    expect(glide(0, 150)).toEqual({ columns: 0, steps: 1 });
    expect(glide(1, 150).columns).toBeGreaterThan(20);
  });

  it('goes farther after a faster hand, and slows down by itself', () => {
    const slow = glide(1, 80);
    const fast = glide(1, 140);
    expect(slow.columns).toBeGreaterThan(10);
    expect(fast.columns).toBeGreaterThan(slow.columns * 1.3);
    expect(fast.steps).toBeLessThan(120);
  });

  it('is not for a slow hand, nor for the arrow keys', () => {
    expect(glide(1, content.moon.flick.least - 5).columns).toBe(0);
    expect(glide(1, screen.controls.keySpeed, {}, false).columns).toBe(0);
  });

  it('goes as far as `flick.reach` says', () => {
    const plain = glide(1, 90).columns;
    const long = glide(1, 90, { 'flick.glide': 3 }).columns;
    expect(long).toBeGreaterThan(plain * 1.2);
  });

  it('ends at once when the moon is taken again', () => {
    const { state, sim } = start(1);
    for (let t = 0; t < 10; t++) sim.step({ held: true, moveX: 2, moveZ: 0 }, []);
    sim.step(FREE, []);
    expect(state.flick.speedX).toBeGreaterThan(0);
    const { targetX } = state.moon;
    sim.step({ held: true, moveX: 0, moveZ: 0 }, []);
    expect([state.moon.targetX, state.flick.speedX]).toEqual([targetX, 0]);
  });

  it('holds a rhythm with two quick flicks for each swell, and hands off in between', () => {
    const { state, sim } = start(1, { 'moon.mass': 3 });
    state.resonance.level = 4;
    const { moon, resonance } = state;
    let touched = 0;
    let best = 0;
    let phase = 0;
    for (let t = 0; t < 60 * 60; t++) {
      phase += 1 / resonance.slosh;
      const into = (phase * 2 - Math.floor(phase * 2)) * (resonance.slosh / 2);
      const toCoast = Math.floor(phase * 2) % 2 === 0;
      // 7 steps of a hand that moves at 2 rows a step, and no hand for the rest of the half swing.
      const hand = into < 7;
      if (hand) touched++;
      // The hand goes a little faster from where she lags behind.
      const pull = (toCoast ? 42 - moon.targetZ : 12 - moon.targetZ) / 14;
      sim.step(hand ? { held: true, moveX: (NX / 2 - moon.targetX) * 0.1, moveZ: Math.max(-2.4, Math.min(2.4, pull)) } : FREE, []);
      best = Math.max(best, resonance.steps);
    }
    expect(touched / (60 * 60)).toBeLessThan(0.15);
    expect(best).toBeGreaterThanOrEqual(8);
    expect(state.multiplier).toBeGreaterThan(2);
    expect(state.memory.playing).toBe(false);
  });
});
