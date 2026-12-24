import { NX, Z0 } from '../../src/sim/constants';
import type { Moon, MoonInput } from '../../src/sim/moon';
import { createRandom, nextRandom, seedRandom } from '../../src/sim/random';

/**
 * A player who does a bit of everything, from a seed: rests, wild throws across the bay, steady
 * drags, swings toward the coast at any tempo, and hands off long enough for the moon to drift.
 */
export function randomInput(seed: number): (moon: Moon, tick: number) => MoonInput {
  const rng = createRandom();
  seedRandom(rng, seed);
  const between = (from: number, to: number) => from + (to - from) * nextRandom(rng);
  let until = 0;
  let play: (moon: Moon, tick: number) => MoonInput;
  return (moon, tick) => {
    if (tick >= until) {
      const kind = nextRandom(rng);
      const x = between(0, NX);
      const z = between(0, Z0 + 10);
      if (kind < 0.08) {
        until = tick + between(200, 600);
        play = () => ({ held: false, moveX: 0, moveZ: 0 });
      } else if (kind < 0.2) {
        until = tick + between(10, 200);
        play = () => ({ held: true, moveX: 0, moveZ: 0 });
      } else if (kind < 0.45) {
        until = tick + between(5, 60);
        play = (m) => ({ held: true, moveX: x - m.targetX, moveZ: z - m.targetZ });
      } else if (kind < 0.65) {
        until = tick + between(20, 120);
        const [stepX, stepZ] = [between(-2, 2), between(-2, 2)];
        play = () => ({ held: true, moveX: stepX, moveZ: stepZ });
      } else {
        until = tick + between(300, 1200);
        const half = between(30, 120);
        const [near, far] = [between(3, 25), between(35, 60)];
        play = (m, t) => ({
          held: true,
          moveX: (x - m.targetX) * 0.05,
          moveZ: (Math.floor(t / half) % 2 ? near : far) - m.targetZ,
        });
      }
    }
    return play(moon, tick);
  };
}
