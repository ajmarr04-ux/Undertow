import { averageFace, calmLastRow, carryRows, clearLastRow, reachedWall } from './coast';
import { CLIFF_TOP, DEEP, DT, LOOSE_END, N, NX, NZ, SEA, TICKS_PER_SECOND, WATER_END, Z0 } from './constants';
import type { Content, WallContent } from './content';
import { liftBoulders, slideBoulders } from './boulders';
import { slideBuildings } from './buildings';
import { clearHamlets, FALLEN, foundHamlets, NEVER, slideHamlets } from './hamlets';
import { liftJetties } from './jetties';
import { createFinds, leaveRest, type Finds } from './keepsakes';
import { layCoast, rowBehind } from './land';
import { mixSeed } from './noise';
import { liftPlaced, slidePlaced } from './placed';
import { nextRandom } from './random';
import { liftReefs, slideReefs } from './reefs';
import type { Beat } from './resonance';
import { addSand, load } from './sand';
import { slideCrabs } from './crabs';
import type { GameState, World } from './state';
import type { Basin } from './water';
import { FALLS, resetCrossing, SLIDES, STANDS, wallFor, wallRow, type Link } from './wall';
import { slideBall } from './ball';
import { layAllVeins, slideStones } from './stones';
import { clearTrails } from './trails';
import { slideWood } from './wood';

// The wall at the end of a sea, and the way through it. Spec 3.4.
//
// The wall is a part of the land and comes with it. Behind it lies the bed of the next sea, with its water, which stands
// higher and does not move yet. Nothing wears the wall, and no cap hangs on it. Once most of the coast has reached it,
// strong crests in a row bring it down. Then the water behind it is let go: the same sums that move all other water let
// it pour in. After a while the land, the bed and the water on it slide toward the deep, and the coast of the next sea
// comes in from behind. When its cliff is where a new coast begins, all is as on any other coast.
//
// `offset` goes on counting from below 0 while the new coast comes in, so that its rows are its own from the start.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const FIRST = DEEP;
const STEP = DT;
const LEVEL = SEA;
const CLIFF = CLIFF_TOP;
const LOOSE = LOOSE_END;

/** Whether a hamlet still stands or is still to come. */
function hasHamlet({ hamlets }: GameState, { hamlets: { rows } }: Content): boolean {
  for (let k = 0; k < rows.length; k++) if (hamlets.stage[k] !== NEVER && hamlets.stage[k] !== FALLEN) return true;
  return false;
}

/** The numbers of the crossing that the state is in, or that its wall belongs to. */
export const wayOf = ({ crossing }: GameState, content: Content): WallContent | null =>
  crossing.stage === SLIDES ? content.way : content.wall;

const ticksOf = (seconds: number): number => Math.round(seconds * TICKS_PER_SECOND);
/** Steps for which the next sea pours in before its coast comes. */
export const ticksOfFall = ({ fall }: WallContent): number => ticksOf(fall.seconds);
/** Steps from one row of the slide to the next. */
export const ticksOfRow = ({ slide }: WallContent): number => ticksOf(slide.seconds / slide.rows);

/** Says where the water is worked out in this step, and at what height it is held. */
export function setBasin(state: GameState, content: Content, basin: Basin): void {
  const { stage, ticks } = state.crossing;
  basin.rows = stage === STANDS ? Math.min(WATER_END, wallRow(state)) : ROWS - 1;
  basin.holds = stage !== FALLS;
  basin.level = LEVEL;
  if (stage !== SLIDES) return;
  const { higher, slide } = content.way!;
  const part = Math.min(1, ticks / (slide.level * ticksOfRow(content.way!)));
  basin.level += higher * (1 - part * part * (3 - 2 * part));
}

/** What a step of the crossing did. */
export interface CrossingNews {
  /** The wall can now be hurt. */
  ready: boolean;
  /** A strong crest has hurt it, and it is the one of this number in a row. 0 when none has. */
  struck: number;
  /** The row of crests has ended, and the wall is as it was. */
  healed: boolean;
  /** It falls. */
  falls: boolean;
  /** The link has hit the bed. */
  landed: boolean;
  /** The next coast begins to come in, and now it is there. */
  opens: boolean;
  arrives: boolean;
  /** Keepsakes that came out with the wall. */
  readonly finds: Finds;
}

export const createCrossingNews = (content: Content): CrossingNews => ({
  ready: false, struck: 0, healed: false, falls: false, landed: false, opens: false, arrives: false,
  finds: createFinds(content),
});

/**
 * Follows the wall for one step, and all that comes after it. `beat` is what resonance made of the water in this step.
 * When it is done with `opens`, `state.sea` is the next sea.
 */
export function stepCrossing(state: GameState, content: Content, beat: Beat | null, news: CrossingNews): void {
  const { crossing } = state;
  news.ready = news.healed = news.falls = news.landed = news.opens = news.arrives = false;
  news.struck = news.finds.count = 0;
  if (crossing.stage === STANDS) {
    if (crossing.wall !== 0 && wallRow(state) < ROWS) listen(state, content, beat, news);
    return;
  }
  crossing.ticks++;
  const way = wayOf(state, content)!;
  if (crossing.stage === FALLS) {
    fall(state, content, way);
    fill(state.world, way);
    if (crossing.ticks >= ticksOfFall(way)) {
      openSea(state, content);
      news.opens = true;
    }
  } else if (crossing.ticks % ticksOfRow(way) === 0) {
    slideCoast(state, content);
    if (state.offset === 0) {
      settle(state, content);
      news.arrives = true;
    }
  }
  if (crossing.link.age > 0) stepLink(state, content, way, news);
}

/** Counts the strong crests in a row at a wall that stands. */
function listen(state: GameState, content: Content, beat: Beat | null, news: CrossingNews): void {
  const { crossing, moon, resonance, tick } = state;
  const { cliff: { slide }, resonance: { streak } } = content;
  const { crests, multiplier } = content.wall!;
  if (crossing.ready === 0) {
    // What the coast has lost does not come back, so once is enough.
    if (tick % slide.everyTicks !== 0 || wallRow(state) > Z0 + slide.past) return;
    if (!reachedWall(state, content) || hasHamlet(state, content)) return;
    crossing.ready = 1;
    news.ready = true;
    return;
  }
  const had = crossing.crests;
  if (resonance.lastCrest === tick) {
    // Only one that the player swung: a moon that drifts or repeats does not cross alone.
    const swung = moon.idle * TICKS_PER_SECOND <= resonance.slosh;
    crossing.crests = swung && beat === 'hit' && state.multiplier >= multiplier ? had + 1 : 0;
  } else if (had > 0 && tick - resonance.lastCrest > resonance.slosh * streak.holds) {
    // None has come for so long that the streak would fade. The Tide memory holds that, but not this.
    crossing.crests = 0;
  }
  if (crossing.crests > had) news.struck = crossing.crests;
  else if (crossing.crests < had) news.healed = true;
  if (crossing.crests < crests) return;
  crossing.stage = FALLS;
  crossing.ticks = 0;
  crossing.from = Math.max(0, Math.min(WIDTH - 1, Math.round(state.moon.x)));
  // What the hamlets of this coast did not leave, or left before anybody kept it, comes out with the wall.
  leaveRest(state, content, news.finds);
  news.falls = true;
}

/** Lets go of the columns that the fall has come to. */
function fall(state: GameState, content: Content, way: WallContent): void {
  const { from, ticks, link } = state.crossing;
  const pace = way.fall.columnsPerSecond * STEP;
  const last = Math.floor(ticks * pace);
  for (let away = Math.floor((ticks - 1) * pace) + 1; away <= last; away++) {
    if (from + away < WIDTH) dropColumn(state, content, way, from + away);
    if (from - away >= 0) dropColumn(state, content, way, from - away);
    if (away === 1) dropColumn(state, content, way, from);
  }
  if (link.age === 0 && last >= Math.abs(link.x - from)) {
    link.age = 1;
    link.z = state.crossing.wall - state.offset;
  }
}

/** All that stands of the old coast at column `x` falls: the wall, and any cliff that is left in front of it. */
function dropColumn({ world, rng, crossing, offset }: GameState, { cliff }: Content, way: WallContent, x: number): void {
  const { floor, rock, capTop, capBottom, capSpeed, health, ore, boulder, coral, ruin, post } = world;
  const { undercut, slab: { firstSpeed }, shelf } = cliff;
  const end = Math.min(LOOSE, crossing.wall - offset + way.rows);
  for (let z = FIRST; z < end; z++) {
    const i = z * WIDTH + x;
    const top = rock[i]!;
    if (capTop[i] === 0 && top > CLIFF) {
      capTop[i] = top;
      capBottom[i] = LEVEL + undercut.capAbove.base;
      rock[i] = floor[i]!;
      health[i] = 0;
    } else if (boulder[i] === 0 && coral[i] === 0 && ruin[i] === 0 && post[i] === 0 && top > floor[i]!) {
      // What was left of it under water goes too.
      load[0] = (top - floor[i]!) * shelf.yield;
      rock[i] = floor[i]!;
      addSand(world, i, ore, i);
    }
    if (capTop[i] !== 0 && capSpeed[i] === 0) capSpeed[i] = firstSpeed.min + nextRandom(rng) * firstSpeed.span;
  }
}

/** Rows at the back where the next sea goes on out of sight, and always stands as high. */
const BEYOND = 3;

function fill({ bed, water }: World, { higher }: WallContent): void {
  for (let i = (ROWS - 1 - BEYOND) * WIDTH; i < (ROWS - 1) * WIDTH; i++) {
    water[i] = Math.max(0, LEVEL + higher - bed[i]!);
  }
}

/** From here on the state is in the next sea. Its coast is still to come. */
function openSea(state: GameState, content: Content): void {
  const { crossing, world } = state;
  const { capTop, capBottom, capSpeed, rockType, health } = world;
  const next = content.next!;
  const front = crossing.wall - state.offset;
  liftJetties(state, content.hamlets);
  clearHamlets(state.hamlets);
  // All of it is down by now. There would be no look for it in the next sea.
  capTop.fill(0);
  capBottom.fill(0);
  capSpeed.fill(0);
  rockType.fill(0);
  health.fill(0);
  state.sea = next.sea;
  state.layer = 0;
  state.offset = rowBehind(content, content.wall!, -front);
  crossing.stage = SLIDES;
  crossing.wall = crossing.ticks = crossing.ready = crossing.crests = crossing.from = 0;
  foundHamlets(state, next);
  layAllVeins(state, next);
  // It slides into the deep with the bed. The next coast gets its own.
  state.abrasives.sill = 0;
}

const still: Basin = { rows: 0, level: 0, holds: false };

/** Slides all there is one row toward the deep: land, bed and water. The next row of the new coast comes in. */
function slideCoast(state: GameState, content: Content): void {
  const { world } = state;
  const { bed, water, sand, gold } = world;
  const mixed = mixSeed(state.seed);
  state.offset++;
  liftBoulders(state, content.boulders);
  liftPlaced(state, content.boulders);
  liftReefs(state, content.reef);
  clearTrails(state);
  // The rows of the deep stay. What the first row of the bed held falls into them, and the water there stands as high.
  for (let x = 0; x < WIDTH; x++) {
    const from = FIRST * WIDTH + x;
    const to = from - WIDTH;
    load[0] = sand[from]!;
    addSand(world, to, gold, from);
    const surface = bed[from]! + water[from]!;
    for (let z = 0; z < FIRST; z++) {
      const i = z * WIDTH + x;
      const above = z < FIRST - 1 ? bed[i + WIDTH]! + water[i + WIDTH]! : surface;
      water[i] = Math.max(0, above - bed[i]!);
    }
  }
  carryRows(world, FIRST);
  clearLastRow(world);
  const last = ROWS - 1;
  for (let x = 0; x < WIDTH; x++) layCoast(world, content, mixed, last * WIDTH + x, x, last + state.offset, 0);
  setBasin(state, content, still);
  calmLastRow(world, still.level);
  slideBoulders(state, content);
  slidePlaced(state, content.boulders);
  slideReefs(state, content.reef);
  slideCrabs(state);
  slideBuildings(state);
  slideWood(state);
  slideHamlets(state, content);
  slideStones(state, content);
  slideBall(state, content);
  if (state.crossing.link.age > 0) state.crossing.link.z--;
}

/** The new coast is where a coast begins. */
function settle(state: GameState, content: Content): void {
  const { world, resonance } = state;
  const { floor, rock, bed, water, flowX, flowZ } = world;
  const { deep } = content.seaBed;
  for (let i = 0; i < FIRST * WIDTH; i++) {
    water[i] = Math.max(0, bed[i]! + water[i]! - deep);
    floor[i] = rock[i] = bed[i] = deep;
  }
  // From here on nothing moves the water there again.
  for (let i = WATER_END * WIDTH; i < N; i++) water[i] = flowX[i] = flowZ[i] = 0;
  resetCrossing(state, content, wallFor(content, 0, Z0));
  // The next crest is measured from here, as there was no coast for one to reach.
  resonance.lastCrest = state.tick;
  resonance.peak = 0;
  resonance.cresting = false;
}

/** Lets the link fall, lie on the bed while the sea drags it, and sink where the deep begins. */
function stepLink({ world, crossing: { link } }: GameState, content: Content, { link: numbers }: WallContent, news: CrossingNews): void {
  link.age++;
  const inAir = link.down >= 0;
  link.z -= (inAir ? numbers.out : numbers.drag) * STEP;
  if (link.z <= FIRST) {
    link.y -= numbers.sink * STEP;
    // Far under all that can be seen.
    if (link.y < content.seaBed.deep - LINK_GONE) link.x = link.z = link.y = link.down = link.age = 0;
    return;
  }
  const i = Math.floor(link.z) * WIDTH + link.x;
  const ground = world.rock[i]! + world.sand[i]!;
  if (!inAir) {
    link.y += (ground - link.y) * 0.1;
    return;
  }
  link.down += numbers.gravity * STEP;
  link.y -= link.down * STEP;
  if (link.y > ground) return;
  link.y = ground;
  // Below 0 it has landed.
  link.down = -1;
  splash(world, content, numbers, link);
  news.landed = true;
}
/** So far under the deep nothing of it is left. */
const LINK_GONE = 12;

/** Throws the water around the link away from it, toward the deep and to both sides. */
function splash({ water, flowX, flowZ, foam }: World, { cliff, water: { maxSpeed } }: Content, { wide, long, splash: size }: WallContent['link'], { x, z }: Link): void {
  const push = cliff.slab.splash.at * size;
  const row = Math.floor(z);
  for (let r = Math.max(1, row - long); r <= Math.min(ROWS - 2, row + long / 2); r++) {
    for (let c = Math.max(1, x - wide); c <= Math.min(WIDTH - 1, x + wide); c++) {
      const i = r * WIDTH + c;
      if (water[i]! < 1) continue;
      const far = Math.max(Math.abs(c - x) / wide, Math.abs(r - row) / long);
      const share = push * (1 - far);
      flowZ[i] = Math.max(-maxSpeed, flowZ[i]! - share);
      flowX[i] = Math.max(-maxSpeed, Math.min(maxSpeed, flowX[i]! + (share * (c - x)) / wide));
      foam[i] = Math.max(foam[i]!, 1 - far);
    }
  }
}

/** Rows the coast has been carved, never more than up to its wall: how far it has slid, and how far the face is behind. */
export function carvedRows(state: GameState): number {
  const { offset, world, crossing: { wall } } = state;
  const rows = Math.max(0, Math.floor(offset + averageFace(world) - Z0));
  return wall === 0 ? rows : Math.min(rows, wall - Z0);
}
