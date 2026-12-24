import { NX } from '../../src/sim/constants';
import type { World } from '../../src/sim/state';
import { runPrototype } from './prototype';

/** What the prototype's resonance knows, by our names, and whether it has just played a note. */
export interface PrototypeBeat {
  readonly steps: number;
  readonly slosh: number;
  readonly lastCrest: number;
  readonly peak: number;
  readonly cresting: boolean;
  readonly note: boolean;
}

/** The prototype's resonance, unedited, reading our water at Resonance `level`. */
export function prototypeRhythm(
  world: World,
  level: number,
): (tick: number, moonX: number) => PrototypeBeat {
  return runPrototype<
    (nx: number, world: World, level: number) => (tick: number, moonX: number) => PrototypeBeat
  >(
    '// ---------- drawing',
    `let note = false;
    const chime = () => { note = true; };
    return (nx, world, level) => {
      build();
      NX = nx; N = NX * NZ; S.res = level;
      rk = world.rock; b = world.bed; d = world.water;
      return (tick, moonX) => {
        frame = tick; moon.x = moonX; note = false;
        stepRhythm();
        return { steps: beat.chain, slosh: beat.T, lastCrest: beat.last, peak: beat.peak, cresting: beat.up, note };
      };
    };`,
  )(NX, world, level);
}
