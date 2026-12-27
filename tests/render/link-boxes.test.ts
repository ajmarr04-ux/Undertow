import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { BOX_NUMBERS } from '../../src/render/box-writer';
import { BuildingBoxes, buildingBoxCount } from '../../src/render/building-boxes';
import { Effects } from '../../src/render/effects';
import { LINK_BOXES } from '../../src/render/link-boxes';
import { MOST_BOXES } from '../../src/sim/building-shapes';
import { NX, SEA } from '../../src/sim/constants';
import type { SimEvent } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { FALLS, STANDS } from '../../src/sim/wall';
import { AT_WALL, atWall, nearFall, onBeat } from '../sim/wall-coast';

const drawer = new BuildingBoxes(content.buildings, view.buildings, view.hamlets, view.wall);
const out = new Float32Array(buildingBoxCount(content.buildings, view.buildings.look, MOST_BOXES) * BOX_NUMBERS);
/** Height and row of the boxes of the link. */
const link = (state: GameState): { y: number; row: number }[] =>
  Array.from({ length: drawer.write(state, true, out) }, (_, k) => ({ y: out[k * BOX_NUMBERS + 1]!, row: -out[k * BOX_NUMBERS + 2]! }));

describe('the link in the wall', () => {
  it('comes with the wall, half out of it, falls with it, and is gone in the deep', () => {
    expect(link(createState(content, 1, AT_WALL - 60))).toEqual([]);
    const state = atWall(1);
    const held = link(state);
    expect(held).toHaveLength(LINK_BOXES);
    const front = state.crossing.wall - state.offset;
    expect(held.filter(({ row }) => row < front).length).toBeGreaterThan(3);
    expect(held.filter(({ row }) => row > front).length).toBeGreaterThan(3);
    expect(Math.min(...held.map(({ y }) => y))).toBeGreaterThan(SEA);

    const sim = nearFall(state);
    const beat = onBeat(state, 120);
    let [lowest, gone] = [Infinity, 0];
    for (let t = 0; t < 2400 && state.sea + state.crossing.stage < 4 && gone === 0; t++) {
      if (state.crossing.stage === STANDS) Object.assign(state.crossing, { crests: 4 });
      state.resonance.steps = 14;
      sim.step(beat(), []);
      if (state.crossing.stage === STANDS) continue;
      const boxes = link(state).length === 0 ? [] : link(state);
      for (const { y } of boxes) lowest = Math.min(lowest, y);
      if (state.crossing.stage !== FALLS && boxes.length === 0) gone = t;
    }
    expect(lowest).toBeLessThan(0);
    expect(gone).toBeGreaterThan(0);
  });
});

describe('the light of the wall and of the moon', () => {
  const effectsFor = (state: GameState): { effects: Effects; after: (steps: number, events?: readonly SimEvent[]) => number } => {
    const effects = new Effects(view.effects, view.seas[0]!, 0);
    return {
      effects,
      after: (steps, events = []) => {
        for (let t = 0; t < steps; t++) effects.step(state, t === 0 ? events : [], 0, NX);
        return effects.wall;
      },
    };
  };

  it('tells by itself whether it can be hurt, how much it is, and that it has healed', () => {
    const state = createState(content, 1, AT_WALL);
    const { after } = effectsFor(state);
    const closed = after(300);
    expect(closed).toBeGreaterThan(0.1);
    state.crossing.ready = 1;
    const levels = [after(300)];
    expect(levels[0]).toBeGreaterThan(closed * 1.4);
    for (let crests = 1; crests < 5; crests++) {
      state.crossing.crests = crests;
      // It flares up at once.
      expect(after(1, [{ type: 'struck', crests }])).toBeGreaterThan(0.95);
      levels.push(after(300));
      expect(levels[crests]).toBeGreaterThan(levels[crests - 1]! + 0.05);
    }
    state.crossing.crests = 0;
    expect(after(400, [{ type: 'heals', crests: 0 }])).toBeCloseTo(levels[0]!, 2);
  });

  it('goes over from one sea to the next without a jump, and the moon stays brighter', () => {
    const state = createState(content, 1, AT_WALL);
    const { effects, after } = effectsFor(state);
    after(60);
    state.sea = 1;
    state.layer = 0;
    effects.enter(view.seas[1]!);
    let before = [...effects.light, effects.moon];
    for (let t = 0; t < 900; t++) {
      after(1);
      const now = [...effects.light, effects.moon];
      now.forEach((v, k) => expect(Math.abs(v - before[k]!)).toBeLessThan(0.02));
      before = now;
    }
    expect(effects.moon).toBeCloseTo(1, 2);
    view.seas[1]!.layers[0]!.light.forEach((part, k) => expect(effects.light[k]).toBeCloseTo(part, 2));
    // As a game that is loaded in the second sea has it from the first step.
    expect(new Effects(view.effects, view.seas[1]!, 0, 1).moon).toBe(1);
  });
});
