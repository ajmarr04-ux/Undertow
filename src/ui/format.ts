/** `{}` in `template` replaced by each of the parts in turn. */
export function fill(template: string, ...parts: readonly (string | number)[]): string {
  let k = 0;
  return template.replace(/\{\}/g, () => String(parts[k++]));
}

const UNITS = [
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'k'],
] as const;
/** From here a number is written short. */
const SHORT_FROM = 10_000;
/** What the player has is written out longer, so that its counting can be seen. */
const BALANCE_SHORT_FROM = 1_000_000;

/** 12k, 2.31M: three figures, rounded by `round`. Smaller numbers are written out. */
function short(value: number, round: (v: number) => number, from = SHORT_FROM): string | null {
  if (round(value) < from) return null;
  const [unit, letter] = UNITS.find(([size]) => value >= size)!;
  const scaled = value / unit;
  const step = scaled >= 100 ? 1 : scaled >= 10 ? 10 : 100;
  let figures = round(scaled * step) / step;
  // The division can lose the last bit, and a price must never be shown too low.
  if (round === Math.ceil && figures * unit < value) figures = (round(scaled * step) + 1) / step;
  return figures.toLocaleString() + letter;
}

/** A price as it is shown: rounded up, so that it is never under the real one. */
export const formatPrice = (price: number): string =>
  short(price, Math.ceil) ?? Math.ceil(price).toLocaleString();

/** What the player has, in whole units: rounded down, so that it is never over what is there. */
export const formatBalance = (amount: number): string =>
  short(amount, Math.floor, BALANCE_SHORT_FROM) ?? Math.floor(amount).toLocaleString();

/** What a row is worth, with at most two places, and none from 100 on. */
export const formatValue = (value: number): string =>
  short(value, Math.round) ??
  value.toLocaleString(undefined, { maximumFractionDigits: value < 100 ? 2 : 0 });
