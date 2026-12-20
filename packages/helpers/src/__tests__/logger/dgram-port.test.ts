import { WinstonLoggerFactory } from '#src/modules/logger/winston/index';
import { afterEach, describe, expect, test } from 'bun:test';

const KEY = 'APP_ENV_LOGGER_DGRAM_PORT';

const before = process.env[KEY];

afterEach(() => {
  if (before === undefined) {
    delete process.env[KEY];

    return;
  }

  process.env[KEY] = before;
});

const portOf = (value: string | undefined) => {
  delete process.env[KEY];

  if (value !== undefined) {
    process.env[KEY] = value;
  }

  return WinstonLoggerFactory.resolveDefaultTransportOptions().info.dgram?.port;
};

describe('APP_ENV_LOGGER_DGRAM_PORT', () => {
  test('unset or blank leaves DGRAM off', () => {
    expect([undefined, '', '  '].map(portOf)).toEqual([undefined, undefined, undefined]);
  });

  test('a whole number from 1 to 65535 is the port', () => {
    expect(['1', ' 514 ', '65535'].map(portOf)).toEqual([1, 514, 65_535]);
  });

  test("text that is no number keeps the read's error as the cause", () => {
    expect(() => {
      return portOf('abc');
    }).toThrow(
      expect.objectContaining({
        cause: expect.objectContaining({ message: '[toNumber] "abc" is not a number' }),
      }),
    );
  });

  for (const value of ['0', 'abc', '514.7', '-1', '65536', '70000']) {
    test(`${value} is refused, naming the variable`, () => {
      expect(() => {
        return portOf(value);
      }).toThrow(`${KEY} must be a whole number from 1 to 65535`);
    });
  }
});
