import { runPrototype } from './prototype';

type LandArrays = Record<'floor' | 'rk' | 'hp' | 'ore' | 'b' | 'd', Float32Array>;

/** The land the prototype builds, on its widest bay. */
export const prototypeLand = (offset: number): LandArrays & { NX: number } =>
  runPrototype(
    '// ---------- simulation',
    `S.off = ${offset}; build(); return { NX, floor, rk, hp, ore, b, d };`,
  );
