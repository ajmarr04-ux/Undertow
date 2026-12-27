import { content } from '../../src/content';
import { stepCoast } from '../../src/sim/coast';
import { CLIFF_TOP, DEEP, NX, SEA } from '../../src/sim/constants';
import { EMPTY, FALLEN } from '../../src/sim/hamlets';
import type { Sim, SimEvent } from '../../src/sim/sim';
import type { GameState } from '../../src/sim/state';

export const HOLD = { held: true, moveX: 0, moveZ: 0 };

/** The face is past where it is kept, whatever the coast looks like. */
const always = { ...content, cliff: { ...content.cliff, slide: { ...content.cliff.slide, past: -Infinity } } };

/** The first row of the ground of hamlet `k`. */
export const frontOf = ({ hamlets, offset }: GameState, k: number): number => hamlets.row[k]! - offset;

/** Lets the land slide one row. */
export function slideRow(state: GameState): void {
  const { tick } = state;
  state.tick = 0;
  stepCoast(state, always);
  state.tick = tick;
}

/** Lets the land slide, without a wave, until the ground of hamlet `k` begins at row `front`. The sea then lies still. */
export function slideTo(state: GameState, k: number, front: number): void {
  while (frontOf(state, k) > front) slideRow(state);
  const { rock, sand, bed, water, flowX, flowZ } = state.world;
  for (let i = 0; i < rock.length; i++) {
    bed[i] = rock[i]! + sand[i]!;
    water[i] = Math.max(0, SEA - bed[i]!);
    flowX[i] = flowZ[i] = 0;
  }
}

/**
 * Takes the whole cliff before row `row` away, between columns `from` and `to`. The sea lies still where it was, as
 * no sea ever gets in there all at once.
 */
export function carveTo({ world }: GameState, row: number, from = 0, to = NX): void {
  for (let z = DEEP; z < row; z++) {
    for (let i = z * NX + from; i < z * NX + to; i++) {
      if (world.rock[i]! <= CLIFF_TOP && world.capTop[i] === 0) continue;
      world.bed[i] = world.floor[i]!;
      world.water[i] = SEA - world.floor[i]!;
      world.rock[i] = world.floor[i]!;
      world.health[i] = world.capTop[i] = world.capBottom[i] = world.capSpeed[i] = 0;
    }
  }
}

/**
 * Brings hamlet `k` to where it has all come, takes the cliff away up to its ground, and goes on until everybody has
 * left. Then the rest of the ground goes, and all of it falls. `during` is called after each step.
 */
export function seeOut(sim: Sim, k: number, during: (events: readonly SimEvent[]) => void = () => {}): void {
  const { state } = sim;
  const { hamlets } = state;
  slideTo(state, k, 70);
  const play = (stage: number): void => {
    for (let t = 0; hamlets.stage[k] !== stage; t++) {
      if (t > 60 * 60) throw new Error(`hamlet ${k} is at stage ${hamlets.stage[k]} for a minute`);
      during(sim.step(HOLD, []));
    }
  };
  carveTo(state, frontOf(state, k) - 5);
  play(EMPTY);
  carveTo(state, frontOf(state, k) + 30);
  play(FALLEN);
}
