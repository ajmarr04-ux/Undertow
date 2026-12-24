import { describe, expect, it } from 'vitest';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';

function seeded(seed: number): Int32Array {
  const rng = createRandom();
  seedRandom(rng, seed);
  return rng;
}
const draw = (rng: Int32Array, n: number) => Array.from({ length: n }, () => nextRandom(rng));

describe('seeded random numbers', () => {
  it('repeat for the same seed and differ for another', () => {
    expect(draw(seeded(9), 100)).toEqual(draw(seeded(9), 100));
    expect(draw(seeded(9), 100)).not.toEqual(draw(seeded(10), 100));
    expect(draw(seeded(0xffffffff), 5)).toEqual(draw(seeded(0xffffffff), 5));
  });

  it('carry on from a copy of the state', () => {
    const rng = seeded(3);
    draw(rng, 17);
    const copy = rng.slice();
    expect(draw(copy, 50)).toEqual(draw(rng, 50));
  });

  it('are spread evenly over 0 to 1', () => {
    const buckets = new Array<number>(10).fill(0);
    for (const v of draw(seeded(1), 100_000)) {
      expect(v >= 0 && v < 1).toBe(true);
      buckets[Math.floor(v * 10)]!++;
    }
    for (const count of buckets) expect(Math.abs(count - 10_000)).toBeLessThan(500);
  });

  it('start differently for nearby seeds', () => {
    const first = Array.from({ length: 1000 }, (_, seed) => nextRandom(seeded(seed)));
    const mean = first.reduce((s, v) => s + v, 0) / first.length;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.05);
    expect(new Set(first).size).toBe(first.length);
  });
});
