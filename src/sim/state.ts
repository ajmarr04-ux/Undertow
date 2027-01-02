import { N, TILES, Z0 } from './constants';
import type { Content } from './content';
import { clearBuildings, createBuildings, type Buildings } from './buildings';
import { clearBoulders, createBoulders, type Boulders } from './boulders';
import { clearKelp, createKelp, type Kelp } from './kelp';
import { createKeepsakes } from './keepsakes';
import { clearFlick, createFlick, type Flick } from './flick';
import { createHamlets, settleCoast, type Hamlets } from './hamlets';
import { buildLand, layerAtDepth } from './land';
import { clearPlaced, createPlaced, type Placed } from './placed';
import { clearMemory, createMemory, type TideMemory } from './memory';
import { resetMoon, type Moon } from './moon';
import { createRandom, seedRandom } from './random';
import { clearReefs, createReefs, type Reefs } from './reefs';
import { createResonance, resetResonance, type Resonance } from './resonance';
import { clearSecond, createSecond, type SecondMoon } from './second';
import { createLevels, setLevels } from './upgrades';
import { createCrossing, resetCrossing, wallFor, type Crossing } from './wall';
import { clearAbrasives, createAbrasives, type Abrasives } from './stones';
import { clearWood, createWood, type Wood } from './wood';

/**
 * One value per column, at index `z * NX + x`, so neighbours along the coast sit side by side in
 * memory. The arrays are made once and reused for good. Never replace one: write into it.
 */
export interface World {
  /** Height of the bed that nothing can erode. */
  readonly floor: Float32Array;
  /** Top of the solid rock. Equal to `floor` where there is none. */
  readonly rock: Float32Array;
  /** Depth of loose sand on the rock. */
  readonly sand: Float32Array;
  /** Gold share of that sand. */
  readonly gold: Float32Array;
  /** Hanging cap over an undercut notch. Both are 0 where there is no cap. */
  readonly capBottom: Float32Array;
  readonly capTop: Float32Array;
  /** Fall speed of the cap. 0 while it hangs. */
  readonly capSpeed: Float32Array;
  /** Rock health: 1 is whole, 0 is broken through. */
  readonly health: Float32Array;
  /** Rock type, as a layer number. 0 is the first layer. */
  readonly rockType: Uint8Array;
  readonly ore: Float32Array;
  /** How much of `rock` is a boulder that lies on it. 0 where there is none. */
  readonly boulder: Float32Array;
  /** How much of `rock` is the coral of a reef. Never where there is a boulder. */
  readonly coral: Float32Array;
  /** How much of `rock` is a building of stone that has sunk. Below any boulder or coral on it. */
  readonly ruin: Float32Array;
  /** How much of `rock` is a post of a jetty. Never where there is any of the three before. */
  readonly post: Float32Array;
  /** The bed the water feels. It follows `rock + sand`, but smoothly. */
  readonly bed: Float32Array;
  /** Water depth above `bed`. */
  readonly water: Float32Array;
  /** Water speed across the edge shared with column x - 1. */
  readonly flowX: Float32Array;
  /** Water speed across the edge shared with row z - 1. */
  readonly flowZ: Float32Array;
  /** How hard the water has hit here lately. It wears rock. */
  readonly energy: Float32Array;
  readonly foam: Float32Array;
  /** How much mud is in the water, from 0 to 1. */
  readonly cloud: Float32Array;
}

/** Everything the simulation knows. `hashState` covers every field, including ones added later. */
export interface GameState {
  /** Unsigned 32-bit. Decides the coast and the random numbers. */
  seed: number;
  /** Steps of 1/60 s since the world was built. */
  tick: number;
  /** The sea the coast is in, counted from 0. */
  sea: number;
  /** Rows the land has slid toward the deep. Below 0 while the coast of a new sea comes in. */
  offset: number;
  /** The rock layer the average cliff face has reached. */
  layer: number;
  /** Sand and gold earned. */
  sand: number;
  gold: number;
  /** Reefs make them. */
  pearls: number;
  /** Nothing earns these yet. */
  phases: number;
  /** Level of each upgrade, by its ID. See upgrades.ts. */
  readonly upgrades: Record<string, number>;
  /** What the rhythm multiplies by. Resonance sets it in every step. */
  multiplier: number;
  /** For how many steps each tile has been calm, up to `sleep.after`. See sleep.ts. */
  readonly calm: Uint8Array;
  /** State of the random generator. See random.ts. */
  readonly rng: Int32Array;
  readonly moon: Moon;
  readonly flick: Flick;
  /** The second moon, and the circle she runs on. */
  readonly second: SecondMoon;
  readonly resonance: Resonance;
  readonly boulders: Boulders;
  readonly placed: Placed;
  readonly reefs: Reefs;
  readonly kelp: Kelp;
  readonly buildings: Buildings;
  readonly wood: Wood;
  readonly hamlets: Hamlets;
  readonly memory: TideMemory;
  /** 1 for each keepsake that has been found, by its number. See keepsakes.ts. */
  readonly keepsakes: Uint8Array;
  /** The wall at the end of the sea, and the way through it. See crossing.ts. */
  readonly crossing: Crossing;
  /** Stones, the iron ball and the sill. See stones.ts. */
  readonly abrasives: Abrasives;
  readonly world: World;
}

/** Makes the state and all its arrays. Call it once, then use `buildWorld` to start again. */
export function createState(content: Content, seed: number, offset = 0): GameState {
  const column = (): Float32Array => new Float32Array(N);
  const state: GameState = {
    seed: 0,
    tick: 0,
    sea: 0,
    offset: 0,
    layer: 0,
    sand: 0,
    gold: 0,
    pearls: 0,
    phases: 0,
    upgrades: createLevels(content.upgrades),
    multiplier: 1,
    calm: new Uint8Array(TILES),
    rng: createRandom(),
    moon: { x: 0, z: 0, speedX: 0, speedZ: 0, targetX: 0, targetZ: 0, idle: 0 },
    flick: createFlick(),
    second: createSecond(),
    resonance: createResonance(),
    boulders: createBoulders(content.boulders),
    placed: createPlaced(content.boulders),
    reefs: createReefs(content.reef),
    kelp: createKelp(content.kelp),
    buildings: createBuildings(content.buildings),
    wood: createWood(content.buildings),
    hamlets: createHamlets(content.hamlets),
    memory: createMemory(content.memory, content.resonance),
    keepsakes: createKeepsakes(content),
    crossing: createCrossing(),
    abrasives: createAbrasives(content.abrasives),
    world: {
      floor: column(),
      rock: column(),
      sand: column(),
      gold: column(),
      capBottom: column(),
      capTop: column(),
      capSpeed: column(),
      health: column(),
      rockType: new Uint8Array(N),
      ore: column(),
      boulder: column(),
      coral: column(),
      ruin: column(),
      post: column(),
      bed: column(),
      water: column(),
      flowX: column(),
      flowZ: column(),
      energy: column(),
      foam: column(),
      cloud: column(),
    },
  };
  buildWorld(state, content, seed, offset);
  return state;
}

/** Starts a fresh coast in the arrays `state` already has. Nothing of the old one is left. */
export function buildWorld(state: GameState, content: Content, seed: number, offset = 0): void {
  state.seed = seed >>> 0;
  state.tick = 0;
  state.sea = content.sea;
  state.offset = offset;
  state.layer = layerAtDepth(content.layers, offset);
  state.sand = 0;
  state.gold = 0;
  state.pearls = 0;
  state.phases = 0;
  setLevels(state, {});
  state.multiplier = 1;
  state.calm.fill(0);
  seedRandom(state.rng, state.seed);
  resetMoon(state.moon, content.moon);
  clearFlick(state.flick);
  clearSecond(state.second);
  resetResonance(state.resonance, content.resonance);
  clearBoulders(state.boulders);
  clearPlaced(state.placed);
  clearReefs(state.reefs);
  clearKelp(state.kelp);
  clearBuildings(state.buildings);
  clearWood(state.wood);
  clearMemory(state.memory);
  state.keepsakes.fill(0);
  for (const array of Object.values(state.world) as (Float32Array | Uint8Array)[]) array.fill(0);
  resetCrossing(state, content, wallFor(content, offset, Z0));
  buildLand(state.world, content, state.seed, offset, state.crossing.wall);
  settleCoast(state, content);
  clearAbrasives(state, content);
}
