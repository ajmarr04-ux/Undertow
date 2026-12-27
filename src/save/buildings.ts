import { NX, NZ, TICKS_PER_SECOND } from '../sim/constants';
import type { BuildingsContent } from '../sim/content';
import { BUILDING_ARRAYS, clearBuildings, weigh, type Buildings } from '../sim/buildings';
import type { GameState } from '../sim/state';
import { clearWood, mostWood, WOOD_ARRAYS, type Wood } from '../sim/wood';
import { crc32, packChars, unpackChars } from './bytes';

// The buildings in a save, and the pieces that float: every number of each, to the last bit. There can be hundreds
// of them, so they are packed as the coast is: how many there are of both, and then their arrays one after another,
// a word of 32 bits for each number. They have a check of their own, and damage to them costs nothing else. What has
// sunk is not here, as it is a part of the rock of the coast.

export interface SavedBuildings {
  readonly check: number;
  readonly data: string;
}

type Column = Uint8Array | Int32Array | Float32Array;

/** The arrays of both, in the order of the save. */
function columnsOf(buildings: Buildings, wood: Wood): { column: Column; count: number }[] {
  return [
    ...BUILDING_ARRAYS.map((name) => ({ column: buildings[name], count: buildings.count })),
    ...WOOD_ARRAYS.map((name) => ({ column: wood[name], count: wood.count })),
  ];
}

export function takeBuildings({ buildings, wood }: Pick<GameState, 'buildings' | 'wood'>): SavedBuildings {
  const words = new Int32Array(2 + BUILDING_ARRAYS.length * buildings.count + WOOD_ARRAYS.length * wood.count);
  const floats = new Float32Array(words.buffer);
  words.set([buildings.count, wood.count]);
  let at = 2;
  for (const { column, count } of columnsOf(buildings, wood)) {
    (column instanceof Float32Array ? floats : words).set(column.subarray(0, count), at);
    at += count;
  }
  return { check: crc32(new Uint8Array(words.buffer)), data: packChars(new Uint16Array(words.buffer)) };
}

const between = (least: number, most: number) => (v: number) => v >= least && v <= most;
const whole = (least: number, most: number) => (v: number) => Number.isInteger(v) && v >= least && v <= most;
/** Nothing is so high or so fast. */
const FAR = 1000;
const speed = between(-FAR, FAR);
const side = between(-1.001, 1.001);
const any = whole(-(2 ** 31), 2 ** 31 - 1);

/** What has been read, a list of numbers for each building and for each piece. */
export interface ReadBuildings {
  readonly buildings: readonly (readonly number[])[];
  readonly wood: readonly (readonly number[])[];
}

/** Reads the buildings of a save. Null when anything about them is wrong. */
export function readBuildings(value: unknown, content: BuildingsContent): ReadBuildings | null {
  if (typeof value !== 'object' || value === null) return null;
  const { check, data } = value as Record<string, unknown>;
  if (typeof data !== 'string') return null;
  const halves = unpackChars(data);
  if (!halves || halves.length % 2 !== 0 || halves.length < 4) return null;
  if (crc32(new Uint8Array(halves.buffer)) !== check) return null;
  const words = new Int32Array(halves.buffer);
  const floats = new Float32Array(halves.buffer);
  const [houses, pieces] = words as unknown as [number, number];
  if (!whole(0, content.most)(houses) || !whole(0, mostWood(content))(pieces)) return null;
  if (words.length !== 2 + BUILDING_ARRAYS.length * houses + WOOD_ARRAYS.length * pieces) return null;

  const { styles, fall, wood } = content;
  const houseSound: Record<(typeof BUILDING_ARRAYS)[number], (v: number) => boolean> = {
    style: whole(0, styles.length - 1), size: whole(0, FAR), look: any,
    x: whole(0, NX - 1), z: whole(0, NZ - 1), base: between(-FAR, FAR), home: whole(0, 1),
    falling: whole(0, fall.longest * TICKS_PER_SECOND + 1),
    midX: between(0, NX), midY: between(-FAR, FAR), midZ: between(0, NZ), tilt: between(0, fall.tip.most + 0.001),
    headX: side, headZ: side, spin: speed, slide: speed, down: speed,
  };
  const pieceSound: Record<(typeof WOOD_ARRAYS)[number], (v: number) => boolean> = {
    kind: whole(0, content.pieces.length - 1), look: any,
    // Exactly at the far edge there is no column.
    x: (v) => v >= 0 && v < NX, y: between(-FAR, FAR), z: (v) => v >= 0 && v < NZ,
    alongX: speed, alongZ: speed, down: speed, turn: Number.isFinite, gold: between(0, FAR),
    age: whole(0, (wood.floats + wood.sinks) * TICKS_PER_SECOND + 1),
  };
  const isWhole = new Set<string>(['style', 'size', 'look', 'x', 'z', 'home', 'falling']);
  const isWholePiece = new Set<string>(['kind', 'look', 'age']);
  let at = 2;
  let sound = true;
  const readList = <Name extends string>(
    names: readonly Name[], count: number, wholes: ReadonlySet<string>, checks: Record<Name, (v: number) => boolean>,
  ): number[][] => {
    const list = Array.from({ length: count }, (): number[] => []);
    for (const name of names) {
      for (let k = 0; k < count; k++) {
        const v = (wholes.has(name) ? words : floats)[at++]!;
        sound &&= checks[name](v);
        list[k]!.push(v);
      }
    }
    return list;
  };
  const buildings = readList(BUILDING_ARRAYS, houses, isWhole, houseSound);
  const read = { buildings, wood: readList(WOOD_ARRAYS, pieces, isWholePiece, pieceSound) };
  const stands = buildings.every(([style, size, , x, z]) => {
    const footprint = sound && styles[style!]!.sizes[size!];
    return footprint && x! + footprint.wide <= NX && z! + footprint.deep <= NZ;
  });
  return sound && stands ? read : null;
}

/** Whether what `takeBuildings` gave can be read again. */
export const isSoundBuildings = (saved: SavedBuildings, content: BuildingsContent): boolean =>
  readBuildings(saved, content) !== null;

/** Puts them on the coast that is in `state`, or none for null. No two can stand in the same place. */
export function applyBuildings(state: GameState, saved: ReadBuildings | null, content: BuildingsContent): void {
  const { buildings, wood } = state;
  clearBuildings(buildings);
  clearWood(wood);
  if (!saved) return;
  for (const numbers of saved.buildings) {
    const k = buildings.count;
    BUILDING_ARRAYS.forEach((name, n) => (buildings[name][k] = numbers[n]!));
    const { weight, sizes } = content.styles[buildings.style[k]!]!;
    const { wide, deep } = sizes[buildings.size[k]!]!;
    if (buildings.falling[k] === 0) {
      const taken = Array.from({ length: deep }, (_, r) => (buildings.z[k]! + r) * NX + buildings.x[k]!).some((from) =>
        buildings.over.subarray(from, from + wide).some((v) => v !== 0),
      );
      if (taken) {
        for (const name of BUILDING_ARRAYS) buildings[name][k] = 0;
        continue;
      }
      weigh(buildings, content, k, weight);
    }
    buildings.count++;
  }
  saved.wood.forEach((numbers, k) => WOOD_ARRAYS.forEach((name, n) => (wood[name][k] = numbers[n]!)));
  wood.count = saved.wood.length;
}
