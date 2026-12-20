import { SizeMultipliers, SizeUnits } from '#src/common/constants/size';
import { describe, expect, test } from 'bun:test';

/** JSON.parse answers any, so a value the types refuse reaches the code under test without a cast. */
const foreign = (text: string) => {
  return JSON.parse(text);
};

describe('SizeUnits - the unit vocabulary', () => {
  test('every declared unit is valid, so isValid cannot drift from the constants', () => {
    const declared = SizeUnits.values();

    expect(declared.length).toBe(5);

    for (const unit of declared) {
      expect(SizeUnits.isValid(unit)).toBe(true);
    }
  });

  test('a unit outside the vocabulary is refused', () => {
    expect(SizeUnits.isValid('petabyte')).toBe(false);
    expect(SizeUnits.isValid('')).toBe(false);
    expect(SizeUnits.isValid('MEGABYTE')).toBe(false);
  });
});

describe('SizeMultipliers - converting a size to bytes', () => {
  test('each unit is the one before it times 1024', () => {
    expect(SizeMultipliers.toBytes({ unit: 'byte', value: 1 })).toBe(1);
    expect(SizeMultipliers.toBytes({ unit: 'kilobyte', value: 1 })).toBe(1024);
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: 1 })).toBe(1024 ** 2);
    expect(SizeMultipliers.toBytes({ unit: 'gigabyte', value: 1 })).toBe(1024 ** 3);
    expect(SizeMultipliers.toBytes({ unit: 'terabyte', value: 1 })).toBe(1024 ** 4);
  });

  test('converts the values a consumer already depends on', () => {
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: 25 })).toBe(26_214_400);
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: 10 })).toBe(10_485_760);
    expect(SizeMultipliers.toBytes({ unit: 'kilobyte', value: 64 })).toBe(65_536);
    expect(SizeMultipliers.toBytes({ unit: 'byte', value: 255 })).toBe(255);
  });

  test('zero is a real size, not an absent one', () => {
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: 0 })).toBe(0);
  });

  test('a fractional size rounds to whole bytes', () => {
    expect(SizeMultipliers.toBytes({ unit: 'kilobyte', value: 1.5 })).toBe(1536);
    expect(SizeMultipliers.toBytes({ unit: 'byte', value: 1.4 })).toBe(1);
  });

  test('null, a foreign unit and a non-finite value answer null', () => {
    expect(SizeMultipliers.toBytes(null)).toBeNull();
    expect(SizeMultipliers.toBytes(foreign('{"unit":"petabyte","value":1}'))).toBeNull();
    expect(SizeMultipliers.toBytes(foreign('{"unit":"constructor","value":1}'))).toBeNull();
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: Number.NaN })).toBeNull();
    expect(SizeMultipliers.toBytes({ unit: 'megabyte', value: Infinity })).toBeNull();
  });

  test('require answers whole bytes and throws, naming the option, for a size that is not one', () => {
    expect(
      SizeMultipliers.requireBytes({ size: { unit: 'megabyte', value: 2 }, name: 'maxSize' }),
    ).toBe(2_097_152);
    expect(
      SizeMultipliers.requireBytes({ size: { unit: 'byte', value: 0 }, name: 'maxSize' }),
    ).toBe(0);
    expect(() => {
      return SizeMultipliers.requireBytes({
        size: { unit: 'megabyte', value: -1 },
        name: 'maxSize',
      });
    }).toThrow(/maxSize must be/);
    expect(() => {
      return SizeMultipliers.requireBytes({
        size: foreign('{"unit":"mb","value":1}'),
        name: 'maxSize',
      });
    }).toThrow(/maxSize must be/);
    expect(() => {
      return SizeMultipliers.requireBytes({ size: foreign('5'), name: 'limits.maxMessageSize' });
    }).toThrow(/limits.maxMessageSize/);
  });
});
