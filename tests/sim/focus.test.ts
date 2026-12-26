import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { N, NX, ROWS_PER_METRE, SEA } from '../../src/sim/constants';
import { putDown } from '../../src/sim/placed';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';

// What two placed boulders with a gap do to the waves behind them: spec 6.2, "a focused beam". The same
// moon swings on the same coast with and without them, on rock that no wave wears, so that they are the
// only difference.

/** Coast, column in the middle of the gap, row of the boulders, metres carved, levels of Resonance. */
const PLACES = [
  { coast: 1, x: 120, z: 32, metres: 0, resonance: 0 },
  { coast: 2, x: 60, z: 38, metres: 0, resonance: 0 },
  { coast: 3, x: 180, z: 34, metres: 0, resonance: 3 },
  { coast: 4, x: 100, z: 30, metres: 200, resonance: 5 },
] as const;
type Place = (typeof PLACES)[number];
/** Rows behind the boulders in which the crest is measured, over the three columns in the middle. */
const BEHIND = [3, 9] as const;
const SWINGS = 7;
/** Swings before the waves are measured, for the bay to settle. */
const FIRST = 2;

/** The average height of a crest over the still sea at `x` behind the row of the boulders. */
function crest({ coast, x, z, metres, resonance }: Place, boulders: readonly number[], smooth = 0, middle: number = x): number {
  const state = createState(content, coast, metres * ROWS_PER_METRE);
  const { world, moon, placed } = state;
  world.health.fill(1e9);
  state.resonance.level = resonance;
  Object.assign(state.upgrades, { 'boulder.hold': 5, 'boulder.smooth': smooth });
  for (const column of boulders) {
    placed.hand++;
    expect(putDown(state, content.boulders, column, z)).toBe(true);
    expect([placed.x[placed.count - 1], placed.z[placed.count - 1]]).toEqual([column, z]);
  }
  moon.x = moon.targetX = x;
  const sim = new Sim(content, state);
  const peaks = new Float64Array(N);
  let sum = 0;
  let turn = 0;
  let toCoast = false;
  for (let half = 0; half < SWINGS * 2; ) {
    if (state.tick >= turn) {
      toCoast = !toCoast;
      turn = state.tick + state.resonance.slosh / 2;
      if (toCoast && half >= FIRST * 2) {
        for (let row = z + BEHIND[0]; row <= z + BEHIND[1]; row++) {
          for (let column = middle - 1; column <= middle + 1; column++) sum += peaks[row * NX + column]!;
        }
      }
      if (toCoast) peaks.fill(0);
      half++;
    }
    sim.step({ held: true, moveX: x - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
    for (let row = z + BEHIND[0]; row <= z + BEHIND[1]; row++) {
      for (let i = row * NX + middle - 1; i <= row * NX + middle + 1; i++) {
        if (world.water[i]! > 0.05) peaks[i] = Math.max(peaks[i]!, world.bed[i]! + world.water[i]! - SEA);
      }
    }
  }
  const swings = SWINGS - FIRST - 1;
  return sum / (swings * 3 * (BEHIND[1] - BEHIND[0] + 1));
}

const times = (share: number): string => `×${share.toFixed(2)}`;

describe('two boulders with a gap', () => {
  for (const place of PLACES) {
    const { coast, x, z, metres } = place;
    it(`raise the crest behind them by 20% or more: coast ${coast}, ${metres} m, column ${x}, row ${z}`, () => {
      const plain = crest(place, []);
      // Five columns between them.
      const two = crest(place, [x - 4, x + 4]) / plain;
      const left = crest(place, [x - 4]) / plain;
      const middle = crest(place, [x]) / plain;
      const touching = crest(place, [x - 1, x + 2]) / plain;
      const apart = crest(place, [x - 9, x + 9]) / plain;
      const some = crest(place, [x - 4, x + 4], 2) / plain;
      const smooth = crest(place, [x - 4, x + 4], 5) / plain;
      console.log(
        `coast ${coast}: crest ${plain.toFixed(1)}, two with a gap ${times(two)}, one at the side ${times(left)}, ` +
          `one in the middle ${times(middle)}, two that touch ${times(touching)}, two far apart ${times(apart)}, ` +
          `Smooth stone 2 ${times(some)}, 5 ${times(smooth)}`,
      );
      expect(two).toBeGreaterThanOrEqual(1.2);
      // It is the gap that does it.
      for (const share of [left, middle, touching, apart]) expect(Math.abs(share - 1)).toBeLessThan(0.06);
      expect(some).toBeGreaterThan(two + 0.01);
      expect(smooth).toBeGreaterThan(some + 0.01);
    }, 5 * 60_000);
  }

  it('make nothing out of nothing: the water in the beam is missing beside it', () => {
    const place = PLACES[0];
    const { x } = place;
    const beside = (side: number): number =>
      crest(place, [x - 4, x + 4], 0, x + side) / crest(place, [], 0, x + side);
    const [left, right] = [beside(-11), beside(11)];
    console.log(`eleven columns to each side: ${times(left)} and ${times(right)}`);
    expect((left + right) / 2).toBeLessThan(1);
  }, 5 * 60_000);
});
