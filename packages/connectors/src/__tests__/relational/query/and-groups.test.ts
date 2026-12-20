import { SqliteFilterBuilder } from '#src/relational/sqlite/query/index';
import type { TWhere } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

const merge = (defaultWhere: TWhere, userWhere: TWhere) => {
  return new SqliteFilterBuilder().mergeFilter({
    defaultFilter: { where: defaultWhere },
    userFilter: { where: userWhere },
  });
};

describe('and groups that cannot be joined are refused', () => {
  const cases: Array<[string, TWhere, TWhere]> = [
    // @ts-expect-error: `and` is typed as a list; an untyped caller can send an object
    ['an object beside a list', { and: [{ a: 1 }] }, { and: { id: 1 } }],
    // @ts-expect-error: the same, with a string
    ['a string beside a list', { and: [{ a: 1 }] }, { and: 'ab' }],
    // @ts-expect-error: the same, while another key meets a default
    ['an object while another key meets a default', { a: 1 }, { a: 2, and: { id: 1 } }],
  ];

  test.each(cases)('%s', (_label, defaultWhere, userWhere) => {
    expect(() => {
      return merge(defaultWhere, userWhere);
    }).toThrow("'and' must be a list");
  });

  test('two lists are joined, and an object that meets nothing is kept', () => {
    expect(merge({ and: [{ a: 1 }] }, { and: [{ id: 1 }] }).where).toEqual({
      and: [{ a: 1 }, { id: 1 }],
    });
    // @ts-expect-error: an object under `and` is read as one condition
    const kept = merge({ a: 1 }, { and: { id: 1 } });

    expect<unknown>(kept.where).toEqual({ a: 1, and: { id: 1 } });
  });
});
