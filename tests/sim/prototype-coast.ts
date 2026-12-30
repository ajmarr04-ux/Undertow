import type { Content } from '../../src/sim/content';
import { content } from '../../src/content';
import { NX, Z0 } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import { createRandom, nextRandom } from '../../src/sim/random';
import type { Resonance } from '../../src/sim/resonance';
import type { GameState } from '../../src/sim/state';
import { runPrototype, WATER_LEVEL, type Edit } from './prototype';
import { bare } from '../save/before-stones';

/**
 * Our numbers with what spec 3.1 changed put back as it was in the prototype. Its rock gets harder
 * by 1/900 each row, which here takes one thin layer a row. They start at row `Z0` of the land, so
 * begin at least 10 rows in, where the whole cliff is past that row.
 */
export const asPrototype: Content = {
  ...content,
  land: {
    ...content.land,
    ore: { ...content.land.ore, vein: { ...content.land.ore.vein, sizeX: 8 } },
  },
  layers: {
    wander: { ...content.layers.wander, amount: 0 },
    ore: { front: 1, back: 1 },
    list: Array.from({ length: 250 }, (_, k) => ({
      id: `row ${k}`,
      metres: 0.5,
      hardness: 1 + (Z0 + k) / 900,
    })),
  },
  // It looked for the shore from here on. On our wide coast a headland can stand farther out than that.
  resonance: { ...content.resonance, crest: { ...content.resonance.crest, searchFrom: 14 } },
  // What sand and gold were worth there.
  sand: { ...content.sand, value: 0.2, goldValue: 0.2 },
  cliff: { ...content.cliff, undercut: { ...content.cliff.undercut, behind: 99 } },
  sleep: { ...content.sleep, enabled: false },
  // No rock there held stones, and none drifted in.
  abrasives: bare.abrasives,
};

const NAMES = {
  rock: 'rk', sand: 'sd', gold: 'gd', capBottom: 'cb', capTop: 'ct', capSpeed: 'cv', health: 'hp',
  ore: 'ore', bed: 'b', water: 'd', flowX: 'u', flowZ: 'w', energy: 'e', foam: 'foam',
} as const;
type Name = keyof typeof NAMES;

interface PrototypeCoast {
  readonly arrays: Record<Name, Float32Array>;
  readonly totals: { readonly sand: number; readonly gold: number; readonly off: number };
  readonly rng: Int32Array;
  /** Slabs of more than 8 columns that have fallen, which is when the prototype thumps. */
  thumps(): number;
  /** Its resonance, by our names. */
  beat(): Omit<Resonance, 'level'>;
  /** One whole step. It begins with a streak of `chain`, or with what the last step left. */
  step(input: MoonInput, chain: number | null): void;
}

const { maxSpeed } = content.water;
const EDITS: readonly Edit[] = [
  ...WATER_LEVEL,
  // The two random numbers that change the land. The others only throw spray.
  ['(.5 + Math.random()) / hardness', '(.5 + draw()) / hardness'],
  ['cv[i] = .5 + Math.random() * 2', 'cv[i] = .5 + draw() * 2'],
  // Our splash keeps to the speed limit at once. The prototype's went over it for one step.
  [
    'w[i] -= 22; w[i - NX] -= 26; w[i - 2 * NX] -= 18;',
    `const cap = (j, v) => { w[j] = Math.max(-${maxSpeed}, w[j] - v); }; cap(i, 22); cap(i - NX, 26); cap(i - 2 * NX, 18);`,
  ],
];

/**
 * The prototype's own step on a copy of `state`, which must have seed 0, because it knows no other
 * coast. The land slides one row at a time, as spec 3.1 says. The Resonance level is that of `state`.
 */
export function prototypeCoast(state: GameState): PrototypeCoast {
  if (state.seed !== 0) throw new Error('the prototype only has coast 0');
  const rng = createRandom();
  rng.set(state.rng);
  const start = runPrototype<
    (nx: number, old: GameState, rng: Int32Array, random: () => number) => PrototypeCoast
  >(
    '// ---------- drawing',
    `let draw, thumps = 0;
    const thump = () => { thumps++; }, setStage = () => {}, chime = () => {};
    return (nx, old, rng, random) => {
      draw = random;
      build();
      NX = nx; N = NX * NZ; S.off = old.offset; S.res = old.resonance.level;
      qx = new Float32Array(N); qz = new Float32Array(N);
      const L = old.world;
      floor = L.floor.slice();
      ${Object.entries(NAMES).map(([ours, its]) => `${its} = L.${ours}.slice();`).join(' ')}
      moon.x = moon.tx = NX / 2;
      return {
        arrays: { ${Object.entries(NAMES).map(([ours, its]) => `${ours}: ${its}`).join(', ')} },
        totals: S,
        rng,
        thumps: () => thumps,
        beat: () => ({ steps: beat.chain, slosh: beat.T, lastCrest: beat.last, peak: beat.peak, cresting: beat.up }),
        step(input, chain) {
          const dt = 1 / 60;
          moon.held = input.held;
          if (input.moveX || input.moveZ) { moon.tx += input.moveX; moon.tz += input.moveZ; moon.idle = 0; }
          if (chain !== null) beat.chain = chain;
          shiftWait = 0;
          frame++; stepMoon(dt); stepWater(dt); stepRhythm(); erode(dt); stepSand(dt); stepSlabs(dt); stepBeds(); slideCoast(); stepParts(dt);
        },
      };
    };`,
    EDITS,
  );
  return start(NX, state, rng, () => nextRandom(rng));
}
