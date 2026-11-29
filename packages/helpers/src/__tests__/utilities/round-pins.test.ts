import { Parser } from '@/modules/parser';
import { ParseUtility } from '@/utilities/parse.utility';
import { describe, expect, test } from 'bun:test';

/** The rounding `toFloat` does today: the functions that replace it keep these answers. */
const PINNED: ReadonlyArray<{ input: number | string; digit: number; answer: number }> = [
  { input: 2.5, digit: 0, answer: 3 },
  { input: -2.5, digit: 0, answer: -2 },
  { input: 1.00005, digit: 4, answer: 1.0001 },
  { input: -1.00005, digit: 4, answer: -1 },
  { input: 1.005, digit: 2, answer: 1.01 },
  { input: -1.005, digit: 2, answer: -1 },
  { input: -0.4, digit: 0, answer: 0 },
  { input: 0.1 + 0.2, digit: 15, answer: 0.3 },
  { input: 123456789.12345679, digit: 6, answer: 123456789.123457 },
  { input: 1.5e-7, digit: 3, answer: 0 },
  { input: 1e21, digit: 2, answer: 1e21 },
  { input: Number.MAX_SAFE_INTEGER, digit: 2, answer: Number.MAX_SAFE_INTEGER },
  { input: '  12.5 ', digit: 2, answer: 12.5 },
  { input: '1e3', digit: 2, answer: 1000 },
];

describe('toFloat, pinned rounding', () => {
  for (const { input, digit, answer } of PINNED) {
    test(`${JSON.stringify(input)} at ${digit}`, () => {
      // `Object.is` underneath: a negative zero would fail.
      expect(ParseUtility.toFloat({ input, digit })).toBe(answer);
      expect(Parser.toFloat({ input, digits: digit })).toBe(answer);
    });
  }
});
