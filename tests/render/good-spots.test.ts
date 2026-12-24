import { expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Camera } from '../../src/render/camera';
import { NX } from '../../src/sim/constants';
import { createState } from '../../src/sim/state';
import { findSpots, visibleSpots } from './good-spots';

const SEEDS = Array.from({ length: 40 }, (_, seed) => seed);
const SIZES = [[390, 760], [1280, 800], [360, 640], [844, 390]] as const;
const { edge } = content.moon.range;
/** Everywhere the moon can be along the coast. The camera does not follow it toward the cliff. */
const PLACES = Array.from({ length: Math.floor((NX - 2 * edge) / 3) + 1 }, (_, k) => edge + 3 * k);

it.each(view.camera.views.flatMap(({ name }) => SIZES.map(([w, h]) => [name, w, h] as const)))(
  '%s at %i x %i shows two good spots at the start, wherever the moon is',
  (name, width, height) => {
    const camera = new Camera(view.camera, content.moon.range);
    camera.fit(width, height);
    camera.show(name);
    const few: string[] = [];
    let least = Infinity;
    for (const seed of SEEDS) {
      const { world } = createState(content, seed);
      const spots = findSpots(world);
      // There and back, because the camera only moves when the moon leaves the middle of the view.
      for (const x of [...PLACES, ...PLACES.slice().reverse()]) {
        camera.follow(x);
        const count = visibleSpots(world, spots, camera, width, height).length;
        least = Math.min(least, count);
        if (count < 2) few.push(`seed ${seed}, moon at ${x}`);
      }
    }
    expect(few).toEqual([]);
    expect(least).toBeGreaterThanOrEqual(2);
  },
);
