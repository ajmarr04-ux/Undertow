import { describe, expect, it } from 'vitest';
import { content, screen } from '../../src/content';
import { Pulse } from '../../src/render/pulse';
import { costOf } from '../../src/sim/upgrades';
import { fill, formatBalance, formatPrice, formatValue } from '../../src/ui/format';

/** A written price back as a number. */
const read = (text: string): number => {
  const unit = { k: 1e3, M: 1e6, B: 1e9 }[text.at(-1)!] ?? 1;
  return Number.parseFloat(text.replaceAll(',', '')) * unit;
};

describe('the shop on screen', () => {
  it('never shows a price under the real one, and never much over it', () => {
    const prices = content.upgrades.list.flatMap(({ cost, max }) =>
      Array.from({ length: max }, (_, level) => costOf(cost, level)),
    );
    for (const price of [...prices, 0.4, 9999.5, 10_000.01, 999_999, 1_000_000.5, 2304.0000000000005]) {
      const shown = read(formatPrice(price));
      expect(shown, `${price}`).toBeGreaterThanOrEqual(price);
      expect(shown, `${price}`).toBeLessThanOrEqual(Math.max(Math.ceil(price), price * 1.01));
    }
  });

  it('writes large numbers short', () => {
    expect([200, 2500, 40_000, 600_000, 20_000_000, 900_000_000].map(formatPrice)).toEqual(
      [200, 2500].map((v) => v.toLocaleString()).concat(['40k', '600k', '20M', '900M']),
    );
    expect(formatPrice(173.4)).toBe('174');
    // What is there is rounded down, so it never reads as enough when it is not.
    expect(formatBalance(298_800.9)).toBe((298_800).toLocaleString());
    expect(formatBalance(899_999_999)).toBe('899M');
    expect(formatValue(0.3 * 3)).toBe((0.9).toLocaleString());
    expect(formatValue(1.2 ** 40)).toBe((1470).toLocaleString());
    expect(fill('{} of {}', 2, 20)).toBe('2 of 20');
  });

  it('never says more than 12 words in a line', () => {
    const lines = content.upgrades.list.flatMap(({ shop }) => (shop ? [shop.line] : []));
    const { currencies, ...shop } = screen.text.shop;
    for (const line of [...lines, ...Object.values(shop), ...Object.values(currencies)]) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(12);
    }
  });

  it('points a system out for a while, evenly when nothing may move', () => {
    const pulse = new Pulse({ seconds: 1, beats: 2, moonSwell: 0.3, crabSwell: 0.3 });
    expect(pulse.of('moon', true)).toBe(0);
    pulse.start('moon');
    for (let t = 0; t < 15; t++) pulse.step();
    expect(pulse.of('moon', false)).toBeCloseTo(1, 9);
    expect(pulse.of('cliff', false)).toBe(0);
    expect(pulse.of('moon', true)).toBe(1);
    for (let t = 0; t < 46; t++) pulse.step();
    expect([pulse.system, pulse.of('moon', true)]).toEqual([null, 0]);
  });
});
