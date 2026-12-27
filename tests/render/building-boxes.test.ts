import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { BOX_NUMBERS } from '../../src/render/box-writer';
import { BuildingBoxes, buildingBoxCount } from '../../src/render/building-boxes';
import { placeRows } from '../../src/sim/building-rows';
import { MOST_BOXES } from '../../src/sim/building-shapes';
import { emptyBuilding, placeBuilding } from '../../src/sim/buildings';
import { NX, NZ, Z0 } from '../../src/sim/constants';
import { hashState } from '../../src/sim/hash';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';

const { buildings: numbers } = content;
const ROOM = buildingBoxCount(numbers, view.buildings.look, MOST_BOXES);

function boxes(state: GameState, still = false): number[][] {
  const out = new Float32Array(ROOM * BOX_NUMBERS);
  const count = new BuildingBoxes(numbers, view.buildings, view.hamlets).write(state, still, out);
  expect(count).toBeLessThanOrEqual(ROOM);
  for (const v of out) if (!Number.isFinite(v)) throw new Error('a box is not finite');
  return Array.from({ length: count }, (_, k) => [...out.subarray(k * BOX_NUMBERS, (k + 1) * BOX_NUMBERS)]);
}

/** A coast with one building on level ground. */
function one(id: string, home: boolean): GameState {
  const state = createState(content, 1);
  state.world.rock.fill(38, NX * Z0);
  state.world.sand.fill(0);
  const style = numbers.styles.findIndex((of) => of.id === id);
  expect(placeBuilding(state, numbers, { style, size: 1, x: 100, z: 60, look: 9, home })).toBe(0);
  return state;
}

describe('buildings in the picture', () => {
  it('are nothing when there are none', () => {
    expect(boxes(createState(content, 1))).toEqual([]);
  });

  it('fit in their buffer when all 260 stand, fall and float, and change nothing in the state', () => {
    const state = createState(content, 1);
    expect(placeRows(state, numbers, 260)).toBe(260);
    const sim = new Sim(content, state);
    expect(boxes(state).length).toBeGreaterThan(260 * 8);
    for (const steps of [1, 40, 60, 600]) {
      if (steps === 1) for (let k = 0; k < 200; k++) state.buildings.base[k]! += 20;
      for (let t = 0; t < steps; t++) sim.step({ held: true, moveX: 0, moveZ: 0 }, []);
      const before = hashState(state);
      for (const [x, y, z, wide, high, deep, , , , , ...turn] of boxes(state)) {
        expect(x).toBeGreaterThan(-15);
        expect(x).toBeLessThan(NX + 15);
        expect(y).toBeGreaterThan(-10);
        expect(-z!).toBeGreaterThan(-15);
        expect(-z!).toBeLessThan(NZ + 15);
        expect(Math.min(wide!, high!, deep!)).toBeGreaterThanOrEqual(0);
        expect(Math.hypot(...turn)).toBeCloseTo(1, 4);
      }
      expect(hashState(state)).toBe(before);
    }
  });

  it('stand on their ground, upright', () => {
    const state = one('hut', false);
    const drawn = boxes(state, true);
    expect(Math.max(...drawn.map(([, y, , , high]) => y! + high! / 2))).toBeGreaterThan(41);
    expect(Math.min(...drawn.map(([, y, , , high]) => y! - high! / 2))).toBeLessThan(38);
    for (const box of drawn) expect(box.slice(10).map(Math.abs)).toEqual([0, 0, 0, 1]);
  });

  it('turn over toward where they fall, around the middle of their floor', () => {
    const state = one('house', false);
    const upright = boxes(state, true);
    const { buildings } = state;
    buildings.falling[0] = 5;
    buildings.midX[0] = 103.5;
    buildings.midY[0] = 38;
    buildings.midZ[0] = 63;
    buildings.headZ[0] = -1;
    buildings.tilt[0] = Math.PI / 2;
    const over = boxes(state, true);
    // On its side toward the deep, which is +z in the picture, all that was high is now far out.
    upright.forEach(([x, y, z], k) => {
      expect(over[k]![0]).toBeCloseTo(x!, 3);
      expect(over[k]![2]! + 63).toBeCloseTo(y! - 38, 3);
      expect(over[k]![1]! - 38).toBeCloseTo(-(z! + 63), 3);
    });
  });

  it('show smoke and lit windows only while somebody lives there', () => {
    const lived = one('house', true);
    const smoking = boxes(lived).length;
    const lit = (state: GameState): number => boxes(state).filter((box) => box[9] === 1).length;
    expect(lit(lived)).toBeGreaterThanOrEqual(3);
    emptyBuilding(lived, 0);
    expect(boxes(lived).length).toBe(smoking - view.buildings.look.smoke.puffs);
    expect(lit(lived)).toBe(0);
  });

  it('sway and smoke with time, and not for players who want less motion', () => {
    for (const id of ['line', 'rack', 'house']) {
      const state = one(id, true);
      const [moving, still] = [boxes(state), boxes(state, true)];
      state.tick += 50;
      expect(boxes(state)).not.toEqual(moving);
      expect(boxes(state, true)).toEqual(still);
    }
  });

  it('shrink away as soaked wood in the last moments', () => {
    const state = createState(content, 1);
    const { wood } = state;
    const { floats, sinks } = numbers.wood;
    wood.count = 1;
    wood.x[0] = 100;
    wood.z[0] = 20;
    const size = (seconds: number): number => {
      wood.age[0] = seconds * 60;
      return boxes(state)[0]![3]!;
    };
    expect(size(floats + sinks - 2)).toBe(size(0));
    expect(size(floats + sinks - 0.5)).toBeLessThan(size(0) / 2);
    expect(size(floats + sinks)).toBe(0);
  });
});
