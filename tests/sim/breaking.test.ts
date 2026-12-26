import { describe, expect, it } from 'vitest';
import { content } from '../../src/content';
import { NX, SEA, Z0 } from '../../src/sim/constants';
import { growTo, plant, reefHeight, sandForHeight } from '../../src/sim/reefs';
import { Sim } from '../../src/sim/sim';
import { createState } from '../../src/sim/state';

// Spec 6.3 and its row in the table of 5.1: a reef raises the bed, so waves break earlier. A wave comes from
// the deep and breaks where its foam begins. The same moon swings on the same coast without a reef, with a seed
// that has not grown, and with a grown reef, on rock that no wave wears, so that the reef is the only
// difference. Nothing but the solver makes the foam: it has never heard of reefs.

const { reef } = content;

/** Coast, column and row of the reef, levels of Resonance and of the heavier moon. */
interface Place {
  readonly coast: number;
  readonly x: number;
  readonly z: number;
  readonly resonance: number;
  readonly mass: number;
}
/** In front of where the waves break by themselves. */
const PLACES: readonly Place[] = [
  { coast: 1, x: 120, z: 30, resonance: 0, mass: 0 },
  { coast: 2, x: 60, z: 36, resonance: 0, mass: 0 },
  { coast: 3, x: 180, z: 26, resonance: 3, mass: 5 },
  { coast: 4, x: 100, z: 32, resonance: 0, mass: 0 },
];
/** In strong seas, behind that. No reef can make a wave break earlier that is broken when it gets there. */
const BEHIND: readonly Place[] = [
  { coast: 2, x: 60, z: 42, resonance: 3, mass: 5 },
  { coast: 5, x: 150, z: 22, resonance: 3, mass: 6 },
];
const SWINGS = 9;
/** Swings before the waves are measured, for the bay to settle. */
const FIRST = 3;
/** So much foam is a wave that breaks, and not a ripple. Twice, so that it does not hang on one number. */
const BREAKS = [0.2, 0.3] as const;

interface Waves {
  /** The first row from the deep in which waves break, for each of `BREAKS`. That of the cliff when none do. */
  readonly rows: readonly number[];
  /** The highest foam over the place of the reef. */
  readonly over: number;
  readonly height: number;
  /** What the moon swings by. */
  readonly slosh: number;
}

/** The waves with a reef `height` high, or with none at 0. */
function waves({ coast, x, z, resonance, mass }: Place, height: number): Waves {
  const state = createState(content, coast);
  const { world, moon, reefs } = state;
  world.health.fill(1e9);
  state.resonance.level = resonance;
  state.upgrades['moon.mass'] = mass;
  const sim = new Sim(content, state);
  if (height > 0) {
    state.upgrades['reef.seed'] = 1;
    expect(plant(state, { ...reef, count: 1 }, x, z)).toBe(true);
    expect([reefs.x[0], reefs.z[0]]).toEqual([x, z]);
    growTo(state, reef, 0, sandForHeight(reef, height));
    // The bay begins at rest over it.
    for (let i = 0; i < Z0 * NX; i++) {
      world.bed[i] = world.rock[i]!;
      if (world.water[i]! > 0) world.water[i] = Math.max(0, SEA - world.rock[i]!);
    }
  }
  moon.x = moon.targetX = x;
  const rows = new Float64Array(Z0);
  const peaks = new Float64Array(Z0);
  let turn = 0;
  let toCoast = false;
  for (let half = 0; half < SWINGS * 2; ) {
    if (state.tick >= turn) {
      toCoast = !toCoast;
      turn = state.tick + state.resonance.slosh / 2;
      if (toCoast) {
        if (half >= FIRST * 2) peaks.forEach((peak, row) => (rows[row]! += peak / (SWINGS - FIRST - 1)));
        peaks.fill(0);
      }
      half++;
    }
    sim.step({ held: true, moveX: x - moon.targetX, moveZ: (toCoast ? 45 : 11) - moon.targetZ }, []);
    for (let row = 4; row < Z0; row++) {
      let foam = 0;
      for (let column = x - 2; column <= x + 2; column++) foam += world.foam[row * NX + column]! / 5;
      peaks[row] = Math.max(peaks[row]!, foam);
    }
  }
  return {
    rows: BREAKS.map((least) => {
      const first = rows.findIndex((foam) => foam > least);
      return first < 0 ? Z0 : first;
    }),
    over: Math.max(...rows.subarray(z - 2, z + 3)),
    height: reefs.count > 0 ? reefHeight(reef, reefs.sand[0]!) : 0,
    slosh: state.resonance.slosh,
  };
}

describe('a grown reef', () => {
  for (const place of PLACES) {
    const { coast, x, z, resonance } = place;
    it(`makes waves break earlier: coast ${coast}, column ${x}, row ${z}, Resonance ${resonance}`, () => {
      const [none, seed, grown] = [0, reef.seed, reef.high].map((height) => waves(place, height)) as [Waves, Waves, Waves];
      const tell = ({ rows, over }: Waves): string =>
        `breaks in rows ${rows.join(' and ')}, foam over the place ${over.toFixed(2)}`;
      console.log(`coast ${coast}, reef in row ${z}: none ${tell(none)}; seed ${tell(seed)}; grown ${tell(grown)}`);
      expect([seed.height, grown.height]).toEqual([expect.closeTo(reef.seed, 1), expect.closeTo(reef.high, 1)]);
      // The same swings in all three, to a part of a step, or the moon would make the difference.
      expect([seed.slosh, grown.slosh]).toEqual([expect.closeTo(none.slosh, 0), expect.closeTo(none.slosh, 0)]);
      for (const row of none.rows.slice(1)) expect(row).toBeGreaterThan(z);
      expect(grown.over).toBeGreaterThan(none.over * 1.3);
      BREAKS.forEach((least, k) => {
        expect(none.rows[k]! - grown.rows[k]!, `foam over ${least}`).toBeGreaterThanOrEqual(3);
        // A seed is no reef yet.
        expect(Math.abs(none.rows[k]! - seed.rows[k]!), `foam over ${least}`).toBeLessThanOrEqual(1);
      });
    }, 5 * 60_000);
  }

  it('breaks a wave again that has broken before it gets there', () => {
    for (const place of BEHIND) {
      const [none, grown] = [waves(place, 0), waves(place, reef.high)];
      console.log(`coast ${place.coast}, reef in row ${place.z}: foam over it ${none.over.toFixed(2)}, then ${grown.over.toFixed(2)}`);
      expect(none.rows[1]).toBeLessThan(place.z);
      expect(grown.over).toBeGreaterThan(none.over * 1.3);
    }
  }, 5 * 60_000);
});
