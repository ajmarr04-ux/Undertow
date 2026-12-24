import { content } from '../../src/content';
import { NX, ROWS_PER_METRE, TILES } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { layerAtDepth } from '../../src/sim/land';
import { Sim } from '../../src/sim/sim';
import { createAwake, wakeTiles } from '../../src/sim/sleep';
import { createState } from '../../src/sim/state';

/** `moon.mass` at level 10: 5% more pull for each level. */
const MASS = 1 + 10 * 0.05;
/** A streak of up to 16 steps, which is a multiplier of up to ×5. */
const RESONANCE = 4;

const { cliff, layers, moon, sleep } = content;
const UPGRADED = { ...moon, pull: { ...moon.pull, height: moon.pull.height * MASS } };

/**
 * A bay to time. A busy one belongs to a player with several upgrades, on the beat in front of the
 * middle of the coast: the moon swings between the rows it drifts between by itself, and each half
 * swing takes half the slosh time that resonance measures. A quiet one is a new game where the moon
 * is held where it started.
 */
export class Bay {
  readonly sim: Sim;
  slabs = 0;
  /** Added up over the steps, for averages. */
  multiplier = 0;
  steps = 0;
  private readonly busy: boolean;
  private readonly input = { held: true, moveX: 0, moveZ: 0 };
  private readonly awake = createAwake();
  private toCoast = false;
  private turnAt = 0;

  /**
   * `metres` is how far the coast has been carved. The rock there wears as fast as the first chalk
   * does, as it will for a player with the upgrades of that time, so that it falls and slumps.
   */
  constructor(coast: number, busy: boolean, sleeping: boolean, metres = 0) {
    const rows = metres * ROWS_PER_METRE;
    const { undercut } = cliff;
    const { hardness } = layers.list[layerAtDepth(layers, rows)]!;
    const numbers: Content = {
      ...content,
      cliff: { ...cliff, undercut: { ...undercut, rate: undercut.rate * hardness } },
      moon: busy ? UPGRADED : moon,
      sleep: { ...sleep, enabled: sleeping },
    };
    this.sim = new Sim(numbers, createState(numbers, coast, rows));
    this.sim.state.resonance.level = busy ? RESONANCE : 0;
    this.busy = busy;
  }

  /** Plays one step. Returns how many milliseconds the simulation took. */
  step(): number {
    const { sim, input } = this;
    const { moon: at, resonance, tick } = sim.state;
    if (this.busy) {
      if (tick >= this.turnAt) {
        this.toCoast = !this.toCoast;
        this.turnAt = tick + resonance.slosh / 2;
      }
      const { middle, sway } = moon.drift.z;
      input.moveX = NX / 2 - at.targetX;
      input.moveZ = middle + (this.toCoast ? sway : -sway) - at.targetZ;
    }
    const start = performance.now();
    const events = sim.step(input, NO_COMMANDS);
    const took = performance.now() - start;
    for (let k = 0; k < events.length; k++) if (events[k]!.type === 'slab') this.slabs++;
    this.multiplier += sim.state.multiplier;
    this.steps++;
    return took;
  }

  /** Share of the tiles that will sleep in the next step. */
  asleep(): number {
    wakeTiles(this.sim.state, sleep, this.awake);
    return 1 - this.awake.count / TILES;
  }
}

const NO_COMMANDS: never[] = [];
