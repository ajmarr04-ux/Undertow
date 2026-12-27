import { NX, NZ, Z0 } from '../sim/constants';
import type { Content } from '../sim/content';
import { ticksOfFall, ticksOfRow } from '../sim/crossing';
import { clearFlick } from '../sim/flick';
import type { GameState } from '../sim/state';
import { FALLS, resetCrossing, SLIDES, STANDS, wallFor } from '../sim/wall';

// The wall and the way to the next sea in a save: a list of numbers, and then those of Flick, all to the last bit. The
// rock of the wall and the water behind it are a part of the coast. So the two have to agree, and where this part is
// damaged the coast can only be kept as long as the wall is not in sight.

export type SavedCrossing = readonly number[];

const NUMBERS = 15;

export function takeCrossing({ crossing, flick }: Pick<GameState, 'crossing' | 'flick'>): SavedCrossing {
  const { wall, stage, ticks, ready, crests, from, link } = crossing;
  return [
    wall, stage, ticks, ready, crests, from, link.x, link.z, link.y, link.down, link.age,
    flick.handX, flick.handZ, flick.speedX, flick.speedZ,
  ];
}

const within = (v: number, least: number, most: number): boolean => v >= least && v <= most;
const whole = (v: number, least: number, most: number): boolean => Number.isInteger(v) && within(v, least, most);
/** Nothing is so far away, so fast or so old. */
const FAR = 1e5;

/** Whether `value` could be the crossing of a coast of that sea which has slid `offset` rows. */
export function isSoundCrossing(value: unknown, content: Content, offset: number): value is SavedCrossing {
  if (!Array.isArray(value) || value.length !== NUMBERS) return false;
  // The first is a row of the land, and a coast can be longer than that.
  if (!value.every((v, n) => typeof v === 'number' && (n === 0 || within(v, -FAR, FAR)))) return false;
  const [wall, stage, ticks, ready, crests, from, x, z, , , age] = value as number[] as [
    number, number, number, number, number, number, number, number, number, number, number,
  ];
  if (!whole(wall, 0, Number.MAX_SAFE_INTEGER) || !whole(ready, 0, 1) || !whole(from, 0, NX - 1)) return false;
  if (!whole(x, 0, NX - 1) || z > NZ || !whole(age, 0, FAR)) return false;
  switch (stage) {
    case STANDS:
      if (offset < 0 || ticks !== 0 || age !== 0) return false;
      if (content.wall === null) return wall === 0 && ready === 0 && crests === 0;
      return wall - offset >= Z0 && whole(crests, 0, ready * (content.wall.crests - 1));
    case FALLS:
      return content.wall !== null && within(wall - offset, Z0, NZ - 1) && whole(ticks, 0, ticksOfFall(content.wall) - 1);
    case SLIDES:
      return (
        content.way !== null && wall === 0 && offset < 0 &&
        whole(ticks, 0, content.way.slide.rows * ticksOfRow(content.way) - 1)
      );
    default:
      return false;
  }
}

/**
 * Whether a coast can be kept without its crossing: no crossing was on its way, and the wall is still out of sight, or
 * there is none in that sea.
 */
export const canStandAlone = (content: Content, offset: number): boolean =>
  offset >= 0 && (content.wall === null || wallFor(content, offset, Z0) - offset >= NZ);

/**
 * Puts it into a state that has its coast. Without one, the wall is where it is on that coast. That of a coast from
 * before there were any is never in sight yet, however far the coast has gone.
 */
export function applyCrossing(state: GameState, saved: SavedCrossing | undefined, content: Content): void {
  const { crossing, flick } = state;
  resetCrossing(state, content, wallFor(content, Math.max(0, state.offset), NZ));
  clearFlick(flick);
  if (!saved) return;
  const [wall, stage, ticks, ready, crests, from, x, z, y, down, age, handX, handZ, speedX, speedZ] = saved;
  Object.assign(crossing, { wall, stage, ticks, ready, crests, from });
  Object.assign(crossing.link, { x, z, y, down, age });
  Object.assign(flick, { handX, handZ, speedX, speedZ });
}
