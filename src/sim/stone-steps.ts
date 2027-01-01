import { groundUnder, SIDES, toHand } from './ball';
import { blow, byWater, FORCE, HIGH, LOW, strikeRock } from './cliff';
import { CLIFF_TOP, DEEP, DT, N, NX, NZ } from './constants';
import type { AbrasivesContent, Content } from './content';
import { addSand, load } from './sand';
import type { GameState, World } from './state';
import { clearNews, crumble, driftIn, TO_DEEP, WORN, type Abrasives } from './stones';

// How water moves stones and the iron ball, and what they do to the rock. Only the water in the column of a stone
// moves it: nothing here knows of the moon, of the beat or of where the cliff is.
//
// What a stone does follows from a few rules. Water drags it along by the square of the speed between them, and fast
// water lifts it off the bed. On the bed friction holds it. Water that runs to the coast is fastest at the surface, and
// water that runs back is fastest along the bed: the undertow. So what rolls is drawn out to the deep, and what a strong
// wave lifts, or what floats, is thrown at the cliff. What the water gives to a stone it loses itself.

// Copies, for speed. See water.ts.
const WIDTH = NX;
const ROWS = NZ;
const CLIFF = CLIFF_TOP;
const FIRST = DEEP;
const STEP = DT;
/** Less water than this in a column does not move a stone. */
const WET = 0.3;
/** The farthest a stone goes in a step, so that it never jumps over a column. */
const FARTHEST = 0.95;

/** By how much what lies in each column raises the bed, as far as this step has got. The last step is in `raised`. */
const rising = new Float32Array(N);

/** The slope of the ground under a stone, along the coast and toward the cliff. */
const slope = new Float64Array(2);

/** How high the ground next to a column is, seen from height `top`: a wall is no slope, and a pit is as steep as it gets. */
const beside = (world: World, raised: Float32Array, j: number, top: number): number => {
  const drop = world.rock[j]! + world.sand[j]! + raised[j]! - top;
  return drop > 2 ? 0 : drop < -2 ? -2 : drop;
};

/** Works out `slope` in column `i`. */
function readSlope(world: World, raised: Float32Array, i: number, column: number, row: number): void {
  const top = world.rock[i]! + world.sand[i]! + raised[i]!;
  slope[0] = (
    (column < WIDTH - 1 ? beside(world, raised, i + 1, top) : 0) - (column > 0 ? beside(world, raised, i - 1, top) : 0)
  ) / 2;
  slope[1] = (
    (row < ROWS - 1 ? beside(world, raised, i + WIDTH, top) : 0) - (row > 0 ? beside(world, raised, i - WIDTH, top) : 0)
  ) / 2;
}

/** How fast a stone strikes. */
const striking = new Float64Array(1);

/** The share that a stone loses. */
const lost = new Float64Array(1);

/** Stone `k` loses the share `lost` of itself, which becomes sand in column `i`. It also gets blunter. */
function wear({ abrasives, world }: GameState, numbers: AbrasivesContent, k: number, i: number): void {
  const { stones } = abrasives;
  const { blunt, dulls } = numbers.kinds[stones.kind[k]!]!;
  const share = Math.min(0.9, lost[0]!);
  stones.size[k]! *= Math.cbrt(1 - share);
  stones.sharp[k]! -= (stones.sharp[k]! - blunt) * Math.min(1, share * dulls * numbers.hit.dulls);
  if (stones.sand[k] === 0) return;
  load[0] = stones.sand[k]! * share;
  stones.sand[k]! -= load[0]!;
  addSand(world, i, stones.gold, k);
}

function tellBlow({ news }: Abrasives, x: number, z: number): void {
  if (news.blows === news.force.length) return;
  const n = news.blows++;
  news.blowX[n] = x;
  news.blowY[n] = (blow[LOW]! + blow[HIGH]!) / 2;
  news.blowZ[n] = z;
  news.force[n] = blow[FORCE]!;
}

/**
 * Stone `k` strikes what is in column `j` as fast as `striking` says. Weight, speed and how much harder it is than the
 * rock decide what the rock loses, and the same speed and hardness what the stone does.
 */
function hit(state: GameState, content: Content, k: number, i: number, j: number): void {
  const { world } = state;
  const { abrasives } = state;
  const { stones } = abrasives;
  const numbers = content.abrasives;
  const { least, breaks, rate, wear: wears, chip } = numbers.hit;
  const speed = striking[0]!;
  // Above the edge of the cliff there is nothing to strike. It only falls back.
  if (speed < least || stones.y[k]! >= Math.max(world.rock[j]! + world.sand[j]!, world.capTop[j]!)) return;
  const kind = numbers.kinds[stones.kind[k]!]!;
  const { hardness } = content.layers.list[world.rockType[j]!]!;
  const bites = kind.hardness / (kind.hardness + hardness);
  const size = stones.size[k]!;
  const fast = speed - breaks;
  if (fast > 0 && world.rock[j]! > world.floor[j]!) {
    const thick = size * kind.flat;
    blow[FORCE] = rate * size * size * thick * kind.density * fast * fast * stones.sharp[k]! * bites;
    blow[LOW] = stones.y[k]!;
    blow[HIGH] = stones.y[k]! + thick;
    const low = blow[LOW]!;
    strikeRock(state, content, j);
    if (blow[FORCE]! > 0) stones.hits[k]!++;
    if (blow[FORCE]! >= chip) {
      blow[LOW] = blow[HIGH] = low + thick / 2;
      tellBlow(abrasives, stones.x[k]!, stones.z[k]!);
      byWater();
    }
  }
  lost[0] = (wears * speed * speed * (1 - bites)) / kind.hardness;
  wear(state, numbers, k, i);
}

/**
 * Whether a stone gets into column `j`. Its height, how high it is and how high a step it climbs are in `bodies`. It
 * does not get into what hangs there, nor onto land, however high a wave throws it: people live there, and no water
 * would ever fetch it back.
 */
const bodies = new Float64Array(3);
function isOpen({ rock, sand, capTop, capBottom }: World, raised: Float32Array, j: number): boolean {
  const y = bodies[0]!;
  if (rock[j]! > CLIFF) return false;
  if (rock[j]! + sand[j]! + raised[j]! > y + bodies[2]!) return false;
  return capTop[j] === 0 || y + bodies[1]! <= capBottom[j]!;
}

/** Moves every stone by one step. */
function stepStones(state: GameState, content: Content): void {
  const { world, tick } = state;
  const { abrasives } = state;
  const { stones, raised } = abrasives;
  const numbers = content.abrasives;
  const { kinds, gravity, lift, surge, bed: ground, pile, least, grind, hit: { bounce }, sill, skim } = numbers;
  // The water that runs out along the bed meets the sill.
  const undertow = numbers.undertow * (1 - (sill.turns * abrasives.sill) / sill.most);
  const { maxSpeed } = content.water;
  const { rock, sand, bed, water, flowX, flowZ } = world;
  const { x, y, z, alongX, alongZ, up, wasX, wasZ, size, age, rests } = stones;

  for (let k = 0; k < stones.count; ) {
    if (z[k]! < FIRST) {
      crumble(state, k, TO_DEEP);
      continue;
    }
    if (size[k]! < least) {
      crumble(state, k, WORN);
      continue;
    }
    age[k]!++;
    const column = Math.floor(x[k]!);
    const row = Math.floor(z[k]!);
    const i = row * WIDTH + column;
    const kind = kinds[stones.kind[k]!]!;
    const wide = size[k]!;
    const density = Math.min(kind.soaked, kind.density + (kind.soaks * age[k]!) / 3600);
    const thick = wide * kind.flat;
    const heft = density * thick;
    const bottom = rock[i]! + sand[i]! + rising[i]!;
    const deep = water[i]!;
    const fastX = flowX[i]!;
    const fastZ = flowZ[i]!;
    const sinks = 1 - 1 / density;

    // At rest in calm water. The slope only has to be looked at now and then.
    if (rests[k] === 1 && ((tick + k) & 7) !== 0) {
      const enough = (ground.hold * gravity * sinks * heft) / (kind.drag * ground.slack + ground.hold * lift.rate);
      const nextX = column < WIDTH - 1 ? flowX[i + 1]! : 0;
      const nextZ = flowZ[i + WIDTH]!;
      const fast = Math.max(fastX * fastX, nextX * nextX) + Math.max(fastZ * fastZ, nextZ * nextZ);
      // The undertow is faster than the column as a whole.
      if (fast < enough * 0.35) {
        wasX[k] = fastX;
        wasZ[k] = fastZ;
        y[k] = bottom;
        rising[i]! += pile.pack * Math.min(thick, wide * wide * thick);
        if (deep > 1) {
          // Many together are a beach, on which a wave runs out.
          const keeps = 1 - Math.min(0.5, (pile.slows * STEP * wide * wide) / deep);
          if (column > 0) flowX[i] = fastX * keeps;
          if (row > 0) flowZ[i] = fastZ * keeps;
        }
        k++;
        continue;
      }
    }

    const wet = deep > WET;
    const right = x[k]! - column;
    const back = z[k]! - row;
    const waterX = fastX * (1 - right) + (column < WIDTH - 1 ? flowX[i + 1]! * right : 0);
    let waterZ = fastZ * (1 - back) + (row < ROWS - 1 ? flowZ[i + WIDTH]! * back : 0);
    const surface = bed[i]! + deep;
    const under = wet ? Math.max(0, Math.min(1, (surface - y[k]!) / thick)) : 0;
    const speed2 = waterX * waterX + waterZ * waterZ;
    const high = Math.max(0, Math.min(1, (y[k]! + wide / 2 - bottom) / Math.max(1, deep)));
    const tilt = undertow * (2 * high - 1);
    waterZ *= waterZ > 0 ? 1 + tilt : 1 - tilt;

    let speedX = alongX[k]!;
    let speedZ = alongZ[k]!;
    let speedY = up[k]!;
    // It came to be in this water. What a fall throws out must not strike the stones that come of the same fall.
    if (age[k] === 1) {
      wasX[k] = waterX;
      wasZ[k] = waterZ;
    }
    const quickX = waterX - wasX[k]!;
    const quickZ = waterZ - wasZ[k]!;
    const quick = Math.sqrt(quickX * quickX + quickZ * quickZ);
    const strikes = speed2 >= surge.from * surge.from && wasX[k]! * wasX[k]! + wasZ[k]! * wasZ[k]! < speed2;
    wasX[k] = waterX;
    wasZ[k] = waterZ;
    // What lies among others is hidden by them.
    let around = 0;
    if (y[k]! - bottom < wide) {
      if (column > 0) around += raised[i - 1]!;
      if (column < WIDTH - 1) around += raised[i + 1]!;
      if (row < ROWS - 1) around += raised[i + WIDTH]!;
      around += raised[i - WIDTH]!;
    }
    const hidden = around === 0 ? 0 : Math.min(1, around / (pile.sides * pile.pack * wide));
    const seen = under * (1 - pile.shelter * hidden);
    if (quick > surge.least && strikes) {
      const share = (surge.share * seen * (1 - surge.least / quick)) / density;
      speedX += quickX * share;
      speedZ += quickZ * share;
      speedY = Math.min(Math.max(speedY, surge.highest), speedY + surge.up * quick * share);
    }
    // A flat one that comes down on the water fast and low skips off it, and what it loses goes along with the water.
    let gaveX = 0;
    let gaveZ = 0;
    if (kind.skims > 0 && speedY < 0 && under > 0 && under < 1) {
      const along = Math.sqrt(speedX * speedX + speedZ * speedZ);
      if (along > skim.from && -speedY < skim.steep * along) {
        speedY *= -kind.skims;
        const gives = Math.min(0.4, ((1 - skim.keeps) * wide * wide * heft) / Math.max(1, deep));
        gaveX = speedX * gives;
        gaveZ = speedZ * gives;
        speedX *= skim.keeps;
        speedZ *= skim.keeps;
      }
    }
    const againstX = waterX - speedX;
    const againstZ = waterZ - speedZ;
    // What lies on the bed is in slack water. Only a stone that has been lifted has all of the flow around it.
    // One that the water has not lifted stays on the bed when sand goes from under it.
    const over = speedY === 0 && y[k]! - bottom < wide ? 0 : Math.max(0, y[k]! - bottom);
    const grips = over <= 0.05 ? ground.slack : 1;
    const drag = (kind.drag * grips * seen * Math.sqrt(againstX * againstX + againstZ * againstZ) * STEP) / heft;
    const held = drag / (1 + drag);
    speedX += againstX * held;
    speedZ += againstZ * held;
    // One that goes low over a beach knocks into the others, and most stay there.
    if (hidden > 0 && rests[k] === 0) {
      const passes = 1 - pile.catches * hidden;
      speedX *= passes;
      speedZ *= passes;
    }
    // What it takes from the water, by how heavy both are.
    if (deep > 1) {
      const share = Math.min(0.4, (held * wide * wide * heft) / deep);
      // One that surges have thrown can be faster than water ever is.
      if (column > 0) flowX[i] = Math.max(-maxSpeed, Math.min(maxSpeed, fastX - (againstX * share - gaveX)));
      if (row > 0) flowZ[i] = Math.max(-maxSpeed, Math.min(maxSpeed, fastZ - (againstZ * share - gaveZ)));
    }

    const raises = ((lift.rate * seen * speed2) / heft) * Math.exp(-over / lift.reach);
    const pull = gravity * (1 - under / density) - raises;
    let went = 0;
    if (over <= 0.05 && speedY <= pull * STEP) {
      // On the bed: it slides down where that is steep, and friction holds it back.
      readSlope(world, raised, i, column, row);
      speedX -= slope[0]! * pull * STEP;
      speedZ -= slope[1]! * pull * STEP;
      const stop = (rests[k] === 1 ? ground.hold : ground.roll) * (1 + pile.wedge * hidden) * pull * STEP;
      went = Math.sqrt(speedX * speedX + speedZ * speedZ);
      if (went <= stop) {
        speedX = speedZ = went = 0;
        rests[k] = 1;
      } else {
        const keeps = (went - stop) / went;
        speedX *= keeps;
        speedZ *= keeps;
        rests[k] = 0;
      }
      speedY = 0;
      y[k] = bottom;
    } else {
      rests[k] = 0;
      speedY -= pull * STEP;
      if (wet) speedY *= 1 - 3 * STEP * under;
      speedY -= speedY * held;
    }

    if (rests[k] === 0) {
      // Along one axis and then along the other, so that it always strikes one side of a column.
      bodies[1] = thick;
      bodies[2] = ground.climb * wide;
      bodies[0] = y[k]!;
      const farX = Math.max(-FARTHEST, Math.min(FARTHEST, speedX * STEP));
      const toX = x[k]! + farX;
      let at = i;
      if (toX < 0.3 || toX > WIDTH - 0.3) speedX *= -bounce;
      else {
        const j = row * WIDTH + Math.floor(toX);
        if (j === i || isOpen(world, raised, j)) {
          x[k] = toX;
          at = j;
        } else {
          striking[0] = Math.abs(speedX);
          speedX *= rock[j]! > CLIFF ? -bounce : -ground.bounce;
          hit(state, content, k, i, j);
        }
      }
      const farZ = Math.max(-FARTHEST, Math.min(FARTHEST, speedZ * STEP));
      const toZ = Math.min(ROWS - 1.3, z[k]! + farZ);
      const j = Math.max(0, Math.floor(toZ)) * WIDTH + (at % WIDTH);
      if (j === at || toZ < FIRST || isOpen(world, raised, j)) {
        z[k] = Math.max(0, toZ);
        at = j;
      } else {
        striking[0] = Math.abs(speedZ);
        speedZ *= rock[j]! > CLIFF ? -bounce : -ground.bounce;
        hit(state, content, k, i, j);
      }
      if (went > 0) {
        lost[0] = (grind * went * STEP) / wide;
        wear(state, numbers, k, i);
      }
      const now = rock[at]! + sand[at]! + (at === i ? rising[at]! : raised[at]!);
      const to = y[k]! + speedY * STEP;
      if (to <= now) {
        y[k] = now;
        speedY = 0;
      } else y[k] = to;
      alongX[k] = speedX;
      alongZ[k] = speedZ;
      up[k] = speedY;
    } else {
      alongX[k] = alongZ[k] = up[k] = 0;
      rising[i]! += pile.pack * Math.min(thick, wide * wide * thick);
      if (deep > 1) {
        const keeps = 1 - Math.min(0.5, (pile.slows * STEP * wide * wide) / deep);
        if (column > 0) flowX[i]! *= keeps;
        if (row > 0) flowZ[i]! *= keeps;
      }
    }
    k++;
  }
}

// The ball.

/** Where the water around the ball is read, in radii from its middle. */
const AROUND_X = Array.from({ length: SIDES }, (_, n) => Math.cos((n * Math.PI * 2) / SIDES));
const AROUND_Z = Array.from({ length: SIDES }, (_, n) => Math.sin((n * Math.PI * 2) / SIDES));
/** The columns that the ball touches, and how many there are. */
const touched = new Int32Array(256);
let touches = 0;
/** From those to its middle, 1 long. */
const away = new Float64Array(2);

/** Finds the rock that a ball with its middle at `x`, `z` would be in, and notes it in `touched` and `away`. */
function touch(world: World, x: number, z: number, y: number, radius: number, climb: number): void {
  const { rock } = world;
  const far = Math.ceil(radius);
  touches = 0;
  away[0] = away[1] = 0;
  for (let row = Math.max(0, Math.floor(z) - far); row <= Math.floor(z) + far && row < ROWS; row++) {
    for (let column = Math.max(0, Math.floor(x) - far); column <= Math.floor(x) + far && column < WIDTH; column++) {
      const i = row * WIDTH + column;
      if (rock[i]! <= y + climb) continue;
      const dx = x - Math.max(column, Math.min(column + 1, x));
      const dz = z - Math.max(row, Math.min(row + 1, z));
      const off = Math.sqrt(dx * dx + dz * dz);
      if (off >= radius || touches === touched.length) continue;
      touched[touches++] = i;
      // Right under its middle there is no way out but back.
      away[0]! += off > 0 ? dx / off : 0;
      away[1]! += off > 0 ? dz / off : -1;
    }
  }
  const long = Math.sqrt(away[0]! * away[0]! + away[1]! * away[1]!);
  away[0] = long > 0.01 ? away[0]! / long : 0;
  away[1] = long > 0.01 ? away[1]! / long : -1;
}

/** Moves the ball by one step. */
function stepBall(state: GameState, content: Content): void {
  const { world } = state;
  const { abrasives } = state;
  const { ball } = abrasives;
  if (ball.out === 0) return;
  const { gravity, surge, ball: numbers } = content.abrasives;
  const { wide, density, drag, wakes, roll, climb, bounce, rate, hardness } = numbers;
  const { flowX, flowZ, water } = world;
  const radius = wide / 2;

  let waterX = 0;
  let waterZ = 0;
  let wet = 0;
  let fastest = 0;
  let pushX = 0;
  let pushZ = 0;
  for (let n = 0; n < SIDES; n++) {
    const column = Math.floor(ball.x + AROUND_X[n]! * (radius + 1.5));
    const row = Math.floor(ball.z + AROUND_Z[n]! * (radius + 1.5));
    const open = column >= 0 && column < WIDTH && row >= 0 && row < ROWS && water[row * WIDTH + column]! >= 1;
    const x = open ? flowX[row * WIDTH + column]! : 0;
    const z = open ? flowZ[row * WIDTH + column]! : 0;
    const quickX = x - ball.wasX[n]!;
    const quickZ = z - ball.wasZ[n]!;
    const quick = Math.sqrt(quickX * quickX + quickZ * quickZ);
    // The front of a wave strikes it as it does a stone, on one side after the other. A slow one breaks on it.
    const faster = x * x + z * z > ball.wasX[n]! * ball.wasX[n]! + ball.wasZ[n]! * ball.wasZ[n]!;
    const deep = open ? water[row * WIDTH + column]! : 0;
    if (quick > surge.least && faster && deep > ball.wasDeep[n]! && x * x + z * z >= wakes * wakes) {
      const share = (numbers.surge * (1 - surge.least / quick)) / density / SIDES;
      pushX += quickX * share;
      pushZ += quickZ * share;
    }
    ball.wasX[n] = x;
    ball.wasZ[n] = z;
    ball.wasDeep[n] = deep;
    if (!open) continue;
    fastest = Math.max(fastest, x * x + z * z);
    waterX += x;
    waterZ += z;
    wet++;
  }
  const ground = groundUnder(world, ball.x, ball.z);
  ball.y += (ground - ball.y) * 0.2;
  if (wet > 0) {
    waterX /= wet;
    waterZ /= wet;
  }
  if (ball.still === 1 && fastest >= wakes * wakes) ball.still = 0;
  if (ball.still === 0) {
    const againstX = waterX - ball.alongX;
    const againstZ = waterZ - ball.alongZ;
    const held = (drag * (wet / SIDES) * Math.sqrt(againstX * againstX + againstZ * againstZ) * STEP) / (density * wide);
    let speedX = ball.alongX + againstX * held + pushX;
    let speedZ = ball.alongZ + againstZ * held + pushZ;
    const weight = gravity * (1 - 1 / density);
    // Down the slope, as far as the ground two columns on goes up or down.
    const downX = groundUnder(world, ball.x + 2, ball.z) - groundUnder(world, ball.x - 2, ball.z);
    const downZ = groundUnder(world, ball.x, ball.z + 2) - groundUnder(world, ball.x, ball.z - 2);
    speedX -= Math.max(-0.5, Math.min(0.5, downX / 4)) * weight * STEP;
    speedZ -= Math.max(-0.5, Math.min(0.5, downZ / 4)) * weight * STEP;
    const went = Math.sqrt(speedX * speedX + speedZ * speedZ);
    const stop = roll * weight * STEP;
    if (went <= stop || (went < 1 && fastest < (wakes * wakes) / 4)) {
      speedX = speedZ = 0;
      ball.still = 1;
    } else {
      speedX *= (went - stop) / went;
      speedZ *= (went - stop) / went;
    }
    const toX = Math.max(radius, Math.min(WIDTH - radius, ball.x + speedX * STEP));
    const toZ = Math.min(ROWS - 1 - radius, ball.z + speedZ * STEP);
    touch(world, toX, toZ, ball.y, radius - 0.4, climb);
    const into = -(speedX * away[0]! + speedZ * away[1]!);
    if (touches > 0 && into > 0) {
      smash(state, content, into, rate * wide * wide * wide * density, hardness);
      speedX += (1 + bounce) * into * away[0]!;
      speedZ += (1 + bounce) * into * away[1]!;
    } else {
      ball.x = toX;
      ball.z = toZ;
      ball.turnX += (speedX * STEP) / radius;
      ball.turnZ += (speedZ * STEP) / radius;
    }
    ball.alongX = speedX;
    ball.alongZ = speedZ;
    if (ball.z - radius < FIRST) {
      toHand(state, ball);
      return;
    }
  }

  // It is in the way of the water and of the stones.
  const { rock, sand } = world;
  for (let row = Math.floor(ball.z - radius); row <= ball.z + radius && row < ROWS; row++) {
    for (let column = Math.max(0, Math.floor(ball.x - radius)); column <= ball.x + radius && column < WIDTH; column++) {
      const dx = column + 0.5 - ball.x;
      const dz = row + 0.5 - ball.z;
      const inside = radius * radius - dx * dx - dz * dz;
      if (inside <= 0) continue;
      const i = row * WIDTH + column;
      rising[i] = Math.max(0, ball.y + radius + Math.sqrt(inside) - rock[i]! - sand[i]!);
    }
  }
}

/** The ball strikes the columns in `touched` at speed `into`. They share its force. */
function smash(state: GameState, content: Content, into: number, weight: number, hardness: number): void {
  const { world } = state;
  const { abrasives } = state;
  const { ball } = abrasives;
  const { hit: { least, chip }, ball: { wide } } = content.abrasives;
  if (into < least) return;
  let taken = 0;
  let at = touched[0]!;
  for (let n = 0; n < touches; n++) {
    const i = touched[n]!;
    const rock = content.layers.list[world.rockType[i]!]!.hardness;
    blow[FORCE] = ((weight * into * into) / touches) * (hardness / (hardness + rock));
    blow[LOW] = ball.y;
    blow[HIGH] = ball.y + wide;
    strikeRock(state, content, i);
    if (blow[FORCE]! > 0) at = i;
    taken += blow[FORCE]!;
  }
  if (taken < chip) return;
  ball.hits++;
  blow[FORCE] = taken;
  blow[LOW] = blow[HIGH] = ball.y + wide / 2;
  tellBlow(abrasives, (at % WIDTH) + 0.5, Math.floor(at / WIDTH) - 0.3);
  byWater();
}

/**
 * Moves the ball and every stone, after the water has moved and worn the rock, and before the sand moves.
 */
export function stepAbrasives(state: GameState, content: Content): void {
  const { abrasives } = state;
  clearNews(abrasives.news);
  rising.fill(0);
  stepBall(state, content);
  driftIn(state, content);
  stepStones(state, content);
  abrasives.raised.set(rising);
}
