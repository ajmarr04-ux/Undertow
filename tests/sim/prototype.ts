import { readFileSync } from 'node:fs';

export type Edit = readonly [from: string, to: string];

/**
 * Spec 4 pulls the amount of water back to what lies still in the bay. The prototype pulled the
 * mean surface of its deep water back to `SEA` instead.
 */
export const WATER_LEVEL: readonly Edit[] = [
  [
    'if (d[i] > 3) { sum += b[i] + d[i]; c++; }',
    '{ sum += Math.max(0, SEA - b[i]) - d[i]; if (d[i] > 3) c++; }',
  ],
  ['(SEA - sum / c) * .02', 'sum / c * .02'],
];

/**
 * Runs the part of prototype/undertow3d.html from its land code up to `end`, then `extra`, which sees
 * all its names and returns what the test needs. The bay is the prototype's widest. The code is
 * unedited but for `edits`, each of which must match in exactly one place.
 */
export function runPrototype<T>(end: string, extra: string, edits: readonly Edit[] = []): T {
  const html = readFileSync(
    new URL('../../prototype/undertow3d.html', import.meta.url),
    'utf8',
  );
  const from = html.indexOf('// World: a grid of NX by NZ columns');
  const to = html.indexOf(end);
  if (from < 0 || to < from) throw new Error(`no code up to "${end}" in the prototype`);
  let code = html.slice(from, to);
  for (const [was, is] of edits) {
    if (code.split(was).length !== 2) throw new Error(`"${was}" is not in one place`);
    code = code.replace(was, () => is);
  }
  const run = new Function(
    'matchMedia',
    'innerWidth',
    'innerHeight',
    `${code}
    ${extra}`,
  );
  return run(() => ({ matches: false }), 1600, 900);
}
