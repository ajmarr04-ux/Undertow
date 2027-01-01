import { content, seas } from '../../src/content';
import { layBall } from '../../src/sim/ball';
import { placeRows } from '../../src/sim/building-rows';
import { clearBuildings } from '../../src/sim/buildings';
import { DT, NX, NZ, ROWS_PER_METRE, TILES } from '../../src/sim/constants';
import type { Content } from '../../src/sim/content';
import { LANTERN_ARRAYS, LIVED_IN, putUp } from '../../src/sim/hamlets';
import { buildJetty, liftJetties } from '../../src/sim/jetties';
import { layerAtDepth } from '../../src/sim/land';
import { kelpInHand, plantKelp } from '../../src/sim/kelp';
import { Sim } from '../../src/sim/sim';
import { putDown } from '../../src/sim/placed';
import { growTo, plant, sandForHeight } from '../../src/sim/reefs';
import { createAwake, wakeTiles } from '../../src/sim/sleep';
import { createState } from '../../src/sim/state';
import { addStone, next } from '../../src/sim/stones';

/** Levels of a player with several upgrades, whose swings the moon writes down. */
const LEVELS = { 'moon.mass': 10, 'memory.unlock': 1 };
/** Where all the boulders there can be lie: in one line, because that makes the most gaps, which is 5. */
const BOULDERS = { row: 32, columns: [-20, -12, -4, 4, 12, 20] } as const;
/** Grown reefs around them, as many as there are seeds, with the upgrades that let more of them grow. */
const REEFS = { row: 40, columns: [-28, -14, 0, 14, 28] } as const;
const REEF_LEVELS = { 'reef.seed': content.reef.most, 'reef.lime': 5, 'reef.spill': 1 };
/**
 * Two hamlets, the two largest, and the row where the ground of each begins. The cliff is near to one, which rings, and
 * the other has all come and has a new jetty. People walk slowly, so that they do for as long as it is measured.
 */
const HAMLETS = { leaving: { k: 4, row: 62 }, building: { k: 3, row: 78 }, pace: 0.15 } as const;
/** The iron ball, and the row before the middle where it lies at first. */
const BALL = { levels: { 'ball.iron': 1 }, row: 44 } as const;
/** Where all the kelp there can be is planted, beside the moon, between the reefs and the cliff and before the boulders. */
const KELP = { places: [[-36, 44], [-21, 44], [-7, 46], [7, 46], [36, 44], [50, 44]], levels: { 'kelp.patch': 6, 'kelp.glow': 4 } } as const;
/** A streak of up to 16 steps, which is a multiplier of up to ×5. */
const RESONANCE = 4;

const { cliff, hamlets, moon, sleep } = content;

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
  private busy: boolean;
  private readonly input = { held: true, moveX: 0, moveZ: 0 };
  private readonly awake = createAwake();
  private toCoast = false;
  private turnAt = 0;

  /**
   * `metres` is how far the coast has been carved. The rock there wears as fast as the first chalk
   * does, as it will for a player with the upgrades of that time, so that it falls and slumps. A busy
   * bay has every boulder and every reef there can be in front of the moon, but for `structures` as false. Hamlets come with the land, but for `settled` as false.
   * The metres are counted in `sea`, which is the first one but for the runs that say so.
   * With `stony` the iron ball lies there too, and it is up to `strew` to keep as many stones there as there can be.
   */
  constructor(coast: number, busy: boolean, sleeping: boolean, metres = 0, structures = busy, settled = true, stony = false, sea = 0) {
    const { layers } = seas[sea]!;
    const rows = metres * ROWS_PER_METRE;
    const { undercut } = cliff;
    const { hardness } = layers.list[layerAtDepth(layers, rows)]!;
    const numbers: Content = {
      ...seas[sea]!,
      cliff: { ...cliff, undercut: { ...undercut, rate: undercut.rate * hardness } },
      sleep: { ...sleep, enabled: sleeping },
      hamlets: {
        ...hamlets,
        ...(!settled && { rows: [], layouts: [] }),
        jetty: { ...hamlets.jetty, everySeconds: DT, trySeconds: DT },
        lanterns: { ...hamlets.lanterns, pace: HAMLETS.pace, haste: { ...hamlets.lanterns.haste, walk: 1, wait: 1 } },
      },
    };
    this.sim = new Sim(numbers, createState(numbers, coast, rows));
    this.sim.state.resonance.level = busy ? RESONANCE : 0;
    if (busy) Object.assign(this.sim.state.upgrades, LEVELS);
    if (structures) {
      const { state } = this.sim;
      for (const aside of BOULDERS.columns) {
        state.placed.hand++;
        putDown(state, numbers.boulders, NX / 2 + aside, BOULDERS.row);
      }
      Object.assign(state.upgrades, REEF_LEVELS);
      const reef = { ...numbers.reef, count: numbers.reef.most };
      REEFS.columns.forEach((aside, k) => {
        if (!plant(state, reef, NX / 2 + aside, REEFS.row)) throw new Error('no room for a reef');
        growTo(state, reef, k, sandForHeight(reef, reef.high));
      });
    }
    if (stony) {
      Object.assign(this.sim.state.upgrades, BALL.levels);
      if (!layBall(this.sim.state, { ...numbers.abrasives.ball, count: 1 }, NX / 2, BALL.row)) throw new Error('no room for the ball');
    }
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

  /** The hand lets go of the moon. In a busy bay she then repeats its last swings. */
  letGo(): void {
    this.busy = false;
    Object.assign(this.input, { held: false, moveX: 0, moveZ: 0 });
  }

  /** Throws flints into the water before the moon until there are as many as there can be. Returns how many that takes. */
  strew(): number {
    const { stones } = this.sim.state.abrasives;
    const missing = stones.kind.length - stones.count;
    for (let k = 0; k < missing; k++) {
      Object.assign(next, { x: NX / 2 - 40 + (k * 7) % 80, y: 14, z: 20 + (k * 3) % 28, alongX: 0, alongZ: 0, up: 0 });
      Object.assign(next, { size: 1.5, sand: 1.5, gold: 0 });
      addStone(this.sim.state, 0);
    }
    return missing;
  }

  /** Plants all the kelp there can be, grown and with all it can store. Returns how many patches stand. */
  sow(): number {
    const { sim } = this;
    const { state } = sim;
    Object.assign(state.upgrades, KELP.levels);
    this.step();
    const { kelp: numbers } = sim.numbers;
    for (const [aside, row] of KELP.places) if (kelpInHand(state, numbers) > 0) plantKelp(state, numbers, NX / 2 + aside, row);
    state.kelp.grown.fill(1, 0, state.kelp.count);
    state.kelp.charge.fill(numbers.charge.most, 0, state.kelp.count);
    return state.kelp.count;
  }

  /** Puts buildings on the coast until there are as many as there can be. Returns how many there are. */
  build(): number {
    const { state } = this.sim;
    placeRows(state, content.buildings, content.buildings.most - state.buildings.count);
    return state.buildings.count;
  }

  /** Takes the ground from under one in `every` buildings, so that all those fall in the next step. */
  topple(every: number): void {
    const { count, base } = this.sim.state.buildings;
    for (let k = 0; k < count; k += every) base[k]! += content.buildings.drop + content.buildings.slack;
  }

  /** Brings two hamlets with the land, in place of all buildings there are: one to leave and one with a jetty. */
  settle(): void {
    const { state, numbers } = this.sim;
    const { lanterns, jetties, row, stage } = state.hamlets;
    clearBuildings(state.buildings);
    lanterns.count = 0;
    for (const key of LANTERN_ARRAYS) lanterns[key].fill(0);
    for (const { k, row: front } of [HAMLETS.leaving, HAMLETS.building]) {
      row[k] = state.offset + front;
      stage[k] = LIVED_IN;
      putUp(state, numbers, k, NZ);
    }
    const { k } = HAMLETS.building;
    liftJetties(state, numbers.hamlets);
    jetties.posts[k] = jetties.built[k] = 0;
    for (let n = 0; n < numbers.hamlets.jetty.posts.length; n++) buildJetty(state, numbers, k);
  }

  /** Share of the tiles that will sleep in the next step. */
  asleep(): number {
    wakeTiles(this.sim.state, sleep, this.awake);
    return 1 - this.awake.count / TILES;
  }
}

const NO_COMMANDS: never[] = [];
