import { describe, expect, test } from 'bun:test';
import type { IRelationalQueryExecutor } from '#src/relational/core/query/common/index';
import { PostgresQueryExecutor } from '#src/relational/postgres/query/executor';
import { SqliteQueryExecutor } from '#src/relational/sqlite/query/executor';

/** The port's own verb set, read off the interface rather than kept by hand. */
type TExecutorVerb = Exclude<keyof IRelationalQueryExecutor<unknown>, 'supportsRowLock'>;

/**
 * Exhaustive BY CONSTRUCTION, and the only reason the verb test below has teeth:
 * `Record<TExecutorVerb, true>` refuses to compile with a verb missing, and the literal's
 * excess-property check refuses an invented one. `bun test` erases types, so `bun run typecheck` is
 * the gate - the runtime assertions only pin the count and the spelling.
 */
const EXECUTOR_VERBS: Record<TExecutorVerb, true> = {
  count: true,
  findFirst: true,
  findMany: true,
  insert: true,
  remove: true,
  select: true,
  update: true,
};

/** Records calls instead of touching a database - the port must be satisfiable with no engine. */
const createFakeExecutor = (): IRelationalQueryExecutor<unknown> & { calls: string[] } => {
  const calls: string[] = [];

  return {
    calls,
    supportsRowLock: false,
    select: async () => {
      calls.push('select');

      return [];
    },
    count: async () => {
      calls.push('count');

      return 0;
    },
    findMany: async () => {
      calls.push('findMany');

      return [];
    },
    findFirst: async () => {
      calls.push('findFirst');

      return null;
    },
    insert: async () => {
      calls.push('insert');

      return { count: 1, rows: [] };
    },
    update: async () => {
      calls.push('update');

      return { count: 1, rows: [] };
    },
    remove: async () => {
      calls.push('remove');

      return { count: 1, rows: [] };
    },
  };
};

describe('IRelationalQueryExecutor', () => {
  test('is implementable without an engine', async () => {
    const executor = createFakeExecutor();
    await executor.select({ connector: {}, table: {} as never });
    await executor.count({ connector: {}, table: {} as never });

    expect(executor.calls).toEqual(['select', 'count']);
  });

  test('exposes exactly seven verbs, and an implementation supplies all of them', () => {
    const declaredVerbs = Object.keys(EXECUTOR_VERBS).sort();

    expect(declaredVerbs).toEqual([
      'count',
      'findFirst',
      'findMany',
      'insert',
      'remove',
      'select',
      'update',
    ]);

    const implementedVerbs = Object.keys(createFakeExecutor())
      .filter((key) => {
        return key !== 'calls' && key !== 'supportsRowLock';
      })
      .sort();
    expect(implementedVerbs).toEqual(declaredVerbs);
  });

  test('a write reports a count even when it returns no rows', async () => {
    const executor = createFakeExecutor();
    const result = await executor.insert({
      connector: {},
      table: {} as never,
      values: { email: 'a@b.c' },
      shouldReturn: false,
    });

    expect(result.rows).toEqual([]);
    expect(typeof result.count).toBe('number');
    expect(result.count).toBe(1);
  });
});

describe('supportsRowLock', () => {
  test('Postgres can lock a row and SQLite cannot, so a lock is never asked of SQLite', () => {
    expect(new PostgresQueryExecutor().supportsRowLock).toBe(true);
    expect(new SqliteQueryExecutor().supportsRowLock).toBe(false);
  });
});
