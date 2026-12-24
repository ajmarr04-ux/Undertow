type Numbers = Float32Array | Int32Array | Uint8Array;

/**
 * Fails unless both arrays hold exactly the same numbers. As strict as `toEqual`, which tells 0 from
 * -0 too, but it does not make a list of all the elements first.
 */
export function expectSame(is: Numbers, was: Numbers, name: string): void {
  if (is.constructor !== was.constructor || is.length !== was.length) {
    throw new Error(`${name}: not the same kind of array`);
  }
  for (let i = 0; i < is.length; i++) {
    if (!Object.is(is[i], was[i])) {
      throw new Error(`${name}: ${is[i]} at index ${i}, and not ${was[i]}`);
    }
  }
}
