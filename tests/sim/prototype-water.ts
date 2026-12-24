import { NX } from '../../src/sim/constants';
import type { MoonInput } from '../../src/sim/moon';
import type { World } from '../../src/sim/state';
import { runPrototype, WATER_LEVEL } from './prototype';

type Names = 'rk' | 'sd' | 'b' | 'd' | 'u' | 'w' | 'e' | 'foam';
interface PrototypeWater {
  readonly arrays: Record<Names, Float32Array>;
  readonly moon: { x: number; z: number; vx: number; vz: number; tx: number; tz: number };
  /** One step of its moon, water and beds. The multiplier is `1 + chain / 4`. */
  step(input: MoonInput, chain: number): void;
}

/**
 * The prototype's moon, water and bed steps on a copy of `world`, as wide as `world`. Only its rule
 * for the water level is ours.
 */
export function prototypeWater(world: World): PrototypeWater {
  const start = runPrototype<(nx: number, land: World) => PrototypeWater>(
    '// ---------- drawing',
    `return (nx, land) => {
      build();
      NX = nx; N = NX * NZ;
      for (const a of [qx, qz]) if (a.length > N) throw new Error('narrower than the prototype');
      qx = new Float32Array(N); qz = new Float32Array(N);
      rk = land.rock.slice(); sd = land.sand.slice(); b = land.bed.slice(); d = land.water.slice();
      u = land.flowX.slice(); w = land.flowZ.slice(); e = land.energy.slice(); foam = land.foam.slice();
      moon.x = moon.tx = NX / 2;
      return {
        arrays: { rk, sd, b, d, u, w, e, foam },
        moon,
        step(input, chain) {
          const dt = 1 / 60;
          moon.held = input.held;
          if (input.moveX || input.moveZ) { moon.tx += input.moveX; moon.tz += input.moveZ; moon.idle = 0; }
          beat.chain = chain;
          frame++; stepMoon(dt); stepWater(dt); stepBeds();
        },
      };
    };`,
    WATER_LEVEL,
  );
  return start(NX, world);
}
