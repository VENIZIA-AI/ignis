import { ApplicationError } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';

/** An include names a declared relation or it is a 400 - an inherited name is not a relation, and the name is echoed the way column names are. */
const capture = (task: () => unknown): ApplicationError => {
  try {
    task();
  } catch (error) {
    if (ApplicationError.isApplicationError(error)) {
      return error;
    }

    throw error;
  }

  throw new Error('expected an error');
};

describe.each([
  [
    'postgres',
    () => {
      return new PostgresQueryDialect();
    },
  ],
  [
    'sqlite',
    () => {
      return new SqliteQueryDialect();
    },
  ],
])('toInclude, %s - an unknown relation', (_engine, build) => {
  const dialect = build();
  const relations = { owner: { type: 'one' } } as never;

  test.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'])(
    'the inherited name %p is a not-found error, not an internal one',
    (name) => {
      const error = capture(() => {
        return dialect.toInclude({ include: [name] as never, relations });
      });

      expect(error.statusCode).toBe(400);
      expect(error.message).toContain('Relation NOT FOUND');
    },
  );

  test('an unknown name in the object form is the same error', () => {
    const error = capture(() => {
      return dialect.toInclude({ include: [{ relation: 'constructor' }] as never, relations });
    });

    expect(error.statusCode).toBe(400);
  });

  test('the name is echoed escaped, on one line', () => {
    const error = capture(() => {
      return dialect.toInclude({ include: ['bad\nFORGED name'] as never, relations });
    });

    expect(error.message).not.toContain('\n');
    expect(error.message).toContain('bad\\u000aFORGED name');
  });

  test.each([[['zzz']], [{ a: 1 }], [42], [true]])(
    'a relation name that is not a string (%p) is a 400 invalid-format error, not a TypeError',
    (value) => {
      const error = capture(() => {
        return dialect.toInclude({ include: [{ relation: value }] as never, relations });
      });

      expect(error.statusCode).toBe(400);
      expect(error.message).toContain('Invalid include format');
    },
  );

  test.each([[null], [undefined], [7]])(
    'an include entry that is %p is a 400 invalid-format error',
    (entry) => {
      const error = capture(() => {
        return dialect.toInclude({ include: [entry] as never, relations });
      });

      expect(error.statusCode).toBe(400);
      expect(error.message).toContain('Invalid include format');
    },
  );
});
