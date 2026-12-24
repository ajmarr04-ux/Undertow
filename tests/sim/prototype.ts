import { readFileSync } from 'node:fs';

/**
 * Runs the part of prototype/undertow3d.html from its land code up to `end`, unedited, then `extra`,
 * which sees all its names and returns what the test needs. The bay is the prototype's widest.
 */
export function runPrototype<T>(end: string, extra: string): T {
  const html = readFileSync(
    new URL('../../prototype/undertow3d.html', import.meta.url),
    'utf8',
  );
  const from = html.indexOf('// World: a grid of NX by NZ columns');
  const to = html.indexOf(end);
  if (from < 0 || to < from) throw new Error(`no code up to "${end}" in the prototype`);
  const run = new Function(
    'matchMedia',
    'innerWidth',
    'innerHeight',
    `${html.slice(from, to)}
    ${extra}`,
  );
  return run(() => ({ matches: false }), 1600, 900);
}
