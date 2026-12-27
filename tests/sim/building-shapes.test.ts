import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { makeBuilding, MOST_BOXES } from '../../src/sim/building-shapes';
import { createRandom, seedRandom } from '../../src/sim/random';

const { styles, pieces } = content.buildings;
const make = (style: number, size: number, seed: number) => {
  const rng = createRandom();
  seedRandom(rng, seed);
  return makeBuilding(styles[style]!, size, rng);
};
const SEEDS = Array.from({ length: 120 }, (_, k) => k * 7919 - 400);

describe('the generator of buildings', () => {
  it('has the kinds of the first sea, and one of stone', () => {
    expect(styles.map(({ id }) => id)).toEqual(['hut', 'house', 'rack', 'line', 'store']);
    expect(styles.filter(({ stone }) => stone).map(({ id }) => id)).toEqual(['store']);
  });

  it('gives every kind and size at most 14 boxes, over the ground it stands on', () => {
    styles.forEach(({ sizes }, style) => sizes.forEach(({ wide, deep }, size) => {
      for (const seed of SEEDS) {
        const shape = make(style, size, seed);
        expect([shape.wide, shape.deep]).toEqual([wide, deep]);
        expect(shape.boxes.length).toBeGreaterThan(5);
        expect(shape.boxes.length).toBeLessThanOrEqual(MOST_BOXES);
        for (const { at, size: long, paint } of shape.boxes) {
          expect(view.buildings.paints[paint]).toBeDefined();
          for (const length of long) expect(length).toBeGreaterThan(0.1);
          // Eaves may stand out by a column, and no more.
          expect(Math.abs(at[0]) + long[0] / 2).toBeLessThanOrEqual(wide / 2 + 1);
          expect(Math.abs(at[2]) + long[2] / 2).toBeLessThanOrEqual(deep / 2 + 1);
        }
        // Its feet reach down to the lowest ground it can stand on.
        expect(Math.min(...shape.boxes.map(({ at }) => at[1]))).toBeLessThanOrEqual(-content.buildings.slack);
      }
    }));
  });

  it('gives the same building for the same seed, and several for several', () => {
    styles.forEach((_, style) => {
      expect(make(style, 1, 5)).toEqual(make(style, 1, 5));
      expect(new Set(SEEDS.map((seed) => JSON.stringify(make(style, 1, seed)))).size).toBeGreaterThan(5);
    });
  });

  it('gives houses a chimney that smokes, and racks and lines something that sways', () => {
    const count = (id: string, what: 'smokes' | 'sways'): number =>
      make(styles.findIndex((style) => style.id === id), 0, 3).boxes.filter((box) => box[what]).length;
    expect(count('house', 'smokes')).toBe(1);
    expect(count('rack', 'sways')).toBe(2);
    expect(count('line', 'sways')).toBeGreaterThanOrEqual(4);
  });

  it('is told only what makes sense', () => {
    const { most, slack, drop, fall, wood } = content.buildings;
    expect(most).toBe(260);
    expect(drop).toBeGreaterThan(slack);
    expect(fall.share).toBe(0.5);
    // Spec: within 60 s, the fall included.
    expect(wood.floats + wood.sinks + fall.longest).toBeLessThanOrEqual(60);
    for (const { weight, leaves, stone, gold } of styles) {
      expect(weight).toBeGreaterThan(0);
      expect(leaves.length > 0).toBe(!stone);
      expect(gold > 0).toBe(!stone);
      for (const { piece } of leaves) expect(pieces.map(({ id }) => id)).toContain(piece);
    }
    for (const colours of Object.values(view.buildings.paints)) for (const c of colours) expect(c).toHaveLength(3);
    for (const { boxes } of view.buildings.pieces) {
      expect(boxes.length).toBeLessThanOrEqual(3);
      for (const { at, size } of boxes) expect([at.length, size.length]).toEqual([3, 3]);
    }
  });
});
