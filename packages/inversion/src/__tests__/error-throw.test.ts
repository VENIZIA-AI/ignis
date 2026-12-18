import { describe, expect, spyOn, test } from 'bun:test';
import { ApplicationError, CoreErrorCodes, getError } from '#src/modules/index';
import type { TError } from '#src/modules/index';

const caught = (task: () => unknown) => {
  try {
    task();
  } catch (error) {
    return error;
  }

  return undefined;
};

/** Compiles only while TypeScript knows that nothing runs after these calls. */
const required = (value?: string): string => {
  if (value) {
    return value;
  }

  ApplicationError.throw({ message: 'missing' });
};

const supported = (value?: string): string => {
  if (value) {
    return value;
  }

  ApplicationError.throwNotSupported({ scope: 'Probe', feature: 'value' });
};

const described = (error: unknown) => {
  if (!(error instanceof ApplicationError)) {
    return error;
  }

  const { message, statusCode, normalized, extra, logLevel, cause } = error;

  return { type: error.constructor, message, statusCode, normalized, extra, logLevel, cause };
};

describe('ApplicationError.throw', () => {
  const cases: Array<[string, TError]> = [
    [
      'a message with a code, a cause and extra',
      {
        statusCode: 409,
        messageCode: CoreErrorCodes.DATABASE_CONFLICT,
        message: 'taken',
        cause: new Error('driver'),
        extra: { table: 'item' },
        logLevel: 'warn',
      },
    ],
    [
      'a catalogued error',
      {
        error: {
          message: { text: 'Item not found', code: 'app.item.not_found' },
          statusCode: 404,
        },
        messageArgs: { id: 1 },
      },
    ],
  ];

  test.each(cases)('throws what getError builds: %s', (_label, opts) => {
    const thrown = caught(() => {
      return ApplicationError.throw(opts);
    });

    expect(described(thrown)).toEqual(described(getError(opts)));
  });

  test('works when it is called without the class', () => {
    const { throw: raise, throwNotSupported } = ApplicationError;

    expect(
      caught(() => {
        return raise({ message: 'detached' });
      }),
    ).toBeInstanceOf(ApplicationError);
    expect(
      caught(() => {
        return throwNotSupported({ scope: 'A', feature: 'b' });
      }),
    ).toBeInstanceOf(ApplicationError);
  });

  test('throws a plain ApplicationError when called on a subclass', () => {
    class OwnError extends ApplicationError {}

    const thrown = caught(() => {
      return OwnError.throw({ message: 'own' });
    });

    expect(thrown).toBeInstanceOf(ApplicationError);
    expect(thrown).not.toBeInstanceOf(OwnError);
  });

  test('ends the function that calls it', () => {
    expect(required('a')).toBe('a');
    expect(supported('b')).toBe('b');
    expect(() => {
      return required();
    }).toThrow('missing');
  });
});

describe('ApplicationError.throwNotSupported', () => {
  test('throws a 501 with the not-supported code and logs nothing', () => {
    const levels = ['debug', 'info', 'log', 'warn', 'error'] as const;
    const spies = levels.map((level) => {
      return spyOn(console, level);
    });

    const thrown = caught(() => {
      return ApplicationError.throwNotSupported({ scope: 'Repository', feature: 'Transactions' });
    });

    expect(thrown).toMatchObject({
      statusCode: 501,
      normalized: { code: 'core.not_supported' },
      message: '[Repository] Transactions is not supported.',
    });

    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});
