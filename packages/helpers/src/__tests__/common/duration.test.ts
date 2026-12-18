import { describe, expect, test } from 'bun:test';
import { DurationMultipliers, DurationUnits } from '#src/common/constants/duration';

describe('DurationUnits - the unit vocabulary', () => {
  test('every declared unit is in SCHEME_SET, so isValid cannot drift from the constants', () => {
    const declared = Object.values(DurationUnits).filter((value) => {
      return typeof value === 'string';
    });

    expect(declared.length).toBe(5);

    for (const unit of declared) {
      expect(DurationUnits.isValid(unit as string)).toBe(true);
    }
  });

  test('a unit outside the vocabulary is refused', () => {
    expect(DurationUnits.isValid('fortnight')).toBe(false);
    expect(DurationUnits.isValid('')).toBe(false);
    expect(DurationUnits.isValid('MINUTE')).toBe(false);
  });
});

describe('DurationMultipliers - converting a window to milliseconds', () => {
  test('converts the values a consumer already depends on', () => {
    expect(DurationMultipliers.toMilliseconds({ unit: 'day', value: 3 })).toBe(259_200_000);
    expect(DurationMultipliers.toMilliseconds({ unit: 'hour', value: 36 })).toBe(129_600_000);
  });

  test('zero is a real duration, not an absent one', () => {
    expect(DurationMultipliers.toMilliseconds({ unit: 'day', value: 0 })).toBe(0);
  });

  test('a fractional value rounds rather than emitting a fractional millisecond', () => {
    expect(DurationMultipliers.toMilliseconds({ unit: 'second', value: 1.5 })).toBe(1500);
    expect(DurationMultipliers.toMilliseconds({ unit: 'millisecond', value: 1.4 })).toBe(1);
  });

  test('returns null - never a throw and never NaN - for input it cannot convert', () => {
    expect(DurationMultipliers.toMilliseconds(null)).toBeNull();
    expect(DurationMultipliers.toMilliseconds({ unit: 'fortnight', value: 1 } as never)).toBeNull();
    expect(DurationMultipliers.toMilliseconds({ unit: 'day', value: Number.NaN })).toBeNull();
    expect(
      DurationMultipliers.toMilliseconds({ unit: 'day', value: Number.POSITIVE_INFINITY }),
    ).toBeNull();
  });

  test('a negative window converts rather than being silently dropped - the caller decides', () => {
    expect(DurationMultipliers.toMilliseconds({ unit: 'day', value: -1 })).toBe(-86_400_000);
  });
});

describe('DurationMultipliers - an inherited property name is not a unit', () => {
  const INHERITED = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'];

  test('toMilliseconds answers null, not NaN', () => {
    for (const unit of INHERITED) {
      expect(DurationMultipliers.toMilliseconds({ unit: unit as never, value: 5 })).toBeNull();
    }
  });

  test('a real unit still converts', () => {
    expect(DurationMultipliers.toMilliseconds({ unit: 'minute', value: 2 })).toBe(120_000);
  });
});
