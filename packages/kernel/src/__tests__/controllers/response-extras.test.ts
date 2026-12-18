import { ResponseExtra } from '#src/controllers/rest/extras';
import type { TResponseExtra } from '#src/controllers/rest/extras';
import { describe, expect, test } from 'bun:test';

const offered: Record<string, TResponseExtra> = {
  summary: () => {
    return 'summary';
  },
  counts: {
    isDefault: true,
    compute: () => {
      return 'counts';
    },
  },
  facets: {
    keys: ['status', 'category', 'tag'],
    compute: ({ keys }) => {
      return keys;
    },
  },
};

const resolve = (header: string) => {
  return ResponseExtra.resolve({ requested: ResponseExtra.parse({ header }), offered });
};

describe('parsing x-request-extra', () => {
  test('plain, switched-off and grouped entries, whitespace and empty entries ignored', () => {
    expect(ResponseExtra.parse({ header: ' summary , -counts,, facets( status , tag ) ' })).toEqual(
      [
        { name: 'summary', isExcluded: false, keys: undefined },
        { name: 'counts', isExcluded: true, keys: undefined },
        { name: 'facets', isExcluded: false, keys: ['status', 'tag'] },
      ],
    );
  });

  test('no header is no entry', () => {
    expect(ResponseExtra.parse({ header: undefined })).toEqual([]);
    expect(ResponseExtra.parse({ header: '  ' })).toEqual([]);
  });

  for (const malformed of ['facets(status', 'a b', 'facets((x))', '1abc', 'facets(st atus)', '*']) {
    test(`'${malformed}' is a 400, never evaluated`, () => {
      expect(() => {
        return ResponseExtra.parse({ header: malformed });
      }).toThrow(/x-request-extra/);
    });
  }
});

describe('resolving against what a route offers', () => {
  test('the default runs unasked; asked extras join it', () => {
    expect([...resolve('summary').keys()]).toEqual(['summary', 'counts']);
  });

  test('a group receives the keys asked for, de-duplicated in order', () => {
    expect(resolve('facets(tag,status),facets(tag)').get('facets')).toEqual(['tag', 'status']);
  });

  test('-name switches a default off, -* every default', () => {
    expect([...resolve('-counts').keys()]).toEqual([]);
    expect([...resolve('-*,summary').keys()]).toEqual(['summary']);
  });

  const rejected: Array<[string, RegExp]> = [
    ['nope', /Unknown extra requested: nope \| This route offers: summary, counts, facets/],
    ['-nope', /Unknown extra requested: nope/],
    ['facets', /Extra 'facets' needs keys: status, category, tag/],
    ['facets()', /Extra 'facets' needs keys/],
    ['facets(price)', /Unknown key for extra 'facets': price \| It offers: status, category, tag/],
    ['summary(x)', /Extra 'summary' takes no keys/],
  ];

  for (const [header, message] of rejected) {
    test(`'${header}' is a 400`, () => {
      expect(() => {
        return resolve(header);
      }).toThrow(message);
    });
  }
});

describe('computing the plan', () => {
  test('each value under its name, the group given its keys', async () => {
    const plan = resolve('facets(status),summary');

    const result = await ResponseExtra.compute({ plan, offered });
    expect(result).toEqual({
      facets: ['status'],
      summary: 'summary',
      counts: 'counts',
    });
  });

  test('an extra that throws synchronously beside one already running rejects once, nothing left unhandled', async () => {
    const throwing: Record<string, TResponseExtra> = {
      slow: async () => {
        await Bun.sleep(5);
        throw new Error('slow failed');
      },
      fast: () => {
        throw new Error('fast failed');
      },
    };
    const unhandled: Array<unknown> = [];

    const onUnhandled = (reason: unknown) => {
      return unhandled.push(reason);
    };

    process.on('unhandledRejection', onUnhandled);

    try {
      const plan = ResponseExtra.resolve({
        requested: ResponseExtra.parse({ header: 'slow,fast' }),
        offered: throwing,
      });
      let failure: string | undefined;

      try {
        await ResponseExtra.compute({ plan, offered: throwing });
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      }

      await Bun.sleep(20);
      expect(failure).toBe('fast failed');
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('review cases', () => {
  test('a group never runs unasked, even declared as a default at runtime', () => {
    const mislabelled: Record<string, TResponseExtra> = {};
    Reflect.set(mislabelled, 'group', {
      keys: ['a'],
      isDefault: true,
      compute: () => {
        return 'ran';
      },
    });

    expect([...ResponseExtra.resolve({ requested: [], offered: mislabelled }).keys()]).toEqual([]);
  });

  test('switching a default off with keys is a 400', () => {
    expect(() => {
      return resolve('-counts(status)');
    }).toThrow(/Switching 'counts' off takes no keys/);
  });
});
