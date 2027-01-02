import { DT, NX } from './constants';
import type { MoonContent, SecondContent } from './content';
import { limited } from './limit';
import type { GameState } from './state';

// The second moon, spec 6.6. She runs on a circle by herself, at a steady pace, and the player says where that is and
// how wide. She pulls on the water just as the first one does, with a share of its strength. All else follows from that:
// one alone carries a low swell along, as she goes too slowly to throw the water.
//
// While the two are in line, more and more of her pull goes with the first moon, wherever that swings, and it goes back
// to her when they part. So a swing that begins in line throws the water with both: that is a spring tide. She comes
// round in less than two beats of the sea, so now and then they meet by chance, and someone who swings a little quicker
// than the sea and looks out for her can meet her in every second swing.
//
// The streak is the player's own. Resonance is told how high her pull alone holds the water, and does not hear that.

export interface SecondMoon {
  /** 1 once she is there. Without her nothing here touches the water or anything else. */
  out: number;
  /** Where she is. */
  x: number;
  z: number;
  /** The circle that she runs on: the column and the row of its middle, and how wide it is from there. */
  orbitX: number;
  orbitZ: number;
  radius: number;
  /** The one that the player wants. Hers goes there slowly, so that no hand can throw the water with her. */
  wantX: number;
  wantZ: number;
  wantRadius: number;
  /** How much of a round is done, from 0 to 1. At 0 she is at the right end, and on her way to the cliff. */
  turn: number;
  /** How much of her pull there is yet, from 0 to 1. It comes up with her. */
  rise: number;
  /** How much of that goes with the first moon, from 0 to 1. */
  joined: number;
  /** The same, as the water has felt it over the last part of a swing. */
  tide: number;
  /** Steps for which the bay still swings from the last spring tide. */
  echo: number;
}

/** In the order of a save. */
export const SECOND_FIELDS = [
  'out', 'x', 'z', 'orbitX', 'orbitZ', 'radius', 'wantX', 'wantZ', 'wantRadius', 'turn', 'rise', 'joined', 'tide', 'echo',
] as const satisfies readonly (keyof SecondMoon)[];

export const createSecond = (): SecondMoon => ({
  out: 0, x: 0, z: 0, orbitX: 0, orbitZ: 0, radius: 0, wantX: 0, wantZ: 0, wantRadius: 0,
  turn: 0, rise: 0, joined: 0, tide: 0, echo: 0,
});

export function clearSecond(second: SecondMoon): void {
  for (let n = 0; n < SECOND_FIELDS.length; n++) second[SECOND_FIELDS[n]!] = 0;
}

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

/**
 * The circle nearest to the one asked for that lies over the water, in `out`: column, row and radius. A wide one is moved
 * as a whole and not cut, so it stays a circle.
 */
export function orbitWithin({ least, most, edge, cliff }: SecondContent['orbit'], x: number, z: number, radius: number, out: Float64Array): void {
  const wide = clamp(radius, least, most);
  out[0] = clamp(x, edge + wide, NX - edge - wide);
  out[1] = clamp(z, edge + wide, cliff - wide);
  out[2] = wide;
}

const found = new Float64Array(3);

/** Gives her another circle, as near to the one asked for as there can be. Returns whether she is there to take it. */
export function setOrbit({ second }: GameState, { orbit }: SecondContent, x: number, z: number, radius: number): boolean {
  if (second.out === 0 || !Number.isFinite(x + z + radius)) return false;
  orbitWithin(orbit, x, z, radius, found);
  second.wantX = found[0]!;
  second.wantZ = found[1]!;
  second.wantRadius = found[2]!;
  return true;
}

/** Puts her over the sea, on a circle around column `x`. */
function bringOut(second: SecondMoon, { orbit }: SecondContent, x: number): void {
  clearSecond(second);
  orbitWithin(orbit, x, orbit.start.z, orbit.start.radius, found);
  second.out = 1;
  second.orbitX = second.wantX = found[0]!;
  second.orbitZ = second.wantZ = found[1]!;
  second.radius = second.wantRadius = found[2]!;
}

/** Moves her circle toward the one that is wanted, by at most `speed` columns a second. */
function driftOrbit(second: SecondMoon, { speed }: SecondContent['orbit']): void {
  const x = second.wantX - second.orbitX;
  const z = second.wantZ - second.orbitZ;
  const wider = second.wantRadius - second.radius;
  const far = Math.sqrt(x * x + z * z + wider * wider);
  if (far === 0) return;
  const most = speed * DT;
  const share = far <= most ? 1 : most / far;
  second.orbitX = share === 1 ? second.wantX : second.orbitX + x * share;
  second.orbitZ = share === 1 ? second.wantZ : second.orbitZ + z * share;
  second.radius = share === 1 ? second.wantRadius : second.radius + wider * share;
}

/** Moves her on by one step, once the first moon has moved. She comes up before that one when she has just been bought. */
export function stepSecond({ sea, second, moon, resonance }: GameState, content: SecondContent): void {
  if (content.count === 0 || sea < content.sea) return;
  if (second.out === 0) bringOut(second, content, moon.x);
  const { line } = content;
  const { slosh } = resonance;
  second.rise = Math.min(1, second.rise + DT / content.rises);
  driftOrbit(second, content.orbit);
  second.turn += 1 / (content.beats * slosh);
  if (second.turn >= 1) second.turn -= 1;
  const angle = 2 * Math.PI * second.turn;
  second.x = second.orbitX + second.radius * Math.cos(angle);
  second.z = second.orbitZ + second.radius * Math.sin(angle);

  const x = second.x - moon.x;
  const z = second.z - moon.z;
  const inLine = x * x + z * z <= line.columns * line.columns;
  second.joined = inLine
    ? Math.min(1, second.joined + 1 / (line.joins * slosh))
    : Math.max(0, second.joined - 1 / (line.parts * slosh));
  second.tide += (second.joined - second.tide) / (line.lags * slosh);
  if (second.echo > 0) second.echo--;
}

/**
 * Whether the water that the moons now throw at the coast is a spring tide. What strikes the cliff in such a step is one
 * that both have raised. See `SpringEvent` in sim.ts for the crests.
 */
export const isSpringTide = ({ second }: GameState, { line }: SecondContent): boolean =>
  second.out === 1 && second.tide >= line.spring;

/** A strong crest has reached the coast. Returns whether it was a spring tide, and if so the bay goes on swinging from it. */
export function noteCrest(state: GameState, content: SecondContent): boolean {
  if (!isSpringTide(state, content)) return false;
  state.second.echo = Math.round(content.heard.echoes * state.resonance.slosh);
  return true;
}

/** What both moons do to the water in a step. Worked out from the state each time, so it is not part of it. */
export interface Pulls {
  /** Whether there is a second moon. If not, the rest means nothing. */
  any: boolean;
  /** The height that the first moon pulls with, and what goes with it of the second one. */
  first: number;
  /** What she pulls with where she is, and where that is. */
  second: number;
  x: number;
  z: number;
  /** How much of `first` is hers, and where that is. */
  shared: number;
  firstX: number;
  firstZ: number;
  radius: number;
  /** See `SecondContent`. */
  without: number;
}

export const createPulls = (): Pulls => ({
  any: false, first: 0, second: 0, x: 0, z: 0, shared: 0, firstX: 0, firstZ: 0, radius: 1, without: 1,
});

/**
 * Works out `pulls` once both moons have moved. Neither one of them nor both pull harder than is safe for the water.
 * `strength` is that of the first moon, from `strengthOf`.
 */
export function aimPulls(
  { second, moon, multiplier }: GameState, { share, safe, heard }: SecondContent, pull: MoonContent['pull'], strength: number,
  pulls: Pulls,
): void {
  pulls.any = second.out === 1;
  if (!pulls.any) return;
  const full = pull.height * (1 + (multiplier - 1) * pull.perMultiplier);
  const alone = pull.height * strength;
  // What she brings of her own, which is less when the first one pulls nearly as hard as the bay can bear.
  const hers = limited(full * (1 + share * second.rise), safe) - alone;
  pulls.first = alone + hers * second.joined;
  pulls.second = hers * (1 - second.joined);
  pulls.x = second.x;
  pulls.z = second.z;
  pulls.shared = pulls.first - alone;
  pulls.firstX = moon.x;
  pulls.firstZ = moon.z;
  pulls.radius = pull.radius;
  pulls.without = heard.without;
}

/** How much higher the water at column `x`, row `z` stands because of her, and what goes on of that, as `without` says. */
export function liftOf({ second, x: hereX, z: hereZ, shared, firstX, firstZ, radius, without }: Pulls, x: number, z: number): number {
  const along = (x - hereX) / radius;
  const across = (z - hereZ) / radius;
  const byFirst = (x - firstX) / radius;
  const acrossFirst = (z - firstZ) / radius;
  return without * (
    second * Math.exp(-along * along - across * across) +
    shared * Math.exp(-byFirst * byFirst - acrossFirst * acrossFirst)
  );
}
