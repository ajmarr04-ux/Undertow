import { DT } from './constants';
import type { MoonContent } from './content';
import type { Moon, MoonInput } from './moon';

// Flick, spec 6.8. Let go of while she moves fast, the moon glides on and slows down by herself. The hand moves her
// target, and so does the glide, so the water feels nothing new. The arrow keys are too slow for it. They are for
// going to a place and stopping there.

export interface Flick {
  /** How fast the hand has moved her lately, in columns and rows per second. */
  handX: number;
  handZ: number;
  /** How fast she glides. */
  speedX: number;
  speedZ: number;
}

export const createFlick = (): Flick => ({ handX: 0, handZ: 0, speedX: 0, speedZ: 0 });

export function clearFlick(flick: Flick): void {
  flick.handX = flick.handZ = flick.speedX = flick.speedZ = 0;
}

/** Slower than this, in columns a second, a glide has come to its end. */
const STILL = 3;

/**
 * Follows the hand for one step, and moves the target of a moon that glides. Call it before anything else looks at how
 * long she has not been touched: as long as she glides it is still the player's swing, and the drift and the Tide
 * memory wait.
 */
export function stepFlick(
  flick: Flick, moon: Moon, { flick: numbers, follow }: MoonContent, sea: number, { held, moveX, moveZ }: MoonInput,
): void {
  if (sea < numbers.sea) return;
  if (held || moveX !== 0 || moveZ !== 0) {
    const share = Math.min(1, DT / numbers.hand);
    flick.handX += (moveX / DT - flick.handX) * share;
    flick.handZ += (moveZ / DT - flick.handZ) * share;
    flick.speedX = flick.speedZ = 0;
    return;
  }
  const hand = Math.sqrt(flick.handX * flick.handX + flick.handZ * flick.handZ);
  if (hand >= numbers.least) {
    // No faster than she can follow, or she would go on long after her target has stopped.
    const share = Math.min(1, follow.maxSpeed / hand);
    flick.speedX = flick.handX * share;
    flick.speedZ = flick.handZ * share;
  }
  flick.handX = flick.handZ = 0;
  if (flick.speedX === 0 && flick.speedZ === 0) return;
  const { reach } = numbers;
  moon.targetX += flick.speedX * reach * DT;
  moon.targetZ += flick.speedZ * reach * DT;
  moon.idle = 0;
  const kept = 1 - DT / numbers.seconds;
  flick.speedX *= kept;
  flick.speedZ *= kept;
  if (Math.abs(flick.speedX) < STILL && Math.abs(flick.speedZ) < STILL) flick.speedX = flick.speedZ = 0;
}
