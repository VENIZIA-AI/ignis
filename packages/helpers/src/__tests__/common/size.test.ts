import { describe, expect, test } from 'bun:test';
import { SizeAliases, SizeMultipliers, SizeUnits } from '#src/common/constants/size';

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
  test('each multiplier is its predecessor times 1024, so no arm can drift alone', () => {
    expect(SizeMultipliers.BYTE).toBe(1);
    expect(SizeMultipliers.KILOBYTE).toBe(1024);
    expect(SizeMultipliers.MEGABYTE).toBe(1024 * SizeMultipliers.KILOBYTE);
    expect(SizeMultipliers.GIGABYTE).toBe(1024 * SizeMultipliers.MEGABYTE);
    expect(SizeMultipliers.TERABYTE).toBe(1024 * SizeMultipliers.GIGABYTE);
  });

  test('BY_UNIT covers every unit in the vocabulary', () => {
    const units = SizeUnits.values();

    for (const unit of units) {
      expect(typeof SizeMultipliers.BY_UNIT[unit]).toBe('number');
    }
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
    expect(SizeMultipliers.require({ size: { unit: 'megabyte', value: 2 }, name: 'maxSize' })).toBe(
      2_097_152,
    );
    expect(SizeMultipliers.require({ size: { unit: 'byte', value: 0 }, name: 'maxSize' })).toBe(0);
    expect(() => {
      return SizeMultipliers.require({ size: { unit: 'megabyte', value: -1 }, name: 'maxSize' });
    }).toThrow(/maxSize must be/);
    expect(() => {
      return SizeMultipliers.require({ size: foreign('{"unit":"mb","value":1}'), name: 'maxSize' });
    }).toThrow(/maxSize must be/);
    expect(() => {
      return SizeMultipliers.require({ size: foreign('5'), name: 'limits.maxMessageSize' });
    }).toThrow(/limits.maxMessageSize/);
  });

  test('fromBytes is the inverse and stays fractional', () => {
    expect(SizeMultipliers.fromBytes({ bytes: 1536, unit: 'kilobyte' })).toBe(1.5);
    expect(SizeMultipliers.fromBytes({ bytes: 26_214_400, unit: 'megabyte' })).toBe(25);
    expect(SizeMultipliers.fromBytes(foreign('{"bytes":1,"unit":"petabyte"}'))).toBeNull();
  });

  test('convert goes unit to unit through bytes', () => {
    expect(SizeMultipliers.convert({ value: 2, from: 'megabyte', to: 'kilobyte' })).toBe(2048);
    expect(SizeMultipliers.convert({ value: 512, from: 'megabyte', to: 'gigabyte' })).toBe(0.5);
    expect(
      SizeMultipliers.convert(foreign('{"value":1,"from":"megabyte","to":"nope"}')),
    ).toBeNull();
  });

  test('parse reads a written size, aliases and spacing included', () => {
    expect(SizeMultipliers.parse('25mb')).toEqual({ unit: 'megabyte', value: 25 });
    expect(SizeMultipliers.parse('1.5 KB')).toEqual({ unit: 'kilobyte', value: 1.5 });
    expect(SizeMultipliers.parse('64 kib')).toEqual({ unit: 'kilobyte', value: 64 });
    expect(SizeMultipliers.parse('2 Gigabytes')).toEqual({ unit: 'gigabyte', value: 2 });
    expect(SizeMultipliers.parse('300b')).toEqual({ unit: 'byte', value: 300 });
    expect(SizeMultipliers.parse('10 parsecs')).toBeNull();
    expect(SizeMultipliers.parse('mb')).toBeNull();
    expect(SizeMultipliers.parse(foreign('5'))).toBeNull();
  });

  test('parseToBytes goes straight from text to bytes', () => {
    expect(SizeMultipliers.parseToBytes('25mb')).toBe(26_214_400);
    expect(SizeMultipliers.parseToBytes('nonsense')).toBeNull();
  });
});

describe('SizeAliases - written spellings', () => {
  test('resolves a spelling in any case, and null for an unknown one', () => {
    expect(SizeAliases.resolve('MB')).toBe('megabyte');
    expect(SizeAliases.resolve('mb')).toBe('megabyte');
    expect(SizeAliases.resolve(' Mb ')).toBe('megabyte');
    expect(SizeAliases.resolve('bytes')).toBe('byte');
    expect(SizeAliases.resolve('TiB')).toBe('terabyte');
    expect(SizeAliases.resolve('zz')).toBeNull();
    expect(SizeAliases.resolve(foreign('1'))).toBeNull();
  });
});
