import { NX } from './constants';
import type { BedContent } from './content';
import type { World } from './state';

/** Lets the bed the water feels follow the ground. Water above ground that jumps up is thrown out. */
export function stepBed({ rock, sand, bed, water }: World, content: BedContent): void {
  for (let i = 0; i < bed.length; i++) {
    const ground = rock[i]! + sand[i]!;
    const rise = ground - bed[i]!;
    if (rise > content.jump) {
      if (i >= NX) water[i - NX]! += Math.min(water[i]!, content.throw);
      water[i] = Math.max(0, water[i]! - rise);
      bed[i] = ground;
    } else {
      bed[i]! += rise * content.follow;
    }
  }
}
