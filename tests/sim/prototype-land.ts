import { readFileSync } from 'node:fs';

type LandArrays = Record<'floor' | 'rk' | 'hp' | 'ore' | 'b' | 'd', Float32Array>;

/** Runs the land code of prototype/undertow3d.html, unedited, on its widest bay. */
export function prototypeLand(offset: number): LandArrays & { NX: number } {
  const html = readFileSync(
    new URL('../../prototype/undertow3d.html', import.meta.url),
    'utf8',
  );
  const from = html.indexOf('// World: a grid of NX by NZ columns');
  const to = html.indexOf('// ---------- simulation');
  if (from < 0 || to < from) throw new Error('land code not found in the prototype');
  const run = new Function(
    'matchMedia',
    'innerWidth',
    'innerHeight',
    `${html.slice(from, to)}
    S.off = ${offset}; build(); return { NX, floor, rk, hp, ore, b, d };`,
  );
  return run(() => ({ matches: false }), 1600, 900);
}
