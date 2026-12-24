import { NX } from '../../src/sim/constants';
import type { GameState } from '../../src/sim/state';
import { runPrototype } from './prototype';

/**
 * The prototype's resonance, unedited, reading our water. Call it after every step: it sets the
 * multiplier for the next one. It stands in until session 1.5 brings resonance to the game.
 */
export function prototypeRhythm(state: GameState, level: number): () => number {
  const listen = runPrototype<
    (nx: number, now: GameState, level: number) => (tick: number, moonX: number) => { multiplier: number; slosh: number }
  >(
    '// ---------- drawing',
    `const chime = () => {};
    return (nx, now, level) => {
      build();
      NX = nx; N = NX * NZ; S.res = level;
      rk = now.world.rock; b = now.world.bed; d = now.world.water;
      return (tick, moonX) => { frame = tick; moon.x = moonX; stepRhythm(); return { multiplier: mult(), slosh: beat.T }; };
    };`,
  )(NX, state, level);
  return () => {
    const { multiplier, slosh } = listen(state.tick, state.moon.x);
    state.multiplier = multiplier;
    return slosh;
  };
}
