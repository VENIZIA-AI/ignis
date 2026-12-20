import { ApplicationEnvironment } from '#src/modules/env/index';
import { Parser } from '#src/modules/parser/index';
import { describe, expect, test } from 'bun:test';

const makeEnvironment = (values: Record<string, string>) => {
  return new ApplicationEnvironment({ prefix: 'APP_ENV', envs: values });
};

describe('ApplicationEnvironment.get - options form', () => {
  test('plain get returns the raw value', () => {
    const environment = makeEnvironment({ APP_ENV_PLAIN: 'value-1' });
    expect(environment.get('APP_ENV_PLAIN')).toBe('value-1');
  });

  test('defaultValue applies when the key is absent', () => {
    const environment = makeEnvironment({});
    expect(environment.get('APP_ENV_MISSING', { defaultValue: 'fallback' })).toBe('fallback');
  });

  test('transform runs on the raw value', () => {
    const environment = makeEnvironment({ APP_ENV_NODES: ' a:1 , b:2 ,, c:3 ' });
    const nodes = environment.get<string[]>('APP_ENV_NODES', {
      transform: (value) => {
        return Parser.toDelimitedArray({ input: value });
      },
    });
    expect(nodes).toEqual(['a:1', 'b:2', 'c:3']);
  });

  test('defaultValue applies when transform yields null/undefined', () => {
    const environment = makeEnvironment({});
    const value = environment.get<string | undefined>('APP_ENV_MISSING_2', {
      defaultValue: 'after-transform-fallback',
      transform: () => {
        return undefined;
      },
    });
    expect(value).toBe('after-transform-fallback');
  });
});

describe('env transforms', () => {
  test('toDelimitedArray splits, trims, and drops empties', () => {
    expect(Parser.toDelimitedArray({ input: ' one, two ,, three ' })).toEqual([
      'one',
      'two',
      'three',
    ]);
    expect(Parser.toDelimitedArray({ input: undefined })).toEqual([]);
    expect(Parser.toDelimitedArray({ input: 'a|b| c', separator: '|' })).toEqual(['a', 'b', 'c']);
  });
});

describe('ApplicationEnvironment.get - a present-but-empty value', () => {
  test('an empty value falls back to defaultValue', () => {
    const environment = makeEnvironment({ APP_ENV_EMPTY: '' });
    expect(environment.get('APP_ENV_EMPTY', { defaultValue: 'fallback' })).toBe('fallback');
  });

  test('a whitespace-only value falls back too - a hand-edited env file pads', () => {
    const environment = makeEnvironment({ APP_ENV_BLANK: '   ' });
    expect(environment.get('APP_ENV_BLANK', { defaultValue: 'fallback' })).toBe('fallback');
  });

  test('transform is not called for the empty value: the default answers', () => {
    const environment = makeEnvironment({ APP_ENV_EMPTY_2: '' });
    const seen: Array<unknown> = [];
    const value = environment.get<string | undefined>('APP_ENV_EMPTY_2', {
      defaultValue: 'fallback',
      transform: (raw) => {
        seen.push(raw);

        return raw;
      },
    });
    // A length check: `toEqual` treats `[]` and `[undefined]` as equal.
    expect(seen).toHaveLength(0);
    expect(value).toBe('fallback');
  });

  test('with NO defaultValue an empty value is still returned as-is', () => {
    const environment = makeEnvironment({ APP_ENV_EMPTY_3: '' });
    expect(environment.get('APP_ENV_EMPTY_3')).toBe('');
  });

  test('a meaningful falsy value is untouched', () => {
    const environment = makeEnvironment({ APP_ENV_ZERO: '0', APP_ENV_FALSE: 'false' });
    expect(environment.get('APP_ENV_ZERO', { defaultValue: '9' })).toBe('0');
    expect(environment.get('APP_ENV_FALSE', { defaultValue: 'true' })).toBe('false');
  });
});

describe('ApplicationEnvironment.get - an inherited property name is not a variable', () => {
  test.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])(
    '%s reads as unset, so the default applies',
    (name) => {
      const environment = makeEnvironment({});

      expect(environment.get(name)).toBeUndefined();
      expect(environment.get(name, { defaultValue: 'fallback' })).toBe('fallback');
    },
  );
});

describe('ApplicationEnvironment.getRequired', () => {
  test('answers a value that is set', () => {
    const environment = makeEnvironment({ APP_ENV_SECRET: 's3cret' });

    expect(environment.getRequired('APP_ENV_SECRET')).toBe('s3cret');
  });

  test('throws an error naming the key when the variable is unset', () => {
    const environment = makeEnvironment({});

    expect(() => {
      return environment.getRequired('APP_ENV_MISSING_KEY');
    }).toThrow('APP_ENV_MISSING_KEY');
  });

  test('throws for an empty and for a whitespace-only value, the blank rule of get', () => {
    const environment = makeEnvironment({ APP_ENV_EMPTY_REQ: '', APP_ENV_BLANK_REQ: '   ' });

    expect(() => {
      return environment.getRequired('APP_ENV_EMPTY_REQ');
    }).toThrow('APP_ENV_EMPTY_REQ');
    expect(() => {
      return environment.getRequired('APP_ENV_BLANK_REQ');
    }).toThrow('APP_ENV_BLANK_REQ');
  });

  test('answers a value set after construction', () => {
    const environment = makeEnvironment({});
    environment.set('APP_ENV_LATE', 'value');

    expect(environment.getRequired('APP_ENV_LATE')).toBe('value');
  });

  test('a transform receives the string and its result is answered', () => {
    const environment = makeEnvironment({ APP_ENV_PORT_REQ: '8080' });

    expect(environment.getRequired('APP_ENV_PORT_REQ', { transform: Number })).toBe(8080);
  });

  test('a transform never runs for an unset or blank value, which throws first', () => {
    const environment = makeEnvironment({ APP_ENV_BLANK_T: '  ' });
    let calls = 0;

    const transform = (raw: string) => {
      calls += 1;

      return raw;
    };

    expect(() => {
      return environment.getRequired('APP_ENV_BLANK_T', { transform });
    }).toThrow('is not set');
    expect(() => {
      return environment.getRequired('APP_ENV_NONE_T', { transform });
    }).toThrow('is not set');
    expect(calls).toBe(0);
  });

  test('a transform that answers undefined or null throws "is not valid"', () => {
    const environment = makeEnvironment({ APP_ENV_MODE_REQ: 'weird' });

    expect(() => {
      return environment.getRequired('APP_ENV_MODE_REQ', {
        transform: () => {
          return undefined;
        },
      });
    }).toThrow('APP_ENV_MODE_REQ is not valid');
    expect(() => {
      return environment.getRequired('APP_ENV_MODE_REQ', {
        transform: () => {
          return null;
        },
      });
    }).toThrow('is not valid');
  });
});

describe('ApplicationEnvironment.get - a defaultValue answers for an unset or blank variable', () => {
  const UNSET: Array<{ title: string; envs: Record<string, string> }> = [
    { title: 'unset', envs: {} },
    { title: 'empty', envs: { APP_ENV_N: '' } },
    { title: 'spaces', envs: { APP_ENV_N: '   ' } },
  ];

  /** A transform that counts its calls and keeps what it was given. */
  const counted = () => {
    const seen: Array<string | undefined> = [];

    return {
      seen,
      transform: (raw: string | undefined) => {
        seen.push(raw);

        return Parser.toNumber({ input: raw });
      },
    };
  };

  for (const { title, envs } of UNSET) {
    test(`${title}: the transform is not called, whatever the default`, () => {
      const environment = makeEnvironment(envs);
      const { seen, transform } = counted();
      const answers = [5, 0, -1].map((defaultValue) => {
        return environment.get('APP_ENV_N', { transform, defaultValue });
      });
      const others = [
        environment.get('APP_ENV_N', {
          transform: () => {
            return true;
          },
          defaultValue: false,
        }),
        environment.get('APP_ENV_N', {
          transform: () => {
            return 'x';
          },
          defaultValue: '',
        }),
        environment.get<string | null>('APP_ENV_N', {
          transform: () => {
            return 'x';
          },
          defaultValue: null,
        }),
      ];

      expect(answers).toStrictEqual([5, 0, -1]);
      expect(others).toStrictEqual([false, '', null]);
      expect(seen).toHaveLength(0);
    });
  }

  test('with no default, or an undefined one, the transform is called with the value as it is', () => {
    for (const [envs, raw] of [
      [{}, undefined],
      [{ APP_ENV_N: '' }, ''],
      [{ APP_ENV_N: '   ' }, '   '],
    ] as const) {
      const environment = makeEnvironment({ ...envs });
      const seen: Array<string | undefined> = [];

      const transform = (value: string | undefined) => {
        seen.push(value);

        return 1;
      };

      environment.get('APP_ENV_N', { transform });
      environment.get('APP_ENV_N', { transform, defaultValue: undefined });

      expect(seen).toStrictEqual([raw, raw]);
    }
  });

  test('a set value that is bad still throws, with a default', () => {
    const environment = makeEnvironment({ APP_ENV_N: 'abc' });
    const { seen, transform } = counted();

    expect(() => {
      return environment.get('APP_ENV_N', { transform, defaultValue: 5 });
    }).toThrow('is not a number');
    expect(seen).toStrictEqual(['abc']);
  });

  test('a set value the transform answers nothing for gets the default', () => {
    const environment = makeEnvironment({ APP_ENV_N: 'abc' });
    const answers = [undefined, null].map((nothing) => {
      return environment.get('APP_ENV_N', {
        transform: () => {
          return nothing;
        },
        defaultValue: 5,
      });
    });

    expect(answers).toEqual([5, 5]);
  });
});
