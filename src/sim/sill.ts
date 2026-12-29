import { NX, TILE_X } from './constants';
import type { Content } from './content';
import { bedHeight } from './land';
import { mixSeed } from './noise';
import { wake } from './placed';
import type { GameState } from './state';
import { STANDS } from './wall';

// The sill: a low ridge along the deep, which the player buys. It is only that the sea bed there is higher. The water, the
// sand, the stones, the ball and the crabs meet it as they meet any other floor, and nothing knows of it. It goes with the
// bed when a sea ends, and rises again on the next coast.

// Copies, for speed. See water.ts.
const WIDTH = NX;

/** Lets the sill rise as high as it was bought, with all that lies on it. */
export function stepSill(state: GameState, { abrasives: { sill } }: Content): void {
  const { abrasives, crossing, tick, world } = state;
  if (abrasives.sill >= sill.high || crossing.stage !== STANDS || tick % sill.everyTicks !== 0) return;
  const { floor, rock, boulder, coral, ruin, post } = world;
  const up = Math.min(sill.rise, sill.high - abrasives.sill);
  abrasives.sill += up;
  for (let r = 0; r < sill.shape.length; r++) {
    const row = sill.from + r;
    for (let x = 0; x < WIDTH; x++) {
      const i = row * WIDTH + x;
      const old = floor[i]!;
      const more = up * sill.shape[r]!;
      floor[i] = old + more;
      // What was there of low rock is buried, and what lies on the bare floor goes up with it, its trails too.
      const bare = rock[i]! - boulder[i]! - coral[i]! - ruin[i]! - post[i]!;
      rock[i]! += Math.max(0, Math.min(more, old + more - bare));
    }
    for (let x = 0; x < WIDTH; x += TILE_X) wake(state, x, row);
  }
}

/** How high the sill of a coast is, measured on its bed, for a save that has lost that number. */
export function measureSill({ world, seed, crossing }: GameState, content: Content): number {
  const { from, shape } = content.abrasives.sill;
  if (crossing.stage !== STANDS) return 0;
  const crest = shape.indexOf(Math.max(...shape));
  const row = from + crest;
  return Math.max(0, (world.floor[row * WIDTH]! - bedHeight(content, mixSeed(seed), 0, row)) / shape[crest]!);
}
