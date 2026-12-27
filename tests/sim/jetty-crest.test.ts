import { expect, it } from 'vitest';
import { content } from '../../src/content';
import { inThreads } from './threads';

interface Crest {
  readonly coast: number;
  readonly tempo: number;
  /** The height of the crests without the jetty and behind it. */
  readonly without: number;
  readonly behind: number;
  /** The posts that stood at first and at the end, as bits. */
  readonly built: number;
  readonly left: number;
}

const bits = (n: number): number => n.toString(2).replaceAll('0', '').length;

it('lowers the crest behind a jetty, slightly, on every coast and at every tempo', async () => {
  const jobs = [1, 2, 3, 4].flatMap((coast) => [0.75, 1, 1.3].map((tempo) => ({ coast, tempo })));
  const crests = await inThreads<Crest>('./jetty-crest.ts', jobs);
  const shares = crests.map(({ without, behind }) => behind / without);
  console.log(crests.map(({ coast, tempo, without }, k) =>
    `coast ${coast}, ${tempo} of the beat: ${without.toFixed(1)} high without, times ${shares[k]!.toFixed(3)} behind it`,
  ).join('\n'));
  for (const { without, built } of crests) {
    // There is a swell to lower, and most of a jetty to do it.
    expect(without).toBeGreaterThan(1);
    expect(bits(built)).toBeGreaterThanOrEqual(content.hamlets.jetty.least * content.hamlets.jetty.posts.length);
  }
  for (const share of shares) {
    expect(share).toBeLessThan(1);
    expect(share).toBeGreaterThan(0.8);
  }
  expect(shares.reduce((sum, share) => sum + share, 0) / shares.length).toBeLessThan(0.97);
});
