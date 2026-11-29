/**
 * Rounds at `digits` decimals, a half going up (`2.5` is `3`, `-2.5` is `-2`), by shifting the exponent rather than
 * multiplying: `1.005` at 2 is `1.01`, where `Math.round(1.005 * 100) / 100` gives `1`. A value that, once shifted,
 * is not below `2 ** 53` has no digit left to round and is returned as it is. A negative zero is `0`.
 */
export const round = (opts: { value: number; digits: number }): number => {
  const { value, digits } = opts;

  if (!Number.isFinite(value) || digits === 0) {
    return Math.round(value) + 0;
  }

  const [mantissa, exponent] = `${value}e`.split('e');
  const scaled = Number(`${mantissa}e${Number(exponent) + digits}`);

  if (!(Math.abs(scaled) < 2 ** 53)) {
    return value + 0;
  }

  const [shiftedMantissa, shiftedExponent] = `${Math.round(scaled)}e`.split('e');

  return Number(`${shiftedMantissa}e${Number(shiftedExponent) - digits}`) + 0;
};
