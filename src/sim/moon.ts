import { DT, NX, TICKS_PER_SECOND, Z0 } from './constants';
import type { MoonContent, MoonDrift } from './content';

export interface Moon {
  x: number;
  z: number;
  speedX: number;
  speedZ: number;
  /** Where the player wants the moon. It follows on a spring. */
  targetX: number;
  targetZ: number;
  /** Seconds since the last touch. */
  idle: number;
}

/** What the player does to the moon in one step. All numbers must be finite. */
export interface MoonInput {
  /** The moon is held, moving or not. */
  readonly held: boolean;
  /** Columns and rows to move the target by. */
  readonly moveX: number;
  readonly moveZ: number;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function resetMoon(moon: Moon, content: MoonContent): void {
  moon.x = moon.targetX = NX / 2;
  moon.z = moon.targetZ = content.start.z;
  moon.speedX = moon.speedZ = 0;
  moon.idle = content.start.idle;
}

const driftTo = ({ middle, sway, rate }: MoonDrift, seconds: number): number =>
  middle + sway * Math.sin(seconds * rate);

/** Moves the moon after its target. `tick` only times the drift of a moon nobody touches. */
export function stepMoon(moon: Moon, content: MoonContent, input: MoonInput, tick: number): void {
  const { range, follow, drift } = content;
  moon.targetX += input.moveX;
  moon.targetZ += input.moveZ;
  if (input.held) moon.idle = 0;
  else moon.idle = (input.moveX !== 0 || input.moveZ !== 0 ? 0 : moon.idle) + DT;
  if (moon.idle > drift.after) {
    const seconds = tick / TICKS_PER_SECOND;
    moon.targetX += (NX * driftTo(drift.x, seconds) - moon.targetX) * drift.x.ease;
    moon.targetZ += (driftTo(drift.z, seconds) - moon.targetZ) * drift.z.ease;
  }
  moon.targetX = clamp(moon.targetX, range.edge, NX - range.edge);
  moon.targetZ = clamp(moon.targetZ, range.edge, Z0 + range.pastCliff);

  const { spring, damping, maxSpeed } = follow;
  moon.speedX += ((moon.targetX - moon.x) * spring - moon.speedX * damping) * DT;
  moon.speedX = clamp(moon.speedX, -maxSpeed, maxSpeed);
  moon.x += moon.speedX * DT;
  moon.speedZ += ((moon.targetZ - moon.z) * spring - moon.speedZ * damping) * DT;
  moon.speedZ = clamp(moon.speedZ, -maxSpeed, maxSpeed);
  moon.z += moon.speedZ * DT;
}
