import type { Content } from '../sim/content';
import type { GameState } from '../sim/state';
import { decodeAbrasives, encodeAbrasives } from './abrasives';
import { isSoundAway, readAway, type Away } from './away';
import { isSoundBuildings, readBuildings, takeBuildings } from './buildings';
import { crcOfText } from './bytes';
import { decodeCoast, encodeSoundCoast, offsetOf, type Coast } from './coast';
import type { SaveContent } from './content';
import { saveWithoutCrabs } from './crabs';
import { canStandAlone, isSoundCrossing, takeCrossing } from './crossing';
import { isSoundHamlets, takeHamlets } from './hamlets';
import { allOf, isSoundKeepsakes } from './keepsakes';
import { isSoundKelp, takeKelp } from './kelp';
import { isSoundMemory, takeMemory, type SavedMemory } from './memory';
import { isSoundPlaced, takePlaced } from './placed';
import { isSoundReefs, takeReefs } from './reefs';
import { isSoundSecond, takeSecond } from './second';
import { knownFrom, readLearned } from './learned';
import { isObject, newProgress, readProgress, type Progress } from './progress';
import type { Packed } from './words';

// A save is JSON, so that one that was cut off cannot be read at all:
//   { app, version, view, progress, check, away, awayCheck, coast: { check, data },
//     placed, placedCheck, reefs, reefsCheck, buildings: { check, data },
//     hamlets, hamletsCheck, memory, memoryCheck, learned, learnedCheck, keepsakes, keepsakesCheck,
//     crossing, crossingCheck, abrasives: { check, data }, kelp, kelpCheck, second, secondCheck }
// Progress, keepsakes, coast, the crossing, stones with the ball, placed boulders, reefs, kelp, the second moon, buildings, hamlets, the Tide memory, what is kept for the time away and what has been learned are checked apart,
// so that damage to one of the others leaves the progress whole. Every version to come keeps `app` and `version`, so that an
// older game knows to leave it alone.

export const VERSION = 16;
/** The first version with a wall at the end of the sea. */
const WALLED = 12;
const APP = 'undertow';

/** Enough to read and check a save. */
export interface SaveContext {
  readonly seas: readonly Content[];
  readonly limits: SaveContent;
  /** The coast that games began with before there were saves. */
  readonly firstSeed: number;
}

export interface Save {
  readonly progress: Progress;
  /** Name of the chosen camera view. */
  readonly view: string | null;
  /** Null when the coast is damaged, or was never saved. */
  readonly coast: Coast | null;
  /** Left out before version 2, and when it is damaged. */
  readonly away?: Away;
  /** The swings that the moon remembers. Null before version 8, and when they are damaged. */
  readonly memory: SavedMemory | null;
  /** What needs no more hints. Worked out from the progress before version 4, or when damaged. */
  readonly learned: readonly string[];
  /** It is from before there were keepsakes, and hamlets may have fallen in it. */
  readonly beforeKeepsakes?: true;
}

type Envelope = Record<string, unknown> & { readonly version: number };

/**
 * One step from each old version to the next. `MIGRATIONS[0]` takes version 0, the time before
 * saves, when only the camera view was kept, under `undertow.view`.
 */
const MIGRATIONS: readonly ((old: Envelope, context: SaveContext) => Envelope)[] = [
  ({ view }, { firstSeed }) => {
    const progress = newProgress(firstSeed);
    return { app: APP, version: 1, view, progress, check: crcOfText(JSON.stringify(progress)) };
  },
  // Version 2 added `away`. A version 1 save has no time in it, so it pays for none.
  (old) => ({ ...old, version: 2 }),
  // Version 3 added crabs. Version 14 takes them away.
  (old) => ({ ...old, version: 3 }),
  // Version 4 added `learned`. Without it, `readEnvelope` works it out.
  (old) => ({ ...old, version: 4 }),
  // Version 5 changed what a crab is.
  (old) => ({ ...old, version: 5 }),
  // Version 6 added `placed`, and `boulders` in the progress. Nobody could pick one up before.
  (old) => ({ ...old, version: 6 }),
  // Version 7 added `reefs`, and the coral of the coast. Nobody could buy a seed before.
  (old) => ({ ...old, version: 7 }),
  // Version 8 added `memory`. Nobody could buy it before, so no swing was kept.
  (old) => ({ ...old, version: 8 }),
  // Version 9 added `buildings`, and the ruins of the coast. No coast had any before.
  (old) => ({ ...old, version: 9 }),
  // Version 10 added `hamlets`, and the posts of the coast. Null says that no hamlet has been in sight yet, so that they
  // are on the land still to come. See applyHamlets.
  (old) => ({ ...old, version: 10, hamlets: null }),
  // Version 11 added `keepsakes`. Null says that the game had hamlets, and that those that fell left nothing. One from
  // before there were hamlets has nothing to make up for.
  (old) => ({ ...old, version: 11, keepsakes: old.hamlets === null ? undefined : null }),
  // Version 12 added `crossing`. No coast had a wall in it before, however far it had gone. See withCrossing.
  (old) => ({ ...old, version: 12 }),
  // Version 13 added `abrasives`. No game had a stone or the ball before.
  (old) => ({ ...old, version: 13 }),
  // Version 14 has no crabs, and pays back what they cost. See crabs.ts.
  (old, { seas }) => ({ ...old, version: 14, ...saveWithoutCrabs(old, seas[0]!.boulders.most) }),
  // Version 15 added `kelp`. Nobody could buy any before.
  (old) => ({ ...old, version: 15 }),
  // Version 16 added `second`. Nobody could buy her before.
  (old) => ({ ...old, version: 16 }),
];

export function migrate(old: Envelope, context: SaveContext): Envelope {
  let save = old;
  while (save.version < VERSION) save = MIGRATIONS[save.version]!(save, context);
  return save;
}

export type Read =
  | { readonly kind: 'ok'; readonly save: Save }
  /** Written by a newer game. It must be left as it is. */
  | { readonly kind: 'newer' }
  | { readonly kind: 'damaged' };

const DAMAGED: Read = { kind: 'damaged' };

/** The progress of a save, or null when it does not check or makes no sense. */
function checkedProgress({ progress, check }: Envelope, context: SaveContext): Progress | null {
  if (!isObject(progress) || crcOfText(JSON.stringify(progress)) !== check) return null;
  return readProgress(progress, context.seas, context.limits);
}

/** Whether progress can be read again once it is written. */
export function isReadable(progress: Progress, { seas, limits }: SaveContext): boolean {
  return readProgress(JSON.parse(JSON.stringify(progress)), seas, limits) !== null;
}

/**
 * A look at a save that is about to be written, without reading its coast: `whole` if it has one,
 * `bare` if it has none, and null if its progress could not be read again.
 */
export function checkSave(text: string, context: SaveContext): 'whole' | 'bare' | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!isObject(value) || value.app !== APP || value.version !== VERSION) return null;
    if (!checkedProgress(value as Envelope, context)) return null;
    return isObject(value.coast) ? 'whole' : 'bare';
  } catch {
    return null;
  }
}

/** Reads the save in `envelope`, which may be of an old version. */
function readEnvelope(envelope: Envelope, context: SaveContext): Read {
  const migrated = migrate(envelope, context);
  const progress = checkedProgress(migrated, context);
  if (!progress) return DAMAGED;
  const { view, coast, away, awayCheck } = migrated;
  const { learned, learnedCheck, placed, placedCheck, reefs, reefsCheck } = migrated;
  const { memory, memoryCheck, buildings, hamlets, hamletsCheck, keepsakes, keepsakesCheck } = migrated;
  const shelved =
    keepsakes !== undefined &&
    crcOfText(JSON.stringify(keepsakes)) === keepsakesCheck &&
    isSoundKeepsakes(keepsakes, context.limits);
  const content = context.seas[progress.sea]!;
  const land = withCrossing(readCoast(coast, content), migrated, content, envelope.version < WALLED);
  // Without its coast no boulder can lie anywhere. All of them are in the hand then. See placed.ts.
  const lying =
    land !== null &&
    placed !== undefined &&
    crcOfText(JSON.stringify(placed)) === placedCheck &&
    isSoundPlaced(placed, content.boulders);
  const growing =
    land !== null &&
    reefs !== undefined &&
    crcOfText(JSON.stringify(reefs)) === reefsCheck &&
    isSoundReefs(reefs, content.reef);
  const { kelp, kelpCheck } = migrated;
  const swaying =
    land !== null &&
    kelp !== undefined &&
    crcOfText(JSON.stringify(kelp)) === kelpCheck &&
    isSoundKelp(kelp, content.kelp);
  const { second, secondCheck } = migrated;
  const circling =
    land !== null &&
    second !== undefined &&
    crcOfText(JSON.stringify(second)) === secondCheck &&
    isSoundSecond(second, content.second);
  const built = land && readBuildings(buildings, content.buildings);
  const settled =
    hamlets === null ||
    (hamlets !== undefined && crcOfText(JSON.stringify(hamlets)) === hamletsCheck && isSoundHamlets(hamlets, content));
  const swung =
    memory !== undefined &&
    crcOfText(JSON.stringify(memory)) === memoryCheck &&
    isSoundMemory(memory, content);
  const thrown = land && decodeAbrasives(migrated.abrasives, content);
  const kept = away !== undefined && crcOfText(JSON.stringify(away)) === awayCheck;
  const told = learned !== undefined && crcOfText(JSON.stringify(learned)) === learnedCheck;
  const before = kept ? readAway(away) : undefined;
  return {
    kind: 'ok',
    save: {
      progress: { ...progress, keepsakes: allOf(progress.keepsakes, shelved ? keepsakes : []) },
      ...(keepsakes === null && { beforeKeepsakes: true as const }),
      learned:
        (told ? readLearned(learned) : null) ??
        knownFrom(progress, before?.touched ?? progress.sand > 0, context.limits),
      view: typeof view === 'string' ? view : null,
      coast: land && {
        ...land, ...(lying && { placed }), ...(growing && { reefs }), ...(swaying && { kelp }),
        ...(circling && { second }),
        ...(built && { buildings: built }), ...(settled && { hamlets }),
        ...(thrown && { abrasives: thrown }),
      },
      memory: swung ? memory : null,
      ...(before && { away: before }),
    },
  };
}

/**
 * The coast with the wall at its end, or on its way to the next sea. Null when that is damaged and the coast makes no
 * sense without it. It is then built again from the progress, in front of the wall or where the next sea begins. `before`
 * is for a save from before there were walls.
 */
function withCrossing(coast: Coast | null, { crossing, crossingCheck }: Envelope, content: Content, before: boolean): Coast | null {
  if (!coast) return null;
  const offset = offsetOf(coast);
  if (before) return offset >= 0 ? coast : null;
  const sound =
    crossing !== undefined &&
    crcOfText(JSON.stringify(crossing)) === crossingCheck &&
    isSoundCrossing(crossing, content, offset);
  if (sound) return { ...coast, crossing };
  return canStandAlone(content, offset) ? coast : null;
}

/** Null for a damaged coast, whatever is wrong with it, so that it never costs the progress. */
function readCoast(coast: unknown, content: Content): Coast | null {
  if (!isObject(coast) || typeof coast.data !== 'string' || typeof coast.check !== 'number') {
    return null;
  }
  try {
    return decodeCoast(coast as unknown as Packed, content);
  } catch {
    return null;
  }
}

/** Reads a save from storage. It never throws. */
export function readSave(text: string, context: SaveContext): Read {
  try {
    const value: unknown = JSON.parse(text);
    if (!isObject(value) || value.app !== APP) return DAMAGED;
    const { version } = value;
    if (!Number.isInteger(version) || (version as number) < 1) return DAMAGED;
    if ((version as number) > VERSION) return { kind: 'newer' };
    return readEnvelope(value as Envelope, context);
  } catch {
    return DAMAGED;
  }
}

/** The game before saves, from what it kept. */
export function readOldGame(view: string, context: SaveContext): Read {
  return readEnvelope({ version: 0, view }, context);
}

/** When the game in `text` was last running, or null. A quick look that reads nothing else. */
export function readMark(text: string): number | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!isObject(value) || value.app !== APP) return null;
    return readAway(value.away).at;
  } catch {
    return null;
  }
}

/** A coast that could not be read again is left out, so that it is never taken for a good one. */
export function writeSave(
  state: GameState,
  progress: Progress,
  view: string,
  context: SaveContext,
  away?: Away,
  learned?: readonly string[],
): string {
  const kept = away && isSoundAway(away) ? away : undefined;
  const content = context.seas[progress.sea] ?? context.seas[0]!;
  const lying = takePlaced(state.placed);
  const placed = isSoundPlaced(lying, content.boulders) ? lying : undefined;
  const growing = takeReefs(state.reefs);
  const reefs = isSoundReefs(growing, content.reef) ? growing : undefined;
  const swaying = takeKelp(state.kelp);
  const kelp = isSoundKelp(swaying, content.kelp) ? swaying : undefined;
  const circling = takeSecond(state.second);
  const second = isSoundSecond(circling, content.second) ? circling : undefined;
  const built = takeBuildings(state);
  const buildings = isSoundBuildings(built, content.buildings) ? built : undefined;
  const homes = takeHamlets(state);
  const hamlets = isSoundHamlets(homes, content) ? homes : undefined;
  const way = takeCrossing(state);
  const crossing = isSoundCrossing(way, content, state.offset) ? way : undefined;
  const swings = takeMemory(state.memory);
  const memory = isSoundMemory(swings, content) ? swings : undefined;
  const found = isSoundKeepsakes(progress.keepsakes, context.limits) ? progress.keepsakes : undefined;
  // One that makes no sense stays with the progress, which then does not check out.
  const rest = found ? { ...progress, keepsakes: [] } : progress;
  return JSON.stringify({
    app: APP,
    version: VERSION,
    view,
    progress: rest,
    check: crcOfText(JSON.stringify(rest)),
    away: kept,
    awayCheck: kept && crcOfText(JSON.stringify(kept)),
    coast: encodeSoundCoast(state, content),
    placed,
    placedCheck: placed && crcOfText(JSON.stringify(placed)),
    reefs,
    reefsCheck: reefs && crcOfText(JSON.stringify(reefs)),
    buildings,
    hamlets,
    hamletsCheck: hamlets && crcOfText(JSON.stringify(hamlets)),
    crossing,
    crossingCheck: crossing && crcOfText(JSON.stringify(crossing)),
    memory,
    memoryCheck: memory && crcOfText(JSON.stringify(memory)),
    learned,
    learnedCheck: learned && crcOfText(JSON.stringify(learned)),
    keepsakes: found,
    keepsakesCheck: found && crcOfText(JSON.stringify(found)),
    abrasives: encodeAbrasives(state, content),
    kelp,
    kelpCheck: kelp && crcOfText(JSON.stringify(kelp)),
    second,
    secondCheck: second === undefined ? undefined : crcOfText(JSON.stringify(second)),
  });
}
