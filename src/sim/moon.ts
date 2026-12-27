import { DT, NX, TICKS_PER_SECOND, Z0 } from './constants';
import type { MoonContent, MoonDrift, MoonSwing, MoonWork } from './content';
import { limited } from './limit';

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

/**
 * Where a working moon swings to. The rate wanders, so that it never keeps time like a metronome.
 */
const swingTo = (
  { middle, sway, rate, wobble, wobbleRate }: MoonSwing,
  seconds: number,
): number => middle + sway * Math.sin(seconds * rate + wobble * Math.sin(seconds * wobbleRate));

/**
 * Whether a moon that has been left for `idle` seconds is swinging in earnest. It waits `after`
 * seconds, swings for `first`, and from then on rests for `off` and swings for `on`, in turn.
 */
export function isWorking(idle: number, { after, first, on, off }: MoonWork): boolean {
  const since = idle - after;
  if (since <= 0) return false;
  return since < first || (since - first) % (off + on) >= off;
}

/** What the pull is multiplied by at that multiplier, so that it stays safe for the water. */
export function strengthOf(
  { height, perMultiplier, safe }: MoonContent['pull'],
  multiplier: number,
): number {
  const strength = 1 + (multiplier - 1) * perMultiplier;
  const full = height * strength;
  return full > safe.from ? limited(full, safe) / height : strength;
}

/**
 * Moves the moon after its target. `tick` only times the drift of a moon nobody touches. With `led`, something
 * else has moved the target already, and it does not drift.
 */
export function stepMoon(
  moon: Moon, content: MoonContent, input: MoonInput, tick: number, led = false,
): void {
  const { range, follow, drift } = content;
  moon.targetX += input.moveX;
  moon.targetZ += input.moveZ;
  if (input.held) moon.idle = 0;
  else moon.idle = (input.moveX !== 0 || input.moveZ !== 0 ? 0 : moon.idle) + DT;
  if (moon.idle > drift.after && !led) {
    const seconds = tick / TICKS_PER_SECOND;
    const { x, z, work } = drift;
    moon.targetX += (NX * driftTo(x, seconds) - moon.targetX) * x.ease;
    if (isWorking(moon.idle, work)) {
      moon.targetZ += (swingTo(work.z, seconds) - moon.targetZ) * work.z.ease;
    } else {
      moon.targetZ += (driftTo(z, seconds) - moon.targetZ) * z.ease;
    }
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
