import { expect, it } from 'vitest';
import type { SleepJob, SleepResult, Style } from './sleep-sand';
import { inThreads } from './threads';

const LIMIT = 0.02;
const COASTS: Record<Style, readonly number[]> = {
  beat: [1, 2],
  side: [3, 4],
  rests: [1, 2, 3, 4, 5, 6, 7, 8],
};

// The second item of "Done when" of session 1.6. While the player keeps on, no tile with water in it
// is calm for long, so each coast must keep to the limit. When the player rests, tiles do sleep, and
// then only the total over the coasts can be held to it: one coast is chaotic, and moves by more than
// 2% when a single column begins with 0.0001 more water. See docs/decisions.md, 1.6.
it('earns the same sand within 2% with sleeping tiles, after 2 minutes', async () => {
  const styles = Object.keys(COASTS) as Style[];
  const jobs = styles.flatMap((style): SleepJob[] =>
    COASTS[style].map((seed) => ({ seed, style })),
  );
  const played = await inThreads<SleepResult>('./sleep-sand.ts', jobs);
  const percent = (share: number) => `${(share * 100).toFixed(2)}%`;
  const of = (style: Style) => played.filter((_, k) => jobs[k]!.style === style);
  const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);
  const change = (style: Style) =>
    sum(of(style).map((r) => r.asleep)) / sum(of(style).map((r) => r.awake)) - 1;
  for (const style of styles) {
    const each = of(style).map((r) => `${r.awake.toFixed(0)} ${percent(r.asleep / r.awake - 1)}`);
    const share = sum(of(style).map((r) => r.share)) / COASTS[style].length;
    console.log(
      `${style}: sand on each coast, and its change with sleep: ${each.join(', ')}; ` +
        `all ${percent(change(style))}, ${percent(share)} of tiles asleep`,
    );
  }

  for (const style of styles) {
    expect(Math.min(...of(style).map((r) => r.awake))).toBeGreaterThan(100);
    expect(Math.abs(change(style)), style).toBeLessThan(LIMIT);
  }
  for (const style of ['beat', 'side'] as const) {
    for (const r of of(style)) expect(Math.abs(r.asleep / r.awake - 1), style).toBeLessThan(LIMIT);
  }
  // Or the comparison would say nothing.
  expect(sum(of('rests').map((r) => r.share))).toBeGreaterThan(0);
});
