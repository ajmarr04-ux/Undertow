import { describe, expect, it } from 'vitest';
import { content, screen } from '../../src/content';
import { createState } from '../../src/sim/state';
import { readStartOptions } from '../../src/start';
import { formatMultiplier, metresCarved } from '../../src/ui/hud';

describe('the screen', () => {
  it('never says more than 12 words at a time', () => {
    for (const line of Object.values(screen.text.hints)) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
  });

  it('counts two rows as a metre, from where the coast began', () => {
    for (let seed = 0; seed < 8; seed++) expect(metresCarved(createState(content, seed))).toBe(0);
    // The face of coast 0 begins 0.8 rows behind the line that layers are measured from.
    expect(metresCarved(createState(content, 0, 40))).toBe(20);
    expect(metresCarved(createState(content, 0, 41))).toBe(20);
    expect(metresCarved(createState(content, 0, 42))).toBe(21);
  });

  it('writes the multiplier as the prototype does', () => {
    expect([1.25, 1.5, 2, 3.75].map(formatMultiplier)).toEqual(['×1.25', '×1.5', '×2.0', '×3.75']);
  });

  it('reads what a tester asks for in the address, and nothing that makes no sense', () => {
    const normal = { seed: 0, resonance: 0, debug: false, paused: false };
    expect(readStartOptions('')).toEqual(normal);
    expect(readStartOptions('?seed=-1&resonance=lots')).toEqual(normal);
    expect(readStartOptions('?seed=12&resonance=2')).toEqual({ ...normal, seed: 12, resonance: 2 });
    expect(readStartOptions('?resonance=99').resonance).toBe(6);
    expect(readStartOptions('?debug')).toEqual({ ...normal, debug: true });
    expect(readStartOptions('?debug=paused')).toEqual({ ...normal, debug: true, paused: true });
  });
});
