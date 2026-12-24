import { expect, it } from 'vitest';
import { expectSame } from './same-array';

it('finds any difference between two arrays', () => {
  const was = Float32Array.of(1, 0, NaN, 3);
  const check = (...is: number[]) => () => expectSame(Float32Array.from(is), was, 'water');
  expect(check(1, 0, NaN, 3)).not.toThrow();
  expect(check(1, 0, NaN, 3 + 2 ** -22)).toThrow('water');
  expect(check(1, -0, NaN, 3)).toThrow('index 1');
  expect(check(1, 0, 2, 3)).toThrow('index 2');
  expect(check(1, 0, NaN)).toThrow('kind');
  expect(() => expectSame(Int32Array.of(1), Float32Array.of(1), 'rng')).toThrow('kind');
});
