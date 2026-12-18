import { describe, expect, test } from 'bun:test';
import { DurationMultipliers, DurationUnits, type IDuration } from '#src/common/constants/duration';

describe('DurationUnits - the unit vocabulary', () => {
  test('every declared unit is in SCHEME_SET, so isValid cannot drift from the constants', () => {
    const declared = Object.values(DurationUnits).filter((value) => {
      return typeof value === 'string';
    });

    expect(declared.length).toBe(8);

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

describe('DurationMultipliers - the multipliers a consumer reads directly', () => {
  test('each constant has the 0.5.0 value', () => {
    expect(DurationMultipliers.MILLISECOND).toBe(1);
    expect(DurationMultipliers.SECOND).toBe(1000);
    expect(DurationMultipliers.MINUTE).toBe(60_000);
    expect(DurationMultipliers.HOUR).toBe(3_600_000);
    expect(DurationMultipliers.DAY).toBe(86_400_000);
    expect(DurationMultipliers.WEEK).toBe(604_800_000);
    expect(DurationMultipliers.MONTH).toBe(2_592_000_000);
    expect(DurationMultipliers.YEAR).toBe(31_536_000_000);
  });

  test('BY_UNIT has one multiplier per unit, and toMilliseconds reads it', () => {
    const units = DurationUnits.values();

    expect(Object.keys(DurationMultipliers.BY_UNIT).sort()).toEqual([...units].sort());

    expect(DurationMultipliers.toMilliseconds({ unit: DurationUnits.WEEK, value: 2 })).toBe(
      1_209_600_000,
    );
    expect(DurationMultipliers.toMilliseconds({ unit: DurationUnits.MONTH, value: 1 })).toBe(
      DurationMultipliers.MONTH,
    );
    expect(DurationMultipliers.toMilliseconds({ unit: DurationUnits.YEAR, value: 1 })).toBe(
      DurationMultipliers.YEAR,
    );
  });

  test('the unit strings are the 0.5.0 ones', () => {
    expect([DurationUnits.WEEK, DurationUnits.MONTH, DurationUnits.YEAR]).toEqual([
      'week',
      'month',
      'year',
    ]);
  });

  test('a restored unit keeps the guards of requireMilliseconds and requireSeconds', () => {
    const name = 'x';

    const require = (duration: IDuration) => {
      return () => {
        return DurationMultipliers.requireMilliseconds({ duration, name });
      };
    };

    expect(require({ unit: 'year', value: 1 })()).toBe(31_536_000_000);
    expect(require({ unit: 'year', value: 1e-12 })()).toBe(1);
    expect(require({ unit: 'year', value: 300_000 })).toThrow('x must be');
    expect(require({ unit: 'month', value: -1e-10 })).toThrow('x must be');
    expect(require({ unit: 'week', value: -1 })).toThrow('x must be');
    expect(
      DurationMultipliers.requireSeconds({ duration: { unit: 'year', value: 1e-12 }, name }),
    ).toBe(1);
  });

  test('requireMilliseconds and requireSeconds accept the restored units', () => {
    expect(
      DurationMultipliers.requireMilliseconds({ duration: { unit: 'week', value: 1 }, name: 'x' }),
    ).toBe(604_800_000);
    expect(
      DurationMultipliers.requireSeconds({ duration: { unit: 'month', value: 1 }, name: 'x' }),
    ).toBe(2_592_000);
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
