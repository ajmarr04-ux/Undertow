import { describe, expect, it } from 'vitest';
import { seas } from '../../src/content';
import { faceRow } from '../../src/sim/coast';
import { NX, SEA } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { withPull } from './ten-minutes';

// The steady swell of the second sea. It is water like all other, and nobody can take it for the rhythm of the moon.

const HOLD = { held: true, moveX: 0, moveZ: 0 };
const harbour = seas[1]!;
const { swell } = harbour;
const still = (from: Content): Content => ({ ...from, moon: withPull(0).moon });
const at = (x: number, z: number) => z * NX + x;
const heightAt = ({ world }: GameState, i: number) => world.bed[i]! + world.water[i]! - SEA;

/** A coast of the second sea with no moon, after the swell has come up. */
function calm(from: Content = harbour, seconds = 20): Sim {
  const numbers = still(from);
  const sim = new Sim(numbers, createState(numbers, 1, 20));
  sim.state.resonance.level = 5;
  for (let t = 0; t < seconds * 60; t++) sim.step(HOLD, []);
  return sim;
}

describe('the swell', () => {
  it('is in the second sea only', () => {
    expect(seas.map((sea) => sea.swell !== null)).toEqual([false, true, false]);
  });

  it('comes from the left: its crests pass one column after the other', () => {
    const sim = calm();
    const columns = [100, 110, 120, 130];
    const heights = columns.map(() => [] as number[]);
    const period = Math.round(swell!.period * 60);
    for (let t = 0; t < period; t++) {
      sim.step(HOLD, []);
      columns.forEach((x, k) => heights[k]!.push(heightAt(sim.state, at(x, 8))));
    }
    const crests = heights.map((list) => list.indexOf(Math.max(...list)));
    for (const list of heights) expect(Math.max(...list)).toBeGreaterThan(0.5);
    for (let k = 1; k < crests.length; k++) {
      // Ten columns are a quarter of the way from crest to crest.
      const later = (crests[k]! - crests[k - 1]! + period) % period;
      expect(later / period).toBeGreaterThan(0.15);
      expect(later / period).toBeLessThan(0.35);
    }
  });

  it('has all but died at the cliff, and earns no step, no beat and no sand by itself', () => {
    const sim = calm();
    let highest = 0;
    for (let t = 0; t < 60 * 60; t++) {
      expect(sim.step(HOLD, [])).toEqual([]);
      for (let x = 3; x < NX - 3; x += 3) {
        highest = Math.max(highest, heightAt(sim.state, at(x, faceRow(sim.state.world, x) - 1)));
      }
    }
    console.log(`highest at the cliff ${highest.toFixed(2)}, a strong crest is ${harbour.resonance.crest.height}`);
    expect(highest).toBeLessThan(harbour.resonance.crest.height / 5);
    expect(sim.state.resonance.steps).toBe(0);
    expect(sim.state.multiplier).toBe(1);
    expect(sim.state.sand).toBe(0);
  });

  it('carries what lies in its way, as all water does', () => {
    /** How much of some sand before the bar moves on in half a minute, after it has slid to where it lies still. */
    const moved = (from: Content): number => {
      const sim = calm({ ...harbour, swell: null }, 0);
      const { sand } = sim.state.world;
      for (let z = 14; z < 22; z++) for (let x = 100; x < 140; x++) sand[at(x, z)] = 1;
      for (let t = 0; t < 20 * 60; t++) sim.step(HOLD, []);
      const before = sand.slice();
      const more = new Sim(still(from), sim.state);
      for (let t = 0; t < 30 * 60; t++) more.step(HOLD, []);
      return sand.reduce((sum, v, i) => sum + Math.abs(v - before[i]!), 0) / 2 / (8 * 40);
    };
    const [without, withIt] = [moved({ ...harbour, swell: null }), moved(harbour)];
    console.log(`sand moved on: ${(withIt * 100).toFixed(0)}% with the swell, ${(without * 100).toFixed(0)}% without`);
    expect(without).toBeLessThan(0.01);
    expect(withIt).toBeGreaterThan(0.1);
  });

  it('follows from the step alone, so a game that is continued meets the same one', () => {
    const [first, second] = [calm(), calm()];
    expect(hashState(second.state)).toBe(hashState(first.state));
    // A new `Sim` on a state that has come so far.
    const again = new Sim(still(harbour), second.state);
    for (let t = 0; t < 300; t++) {
      first.step(HOLD, []);
      again.step(HOLD, []);
    }
    expect(hashState(again.state)).toBe(hashState(first.state));
  });
});
