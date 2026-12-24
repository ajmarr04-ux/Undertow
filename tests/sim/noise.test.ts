import { describe, expect, it } from 'vitest';
import { latticeHash, mixSeed } from '../../src/sim/noise';

describe('seeded noise', () => {
  it('leaves seed 0 as the prototype', () => {
    expect(mixSeed(0)).toBe(0);
  });

  it('gives nearby seeds values that are not shifted copies of each other', () => {
    for (const [a, b] of [[0, 1], [1, 2], [41, 42], [7, 8]] as const) {
      const buckets = new Array<number>(10).fill(0);
      for (let y = 0; y < 100; y++) {
        for (let x = 0; x < 100; x++) {
          const shift = latticeHash(mixSeed(b), x, y) - latticeHash(mixSeed(a), x, y) + 1;
          buckets[Math.floor((shift % 1) * 10)]!++;
        }
      }
      // An even spread is 1,000 each. A shifted copy would fall into one or two buckets.
      for (const count of buckets) expect(Math.abs(count - 1000)).toBeLessThan(250);
    }
  });
});
