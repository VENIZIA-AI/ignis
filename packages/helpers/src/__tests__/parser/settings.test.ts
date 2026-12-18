import { Parser } from '#src/modules/parser/index';
import { describe, expect, test } from 'bun:test';

/**
 * The accepted vocabulary is a contract: `x-request-count` is spelled `'true'`/`'false'` by one package of this house
 * and `'1'`/`'0'` by another, and only this parser makes them compatible.
 */
describe('toBoolean', () => {
  test.each(['true', '1', 'yes', 'on', 'y', 'enabled', 'TRUE', 'Yes', ' on ', true, 1])(
    'reads %p as true',
    (input) => {
      expect(Parser.toBoolean({ input })).toBe(true);
    },
  );

  test.each(['false', '0', 'no', 'off', 'n', 'disabled', 'FALSE', 'No', ' off ', false, 0])(
    'reads %p as false',
    (input) => {
      expect(Parser.toBoolean({ input })).toBe(false);
    },
  );

  test.each(['', '  ', null, undefined])('reads an absent value %p as false', (input) => {
    expect(Parser.toBoolean({ input })).toBe(false);
  });

  test.each([
    ['an unknown word', 'anything'],
    ['a longer number', '00'],
    ['another number', 2],
    ['NaN', Number.NaN],
    ['an object', {}],
    ['a list', ['true']],
    ['a name of Object', 'constructor'],
  ])('refuses %s with a 400', (_, input) => {
    expect(() => {
      return Parser.toBoolean({ input });
    }).toThrow(/\[toBoolean\] .* is not a boolean/);
    expect(() => {
      return Parser.toBoolean({ input });
    }).toThrow(expect.objectContaining({ statusCode: 400 }));
  });

  test('refuses a long run of spaces before a letter in linear time', () => {
    const started = performance.now();

    expect(() => {
      return Parser.toBoolean({ input: `${' '.repeat(100_000)}x` });
    }).toThrow();
    expect(performance.now() - started).toBeLessThan(500);
  });

  test('names the setting in the message when given its name', () => {
    expect(() => {
      return Parser.toBoolean({ input: 'maybe', name: 'APP_ENV_A' });
    }).toThrow('[toBoolean] APP_ENV_A: "maybe" is not a boolean');
  });

  test('echoes a long rejected value shortened', () => {
    expect(() => {
      return Parser.toBoolean({ input: 'x'.repeat(500) });
    }).toThrow(/^.{0,120}$/);
  });
});

describe('toDelimitedArray', () => {
  test('splits, trims and drops empty entries', () => {
    expect(Parser.toDelimitedArray({ input: 'a, b , ,c' })).toEqual(['a', 'b', 'c']);
    expect(Parser.toDelimitedArray({ input: 'a|b', separator: '|' })).toEqual(['a', 'b']);
    expect(Parser.toDelimitedArray({ input: '' })).toEqual([]);
    expect(Parser.toDelimitedArray({ input: null })).toEqual([]);
    expect(Parser.toDelimitedArray({ input: undefined })).toEqual([]);
  });
});

describe('toNumber', () => {
  test('unset and blank throw', () => {
    for (const input of [undefined, null, '', '   ']) {
      expect(() => {
        return Parser.toNumber({ input });
      }).toThrow('is not a number');
    }
  });

  test('a decimal number as text answers its value: zero, negative, padded, fraction, exponent', () => {
    expect(Parser.toNumber({ input: '0' })).toBe(0);
    expect(Parser.toNumber({ input: '-5' })).toBe(-5);
    expect(Parser.toNumber({ input: '+7' })).toBe(7);
    expect(Parser.toNumber({ input: ' 12 ' })).toBe(12);
    expect(Parser.toNumber({ input: '1e3' })).toBe(1000);
    expect(Parser.toNumber({ input: '-2.5E-1' })).toBe(-0.25);
    expect(Parser.toNumber({ input: '.5' })).toBe(0.5);
    expect(Parser.toNumber({ input: '5.' })).toBe(5);
    expect(Parser.toNumber({ input: '3000' })).toBe(3000);
  });

  test('a finite number answers itself', () => {
    expect(Parser.toNumber({ input: 42 })).toBe(42);
    expect(Parser.toNumber({ input: 0 })).toBe(0);
  });

  test.each(['abc', '12px', '0x10', '1,000', 'Infinity', '-Infinity', 'NaN', '1e', '--1', '1 2'])(
    '%s throws',
    (input) => {
      expect(() => {
        return Parser.toNumber({ input });
      }).toThrow(/\[toNumber\] .* is not a number/);
    },
  );

  test('a non-finite number, a boolean and an object throw', () => {
    expect(() => {
      return Parser.toNumber({ input: Number.POSITIVE_INFINITY });
    }).toThrow('is not a number');
    expect(() => {
      return Parser.toNumber({ input: Number.NaN });
    }).toThrow('is not a number');
    expect(() => {
      return Parser.toNumber({ input: true });
    }).toThrow('is not a number');
    expect(() => {
      return Parser.toNumber({ input: {} });
    }).toThrow('is not a number');
  });

  test('a value with a control character is echoed escaped, not raw', () => {
    let message = '';

    expect(() => {
      try {
        Parser.toNumber({ input: 'a\nb' });
      } catch (error) {
        message = String(error);

        throw error;
      }
    }).toThrow(/is not a number/);
    expect(message).not.toContain('\n');
  });

  test('a number that is not finite is named as it reads, not as null', () => {
    expect(() => {
      return Parser.toNumber({ input: Number.NaN });
    }).toThrow('[toNumber] NaN is not a number');
    expect(() => {
      return Parser.toNumber({ input: Number.POSITIVE_INFINITY });
    }).toThrow('[toNumber] Infinity is not a number');
    expect(() => {
      return Parser.toNumber({ input: Number.NEGATIVE_INFINITY });
    }).toThrow('[toNumber] -Infinity is not a number');
  });

  test('a long value is echoed cut at 40 characters with an ellipsis', () => {
    const message = (() => {
      try {
        Parser.toNumber({ input: `${'a'.repeat(100)}` });
      } catch (error) {
        return String(error);
      }

      return '';
    })();

    expect(message).toContain(`"${'a'.repeat(40)}..."`);
    expect(message).not.toContain('a'.repeat(41));
    expect(() => {
      return Parser.toNumber({ input: 'a'.repeat(40) });
    }).toThrow(`"${'a'.repeat(40)}" is not a number`);
  });

  test('a very long run of digits ending in a letter is rejected in linear time', () => {
    const started = performance.now();

    expect(() => {
      return Parser.toNumber({ input: `${'1'.repeat(200_000)}x` });
    }).toThrow('is not a number');
    expect(() => {
      return Parser.toNumber({ input: `${'1'.repeat(100_000)}.${'1'.repeat(100_000)}x` });
    }).toThrow('is not a number');

    expect(performance.now() - started).toBeLessThan(200);
  });

  test('a very long valid number still parses', () => {
    const started = performance.now();

    expect(Parser.toNumber({ input: `1${'0'.repeat(200)}` })).toBe(1e200);
    expect(Parser.toNumber({ input: `0.${'0'.repeat(100_000)}1` })).toBe(0);
    expect(Parser.toNumber({ input: `${'0'.repeat(200_000)}7` })).toBe(7);

    expect(performance.now() - started).toBeLessThan(200);
  });
});
