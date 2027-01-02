import type { BuildingsLook, KeepsakesLook, SeaLook, ViewContent } from '../render/content';
import type { SecondLook } from '../render/second-cubes';
import type { BuildingsContent, Content, RockLayer, SeaBed, SwellContent, UpgradesContent } from '../sim/content';
import type { IdleContent } from '../sim/idle';
import type { ScreenContent } from '../ui/content';
import abrasives from './abrasives.json';
import bed from './bed.json';
import boulders from './boulders.json';
import buildingList from './buildings.json';
import camera from './camera.json';
import cliff from './cliff.json';
import cloud from './cloud.json';
import controls from './controls.json';
import effects from './effects.json';
import hamletList from './hamlets.json';
import hud from './hud.json';
import keepsakeList from './keepsakes.json';
import idleList from './idle.json';
import kelp from './kelp.json';
import land from './land.json';
import layers from './layers.json';
import loop from './loop.json';
import memory from './memory.json';
import moon from './moon.json';
import reef from './reef.json';
import resonance from './resonance.json';
import sand from './sand.json';
import saving from './save.json';
import seaList from './seas.json';
import secondMoon from './second.json';
import sleep from './sleep.json';
import spray from './spray.json';
import start from './start.json';
import text from './text.json';
import upgradeRows from './upgrades.json';
import wallList from './wall.json';
import water from './water.json';

/** One sea as it is written in seas.json: all that makes it different from the others. */
interface Sea extends SeaLook {
  readonly id: string;
  readonly bed: SeaBed;
  readonly swell?: SwellContent;
  readonly ore: Content['layers']['ore'];
  readonly layers: readonly (RockLayer & SeaLook['layers'][number])[];
}
const list: readonly Sea[] = seaList;
// The build checks the file, so the currencies in it are known ones. See tools/content/check.ts.
const upgrades = upgradeRows as UpgradesContent;
// The lists of three numbers in it are read as lists of any length. tests/sim/building-shapes.test.ts checks them.
const buildings = buildingList as unknown as BuildingsContent & BuildingsLook;

const { look: hamletLook, ...hamlets } = hamletList;

/** All keepsakes, by their numbers: the set of the first sea, then of the second and the third. */
export const keepsakes: KeepsakesLook = keepsakeList as unknown as KeepsakesLook;
/** How many there are in the set of each sea. */
const SET = keepsakeList.sets[0]!.length;

const { look: wallLook, ...wall } = wallList;
const { look: secondColours, ...second } = secondMoon;
// Each colour in it is a list of three numbers. tests/render/second-cubes.test.ts checks them.
const secondLook = secondColours as unknown as SecondLook;

/** The numbers of sea number `k`. Most are the same in all of them. */
const seaOf = (sea: Sea, k: number, next: Content | null): Content => ({
  sea: k,
  // The second wall is not in the game yet, nor is what holds the third sea.
  wall: k === 0 ? wall : null,
  way: k === 1 ? wall : null,
  next,
  seaBed: sea.bed,
  swell: sea.swell ?? null,
  layers: { ...layers, ore: sea.ore, list: sea.layers },
  // Those of the other seas are towns, which are not in the game yet.
  hamlets: k === 0 ? hamlets : { ...hamlets, rows: [], layouts: [] },
  land, bed, boulders, buildings, reef, kelp, cloud, moon, second, water, cliff, sand, resonance, sleep, abrasives, upgrades,
  memory: { ...memory, unlocked: false },
  keepsakes: {
    first: k * SET, size: SET, total: seaList.length * SET, bonus: keepsakeList.bonus, ...keepsakeList.leaves,
  },
});

/** The numbers of each sea, from the first to the third. Each knows the one behind it. */
export const seas: readonly Content[] = list.reduceRight<Content[]>(
  (behind, sea, k) => [seaOf(sea, k, behind[0] ?? null), ...behind], [],
);

/** The first sea, where a new game begins. */
export const content: Content = seas[0]!;

/** What is earned with nobody there. */
export const idle: IdleContent = idleList;

/** Numbers that only change what is drawn. */
export const view: ViewContent = {
  camera, effects, spray, boulder: boulders.colour, placedBoulder: boulders.placedColour, reef, kelp, buildings, second: secondLook,
  hamlets: { look: hamletLook, seas }, wall: { ...wall, look: wallLook }, keepsakes, abrasives, seas: list,
};

/** Numbers and words of the page around the game. */
export const screen: ScreenContent = { loop, start, controls, hud, saving, text };
