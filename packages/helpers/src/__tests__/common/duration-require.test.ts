import { DurationMultipliers, DurationUnits, type IDuration } from '#src/common/constants/duration';
import { describe, expect, test } from 'bun:test';

const messageOf = (task: () => unknown) => {
  try {
    task();

    return '';
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

describe('DurationMultipliers.requireMilliseconds and requireSeconds', () => {
  test('a duration becomes whole milliseconds or seconds', () => {
    const duration: IDuration = { value: 1.5, unit: DurationUnits.MINUTE };

    expect(DurationMultipliers.requireMilliseconds({ duration, name: 'timeout' })).toBe(90_000);
    expect(DurationMultipliers.requireSeconds({ duration, name: 'timeout' })).toBe(90);
    expect(
      DurationMultipliers.requireSeconds({
        duration: { value: 1500, unit: DurationUnits.MILLISECOND },
        name: 'timeout',
      }),
    ).toBe(2);
  });

  test('a positive duration under half a second is one second, not 0 (a library reads 0 as never)', () => {
    expect(
      DurationMultipliers.requireSeconds({
        duration: { value: 200, unit: DurationUnits.MILLISECOND },
        name: 'idleTimeout',
      }),
    ).toBe(1);
    expect(
      DurationMultipliers.requireSeconds({
        duration: { value: 0, unit: DurationUnits.MILLISECOND },
        name: 'idleTimeout',
      }),
    ).toBe(0);
  });

  test('zero is a duration: it is the caller who decides what zero means', () => {
    expect(
      DurationMultipliers.requireMilliseconds({
        duration: { value: 0, unit: DurationUnits.SECOND },
        name: 'delay',
      }),
    ).toBe(0);
  });

  test('a negative, non-finite, overflowing or unknown-unit duration throws and names the option', () => {
    const bad: IDuration[] = [
      { value: -1, unit: DurationUnits.SECOND },
      { value: Number.NaN, unit: DurationUnits.SECOND },
      { value: 1e300, unit: DurationUnits.YEAR },
      JSON.parse('{"value":1,"unit":"parsec"}'),
    ];

    for (const duration of bad) {
      expect(
        messageOf(() => {
          return DurationMultipliers.requireMilliseconds({ duration, name: 'x.timeout' });
        }),
      ).toContain('x.timeout must be');
    }
  });
});
