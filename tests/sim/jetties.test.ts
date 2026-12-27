import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { hasRoom } from '../../src/sim/boulders';
import { CLIFF_TOP, N, NX, SEA } from '../../src/sim/constants';
import { isFloor } from '../../src/sim/crab-paths';
import { breakPosts, slowWater } from '../../src/sim/jetties';
import { putDown } from '../../src/sim/placed';
import { seedRestFor } from '../../src/sim/reefs';
import { stepResonance } from '../../src/sim/resonance';
import { Sim } from '../../src/sim/sim';
import { createState, type GameState } from '../../src/sim/state';
import { HOLD, slideRow, slideTo } from './hamlet-coast';

const { jetty } = content.hamlets;
const bits = (n: number): number => n.toString(2).replaceAll('0', '').length;
const postsIn = ({ world }: GameState): number[] => Array.from({ length: N }, (_, i) => i).filter((i) => world.post[i] !== 0);

/** A coast that has been built where the ground of hamlet `k` begins at row `front`. */
const coastAt = (seed: number, k: number, front: number): GameState =>
  createState(content, seed, createState(content, seed).hamlets.row[k]! - front);

/** A coast where a hamlet has built its jetty. */
function withJetty(seed = 1, k = 0): { state: GameState; sim: Sim } {
  const state = coastAt(seed, k, 78);
  const sim = new Sim(content, state);
  for (let t = 0; t < 15 * 60; t++) sim.step(HOLD, []);
  expect(state.hamlets.jetties.built[k]).toBe(jetty.posts.length);
  return { state, sim };
}

it('is built post by post before a hamlet, and each post is a part of the rock', () => {
  for (const [seed, k] of [[1, 0], [3, 3], [5, 4]] as const) {
    const state = coastAt(seed, k, 82);
    const sim = new Sim(content, state);
    const { jetties } = state.hamlets;
    for (let t = 0; t < 120; t++) sim.step(HOLD, []);
    // Nobody has come yet who could build it.
    expect(jetties.built[k]).toBe(0);
    slideTo(state, k, 78);
    for (let t = 0, last = 0; jetties.built[k]! < jetty.posts.length; t++) {
      sim.step(HOLD, []);
      expect(jetties.built[k]! - last).toBeLessThanOrEqual(1);
      last = jetties.built[k]!;
      expect(t).toBeLessThan(15 * 60);
    }
    const posts = postsIn(state);
    expect(posts.length).toBe(bits(jetties.posts[k]!));
    expect(posts.length).toBeGreaterThanOrEqual(jetty.least * jetty.posts.length);
    for (const i of posts) {
      expect(state.world.rock[i]).toBe(SEA + jetty.above);
      expect(state.world.rock[i]).toBeLessThanOrEqual(CLIFF_TOP);
      // Nothing gets through it or on it.
      expect(isFloor(state.world, i)).toBe(false);
      expect(hasRoom(state.world, i % NX, Math.floor(i / NX), content.boulders)).toBe(false);
      expect(seedRestFor(state, { ...content.reef, near: 0 }, i % NX, Math.floor(i / NX))).toBe(-1);
    }
  }
});

it('takes speed from the water under it by the square of that, and adds none', () => {
  const { state } = withJetty();
  const { world, hamlets: { jetties } } = state;
  const under = jetties.z[0]! * NX + jetties.x[0]!;
  const left = (speed: number): number => {
    world.flowX.fill(0);
    world.flowZ.fill(speed);
    slowWater(state, content.hamlets);
    expect(world.flowZ[under + 40]).toBe(speed);
    return (speed - world.flowZ[under]!) / speed;
  };
  expect(left(20)).toBeCloseTo(1 - 1 / (1 + (jetty.drag * 20) / 60), 5);
  expect(left(-20)).toBeCloseTo(left(20), 6);
  expect(left(2)).toBeLessThan(left(20) / 8);
  expect(left(60)).toBeLessThan(0.25);
});

it('loses the posts that a hard surge strikes, which float away as planks and are never mended', () => {
  const { state, sim } = withJetty();
  const { world, wood, hamlets: { jetties } } = state;
  const before = bits(jetties.posts[0]!);
  const [i] = postsIn(state) as [number];
  const ground = world.rock[i]! - world.post[i]!;
  world.flowZ[i - 1] = -(jetty.breaks - 0.5);
  breakPosts(state, content);
  expect(bits(jetties.posts[0]!)).toBe(before);
  world.flowZ[i - 1] = -(jetty.breaks + 0.5);
  breakPosts(state, content);
  expect([bits(jetties.posts[0]!), world.post[i], wood.count]).toEqual([before - 1, 0, 1]);
  expect(world.rock[i]).toBeCloseTo(ground, 2);
  expect(content.buildings.pieces[wood.kind[0]!]!.id).toBe('plank');
  for (let t = 0; t < 300; t++) sim.step(HOLD, []);
  expect(bits(jetties.posts[0]!)).toBeLessThan(before);
});

it('goes with the land, and falls apart where the cliff does, before the deep', () => {
  const { state } = withJetty();
  const { world, wood, hamlets: { jetties } } = state;
  const head = jetties.z[0]!;
  const count = postsIn(state).length;
  slideRow(state);
  expect(jetties.z[0]).toBe(head - 1);
  expect(postsIn(state).length).toBe(count);
  for (const i of postsIn(state)) expect(world.rock[i]).toBe(SEA + jetty.above);
  for (let n = 0; n < 40; n++) slideRow(state);
  expect([jetties.posts[0], postsIn(state).length, wood.count]).toEqual([0, 0, count]);
  // The ground is as it is beside it.
  for (let i = 0; i < 40 * NX; i++) expect(world.rock[i]).toBeGreaterThanOrEqual(world.floor[i]!);
});

it('leaves what the player has put down where it is', () => {
  const state = coastAt(1, 0, 82);
  const x = state.hamlets.x[0]!;
  const sim = new Sim(content, state);
  state.placed.hand = 3;
  for (const [aside, row] of [[0, 45], [-5, 47], [5, 47]] as const) expect(putDown(state, sim.numbers.boulders, x + aside, row)).toBe(true);
  const lie = [...state.placed.x, ...state.placed.z];
  slideTo(state, 0, 78);
  for (let t = 0; t < 15 * 60; t++) sim.step(HOLD, []);
  for (const i of postsIn(state)) expect(state.world.boulder[i]).toBe(0);
  expect([...state.placed.x]).toEqual(lie.slice(0, state.placed.x.length));
  expect(state.placed.count).toBe(3);
});

it('is no shore: the beat of the bay is the same with it, also where the moon is over it', () => {
  const { state } = withJetty();
  const { jetties } = state.hamlets;
  const bare = coastAt(1, 0, 78);
  // The same water and the same ground, but for the posts.
  for (const key of ['rock', 'bed', 'water', 'sand'] as const) bare.world[key].set(state.world[key]);
  for (const i of postsIn(state)) {
    bare.world.rock[i]! -= state.world.post[i]!;
    bare.world.bed[i]! -= state.world.post[i]!;
  }
  const beat = (game: GameState): number => {
    game.resonance.slosh = content.resonance.slosh.start;
    const column = jetties.x[0]! + jetty.posts[0]!.at[0]!;
    for (let tick = 1; tick < 2000; tick++) stepResonance(game.resonance, game.world, column, tick, content.resonance);
    return game.resonance.slosh;
  };
  expect(beat(state)).toBeCloseTo(beat(bare), 3);
});
