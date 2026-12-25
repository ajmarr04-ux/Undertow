import type { Limit } from './content';

/**
 * `value` up to `from`. Past that it levels off toward `to`, so that more always adds something and
 * nothing goes past what the bay can bear.
 */
export function limited(value: number, { from, to }: Limit): number {
  if (value <= from) return value;
  const room = to - from;
  return from + room * (1 - Math.exp((from - value) / room));
}
