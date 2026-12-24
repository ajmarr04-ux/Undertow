import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Spray, GOLD, ROCK, SAND, WATER } from '../../src/render/spray';
import { NX } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

/** Plays on a fixed beat, with or without spray, and counts the kinds of cube seen. */
function play(seconds: number, withSpray: boolean): { state: GameState; seen: number[] } {
  const state = createState(content, 0);
  state.resonance.level = 2;
  const sim = new Sim(content, state);
  const spray = new Spray(view.spray, content.sand.value, state);
  const seen = [0, 0, 0, 0];
  for (let t = 0; t < seconds * 60; t++) {
    const row = Math.floor(t / 75) % 2 === 0 ? 45 : 11;
    sim.step({ held: true, moveX: 0, moveZ: row - state.moon.targetZ }, []);
    if (!withSpray) continue;
    spray.step(state, 75, 165);
    expect(spray.count).toBeLessThanOrEqual(view.spray.max);
    for (let k = 0; k < spray.count; k++) seen[spray.kinds[k]!]!++;
  }
  return { state, seen };
}

describe('spray', () => {
  it('never changes the game', () => {
    const { state, seen } = play(30, true);
    expect(hashState(state)).toBe(hashState(play(30, false).state));
    // Crests, slabs and sand in the deep all showed.
    for (const kind of [WATER, ROCK, SAND]) expect(seen[kind]).toBeGreaterThan(100);
  });

  it('drops grains in front of the block for sand that is banked, where it came from', () => {
    const state = createState(content, 0);
    const spray = new Spray(view.spray, content.sand.value, state);
    const edge = 3 * NX + 100;
    state.world.sand[edge] = 200;
    state.world.gold[edge] = 0.5;
    spray.step(state, 75, 165);
    expect(spray.count).toBe(0);
    state.world.sand[edge] = 0;
    state.sand += 200 * content.sand.value;
    spray.step(state, 75, 165);
    // Half a grain for each unit of sand.
    expect(Math.abs(spray.count - 100)).toBeLessThanOrEqual(1);
    for (let k = 0; k < spray.count; k++) {
      expect(Math.floor(spray.cubes[k * 7]!)).toBe(100);
      expect(spray.cubes[k * 7 + 2]).toBeLessThan(0);
    }
    const gold = spray.kinds.subarray(0, spray.count).filter((kind) => kind === GOLD).length;
    expect(gold).toBeGreaterThan(20);
    expect(gold).toBeLessThan(60);
    // All of them fall out of the picture.
    for (let t = 0; t < 180; t++) spray.step(state, 75, 165);
    expect(spray.count).toBe(0);
  });
});
