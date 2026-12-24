import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { playOnBeat, stayer } from './players';

// Spec 7.1 lists the same moment, and allows 25% either way. The middle coast must keep to 5 to 12 s.
it('drops the first slab 5 to 12 s into on-beat play on 20 coasts', () => {
  const times = Array.from(
    { length: 20 },
    (_, seed) => playOnBeat(content, seed, 0, 40, stayer, true).firstSlab,
  );
  const inTime = times.filter((s) => s >= 5 && s <= 12).length;
  console.log(`first slab, ${inTime} of 20 in time: ${times.map((s) => s.toFixed(1)).join(' ')}`);
  for (const time of times) {
    expect(time).toBeGreaterThanOrEqual(5 * 0.75);
    expect(time).toBeLessThanOrEqual(12 * 1.25);
  }
  times.sort((a, b) => a - b);
  for (const middle of [times[9]!, times[10]!]) {
    expect(middle).toBeGreaterThanOrEqual(5);
    expect(middle).toBeLessThanOrEqual(12);
  }
});
