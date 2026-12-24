import { describe, expect, it } from 'vitest';
import { content, view } from '../../src/content';
import { Effects } from '../../src/render/effects';
import { NX } from '../../src/sim/constants';
import { createState } from '../../src/sim/state';

const look = view.seas[0]!;

describe('the light of the sky', () => {
  it('is that of the layer the coast is in, and stays so', () => {
    for (const offset of [0, 200, 400, 600]) {
      const state = createState(content, 1, offset);
      const effects = new Effects(view.effects, look, state.layer);
      for (let t = 0; t < 100; t++) effects.step(state, [], 0, NX);
      look.layers[state.layer]!.light.forEach((part, k) => {
        expect(effects.light[k]).toBeCloseTo(part, 5);
      });
    }
  });

  it('shifts when the coast enters a new layer: a soft lift, and then another light', () => {
    const state = createState(content, 1);
    const effects = new Effects(view.effects, look, 0);
    const brightness = () => effects.light.reduce((sum, part) => sum + part, 0);
    state.layer = 1;
    const seen = [brightness()];
    for (let t = 0; t < 900; t++) {
      effects.step(state, t === 0 ? [{ type: 'layer', layer: 1 }] : [], 0, NX);
      seen.push(brightness());
    }
    expect(Math.max(...seen)).toBeGreaterThan(1.2 * seen[0]!);
    // Never a flash: it takes more than half a second to rise, and longer to fall.
    const top = seen.indexOf(Math.max(...seen));
    expect(top).toBeGreaterThan(30);
    for (let t = 1; t < seen.length; t++) {
      expect(Math.abs(seen[t]! / seen[t - 1]! - 1)).toBeLessThan(0.03);
      expect(Math.sign(seen[t]! - seen[t - 1]!)).not.toBe(t < top ? -1 : 2);
    }
    look.layers[1]!.light.forEach((part, k) => expect(effects.light[k]).toBeCloseTo(part, 2));
  });
});
