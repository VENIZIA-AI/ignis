import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import {
  DefaultSqliteRepository,
  SoftDeletableSqliteRepository,
} from '#src/relational/sqlite/repositories/index';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TClass, TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import {
  datasource,
  model,
  RepositoryErrorCodes,
  ScopeFilterMissingBehaviors,
  ScopeFilters,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { TScopeResolution } from './scope-resolution.ts';

/**
 * `access.resolve` on SQLite (libsql): the counterpart of the Postgres suites `pglite-scope-filter` and
 * `scope-write-guard`. The row lock SQLite lacks is pinned in `libsql-scope-through`, the only code that asks for one.
 * The model registry is keyed by table name for the whole process, so this table has its own name.
 */
const TABLE_NAME = 'lite_resolve_items';

const itemsTable = sqliteTable(TABLE_NAME, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchantId: text('merchant_id'),
  name: text('name'),
  tags: text('tags', { mode: 'json' }).$type<string[]>(),
  deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
});

/** What `resolve()` returns right now: each test sets it. `undefined` is "no scope could be resolved". */
let scope: TScopeResolution = { merchantId: 'm-a' };

const resolve = () => {
  return scope;
};

@model({ name: TABLE_NAME, type: 'entity', settings: { access: { resolve } } })
class RejectItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_AssignItem`,
  type: 'entity',
  settings: { access: { resolve, write: { mode: 'assign' } } },
})
class AssignItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_SharedItem`,
  type: 'entity',
  settings: { access: { resolve, write: { sharedRows: true } } },
})
class SharedItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_DeclaredItem`,
  type: 'entity',
  settings: { access: { resolve, columns: ['merchantId'] } },
})
class DeclaredItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_AllowItem`,
  type: 'entity',
  settings: {
    access: { resolve, onMissing: ScopeFilterMissingBehaviors.ALLOW },
  },
})
class AllowItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_SoftItem`,
  type: 'entity',
  settings: { access: { resolve }, query: { filter: { where: { deletedAt: null } } } },
})
class SoftItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@model({
  name: `${TABLE_NAME}_SoftSharedItem`,
  type: 'entity',
  settings: {
    access: { resolve, write: { sharedRows: true } },
    query: { filter: { where: { deletedAt: null } } },
  },
})
class SoftSharedItem extends BaseSqliteEntity<typeof itemsTable> {
  static override schema = itemsTable;
}

@datasource({ driver: LibSQLDriver })
class ResolveSqliteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: ResolveSqliteDataSource.name,
      config: { url: ':memory:' },
      schema: { [TABLE_NAME]: itemsTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}
}

let client: Client;

let dataSource: ResolveSqliteDataSource;

/** The repository for an entity. */
const build = (entityClass: TClass<BaseSqliteEntity<typeof itemsTable>>) => {
  return new DefaultSqliteRepository<typeof itemsTable>(dataSource, { entityClass });
};

/** The repository for an entity that declares a `deletedAt` filter: it can soft delete and restore. */
const buildSoft = (entityClass: TClass<BaseSqliteEntity<typeof itemsTable>>) => {
  return new SoftDeletableSqliteRepository<typeof itemsTable>(dataSource, {
    entityClass,
  });
};

const NOT_SUPPORTED_CODE = 'core.not_supported';

/** The normalized code of an application error, or `undefined` for anything else. */
const errorCode = (error: unknown): string | undefined => {
  return ApplicationError.isApplicationError(error) ? error.normalized.code : undefined;
};

beforeAll(async () => {
  client = createClient({ url: ':memory:' });
  await client.execute(
    `CREATE TABLE ${TABLE_NAME} (id integer primary key autoincrement, merchant_id text, name text, tags text, deleted_at integer)`,
  );
  dataSource = new ResolveSqliteDataSource({ client });
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  scope = { merchantId: 'm-a' };
  await client.executeMultiple(`DELETE FROM ${TABLE_NAME}; DELETE FROM sqlite_sequence;`);
});

const allRows = async (): Promise<
  Array<{ merchantId: string | null; name: string; deletedAt: number | null }>
> => {
  const { rows } = await client.execute(
    `SELECT merchant_id AS merchantId, name, deleted_at AS deletedAt FROM ${TABLE_NAME} ORDER BY id`,
  );

  return rows.map((row) => {
    return {
      merchantId: row.merchantId === null ? null : String(row.merchantId),
      name: String(row.name),
      deletedAt: row.deletedAt === null ? null : Number(row.deletedAt),
    };
  });
};

const rows = async () => {
  const all = await allRows();

  return all.map(({ merchantId, name }) => {
    return { merchantId, name };
  });
};

const names = async () => {
  const all = await allRows();

  return all.map((row) => {
    return row.name;
  });
};

/** Rows written straight to the table, no scope involved: the setup of a test. */
const insert = async (
  values: Array<{ merchantId: TNullable<string>; name: string; deleted?: boolean }>,
): Promise<void> => {
  for (const value of values) {
    await client.execute({
      sql: `INSERT INTO ${TABLE_NAME} (merchant_id, name, deleted_at) VALUES (?, ?, ?)`,
      args: [value.merchantId ?? null, value.name, value.deleted ? Date.now() : null],
    });
  }
};

/** id 1/2: m-a (active, soft-deleted). id 3/4: m-b (active, soft-deleted). */
const seedTwoMerchants = () => {
  return insert([
    { merchantId: 'm-a', name: 'a-active' },
    { merchantId: 'm-a', name: 'a-deleted', deleted: true },
    { merchantId: 'm-b', name: 'b-active' },
    { merchantId: 'm-b', name: 'b-deleted', deleted: true },
  ]);
};

const refusal = async (task: Promise<unknown>) => {
  try {
    await task;
  } catch (error) {
    if (ApplicationError.isApplicationError(error)) {
      return error;
    }

    throw error;
  }

  throw new Error('expected the write to be refused');
};

/** The error a call raised, whatever its type, or `undefined` when it went through. */
const failure = async (task: () => Promise<unknown>): Promise<unknown> => {
  try {
    await task();
  } catch (error) {
    return error;
  }

  return undefined;
};

describe('access.resolve on SQLite - read verbs are scoped', () => {
  beforeEach(async () => {
    await seedTwoMerchants();
  });

  test('find hides every other merchant', async () => {
    const found = await buildSoft(SoftItem).find({ filter: { order: ['id asc'] } });

    expect(
      found.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active']);
  });

  test('findOne, findById and count scope the same way', async () => {
    const repository = buildSoft(SoftItem);

    const one = await repository.findOne({ filter: {} });
    const foreign = await repository.findById({ id: 3 });
    const own = await repository.findById({ id: 1 });
    const { count } = await repository.count({ where: {} });

    expect(one?.name).toBe('a-active');
    expect(foreign).toBeNull();
    expect(own?.name).toBe('a-active');
    expect(count).toBe(1);
  });

  test('shouldSkipDefaultFilter removes the soft-delete filter but not the merchant scope', async () => {
    const found = await buildSoft(SoftItem).find({
      filter: { order: ['id asc'] },
      options: { shouldSkipDefaultFilter: true },
    });

    expect(
      found.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'a-deleted']);
  });

  test('UNRESTRICTED reads every row', async () => {
    scope = ScopeFilters.UNRESTRICTED;

    const found = await build(RejectItem).find({ filter: { order: ['id asc'] } });

    expect(found).toHaveLength(4);
  });

  test('an in list, an or with null and an and-combination narrow the read', async () => {
    await insert([{ merchantId: null, name: 'shared' }]);
    const repository = build(RejectItem);

    scope = { merchantId: { in: ['m-a', 'm-b'] } };
    const listed = await repository.find({ filter: { order: ['id asc'] } });

    scope = { or: [{ merchantId: 'm-a' }, { merchantId: null }] };
    const shared = await repository.find({ filter: { order: ['id asc'] } });

    scope = { and: [{ merchantId: 'm-a' }, { name: 'a-active' }] };
    const narrowed = await repository.find({ filter: {} });

    expect(listed).toHaveLength(4);
    expect(
      shared.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'a-deleted', 'shared']);
    expect(
      narrowed.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active']);
  });
});

describe('access.resolve on SQLite - write verbs are scoped', () => {
  beforeEach(async () => {
    await seedTwoMerchants();
  });

  test("updateBy only touches the current merchant's rows", async () => {
    await buildSoft(SoftItem).updateBy({
      data: { name: 'renamed' },
      where: {},
      options: { force: true, shouldReturn: false },
    });

    const result = await names();
    expect(result).toEqual(['renamed', 'a-deleted', 'b-active', 'b-deleted']);
  });

  test("a soft deleteBy only soft-deletes the current merchant's active row", async () => {
    await buildSoft(SoftItem).deleteBy({
      where: {},
      options: { force: true, shouldReturn: false },
    });

    const result = await allRows();
    expect(
      result.map((row) => {
        return row.deletedAt !== null;
      }),
    ).toEqual([true, true, false, true]);
  });

  test("updateById and deleteById on another merchant's id are scoped no-ops", async () => {
    const repository = buildSoft(SoftItem);

    const updated = await repository.updateById({ id: 3, data: { name: 'hacked' } });
    const deleted = await repository.deleteById({ id: 3 });

    expect(updated.count).toBe(0);
    expect(deleted.count).toBe(0);
    const result = await allRows();
    expect(result[2]).toEqual({ merchantId: 'm-b', name: 'b-active', deletedAt: null });
  });

  test('restoreById restores my own row and denies another merchant row', async () => {
    const repository = buildSoft(SoftItem);

    const own = await repository.restoreById({ id: 2 });
    const foreign = await repository.restoreById({ id: 4 });

    expect(own.count).toBe(1);
    expect(foreign.count).toBe(0);
    const result = await allRows();
    expect(
      result.map((row) => {
        return row.deletedAt !== null;
      }),
    ).toEqual([false, false, false, true]);
  });

  test('restoreBy only reaches the current merchant', async () => {
    await buildSoft(SoftItem).restoreBy({
      where: {},
      options: { force: true, shouldReturn: false },
    });

    const result = await allRows();
    expect(
      result.map((row) => {
        return row.deletedAt !== null;
      }),
    ).toEqual([false, false, false, true]);
  });

  test('a hard deleteBy only reaches my rows', async () => {
    const result = await build(RejectItem).deleteBy({
      where: {},
      options: { force: true },
    });

    expect(result.count).toBe(2);
    const left = await names();
    expect(left).toEqual(['b-active', 'b-deleted']);
  });
});

describe("access.resolve on SQLite - onMissing: 'deny' (the default)", () => {
  beforeEach(async () => {
    await seedTwoMerchants();
  });

  test('find and count match nothing when the scope cannot be resolved', async () => {
    scope = null;
    const repository = build(RejectItem);

    const found = await repository.find({ filter: {} });
    const { count } = await repository.count({ where: {} });

    expect(found).toEqual([]);
    expect(count).toBe(0);
  });

  test('restoreById is refused when the scope cannot be resolved', async () => {
    scope = null;

    const error = await refusal(buildSoft(SoftItem).restoreById({ id: 2 }));

    expect(error.statusCode).toBe(403);
    const rowsAfter = await allRows();
    expect(rowsAfter[1].deletedAt).not.toBeNull();
  });

  test('a create is refused with the missing-scope message and nothing is written', async () => {
    scope = undefined;

    const error = await refusal(
      build(RejectItem).create({ data: { merchantId: 'm-a', name: 'one' } }),
    );

    expect(error.message).toContain('no scope could be resolved');
    const untouched = await names();
    expect(untouched).toHaveLength(4);
  });

  test('an update under an unresolved scope is refused', async () => {
    scope = undefined;

    const error = await refusal(build(RejectItem).updateById({ id: 1, data: { name: 'changed' } }));

    expect(error.normalized.code).toBe(RepositoryErrorCodes.SCOPE_WRITE_DENIED);
    const untouched = await names();
    expect(untouched[0]).toBe('a-active');
  });
});

describe("access.resolve on SQLite - onMissing: 'allow' applies no scope", () => {
  beforeEach(async () => {
    await seedTwoMerchants();
  });

  test('every merchant is visible while the scope is unresolved', async () => {
    scope = null;

    const found = await build(AllowItem).find({ filter: { order: ['id asc'] } });

    expect(found).toHaveLength(4);
  });

  test('the same model scopes normally once the resolver returns a value', async () => {
    scope = { merchantId: 'm-a' };

    const found = await build(AllowItem).find({ filter: { order: ['id asc'] } });

    expect(
      found.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'a-deleted']);
  });
});

describe('access.resolve on SQLite - a throwing resolver propagates', () => {
  class ResolutionError extends Error {}

  test("find rejects with the resolver's own error instead of silently un-scoping", async () => {
    scope = undefined;

    const throwing = () => {
      throw new ResolutionError('scope resolution blew up');
    };

    @model({
      name: `${TABLE_NAME}_ThrowingItem`,
      type: 'entity',
      settings: { access: { resolve: throwing } },
    })
    class ThrowingItem extends BaseSqliteEntity<typeof itemsTable> {
      static override schema = itemsTable;
    }

    const caught = await failure(() => {
      return build(ThrowingItem).find({ filter: {} });
    });

    expect(caught).toBeInstanceOf(ResolutionError);
  });
});

describe('access.resolve on SQLite - the write guard, reject mode', () => {
  test('a row inside the scope is written', async () => {
    await build(RejectItem).create({ data: { merchantId: 'm-a', name: 'one' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'one' }]);
  });

  test('a row outside the scope is refused with 403, the code, the model and the column - and no value', async () => {
    const error = await refusal(
      build(RejectItem).create({ data: { merchantId: 'm-secret-other', name: 'one' } }),
    );

    expect(error.statusCode).toBe(403);
    expect(error.message).toContain(TABLE_NAME);
    expect(error.message).toContain('merchantId');
    expect(error.message).not.toContain('m-secret-other');
    expect(error.normalized.code).toBe(RepositoryErrorCodes.SCOPE_WRITE_DENIED);
    const result = await rows();
    expect(result).toEqual([]);
  });

  test('a row without the scope column is refused', async () => {
    const error = await refusal(build(RejectItem).create({ data: { name: 'one' } }));

    expect(error.message).toContain('the scope column is missing');
  });

  test('createAll: one bad row refuses the whole batch and nothing is written', async () => {
    await refusal(
      build(RejectItem).createAll({
        data: [
          { merchantId: 'm-a', name: 'ok-1' },
          { merchantId: 'm-b', name: 'bad' },
          { merchantId: 'm-a', name: 'ok-2' },
        ],
      }),
    );

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('an update payload that moves a row to another scope, or to null, is refused and the row stays', async () => {
    const repository = build(RejectItem);
    const created = await repository.create({ data: { merchantId: 'm-a', name: 'one' } });

    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: 'm-b' } }));
    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: null } }));
    await repository.updateById({ id: created.data.id, data: { name: 'renamed' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'renamed' }]);
  });

  test('UNRESTRICTED passes a cross-scope write', async () => {
    scope = ScopeFilters.UNRESTRICTED;

    await build(RejectItem).create({ data: { merchantId: 'm-other', name: 'explicit' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-other', name: 'explicit' }]);
  });

  test('every write entry point passes through the guard', async () => {
    const repository = build(RejectItem);

    await refusal(repository.create({ data: { merchantId: 'm-b', name: 'x' } }));
    await refusal(repository.createAll({ data: [{ merchantId: 'm-b', name: 'x' }] }));
    const mine = await repository.create({ data: { merchantId: 'm-a', name: 'mine' } });
    await refusal(repository.updateById({ id: mine.data.id, data: { merchantId: 'm-b' } }));
    await refusal(repository.updateBy({ where: { name: 'mine' }, data: { merchantId: 'm-b' } }));
    await refusal(repository.updateBy({ where: { name: 'mine' }, data: { merchantId: 'm-b' } }));

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'mine' }]);
  });

  test('soft delete and restore go through the guarded update', async () => {
    const soft = buildSoft(SoftItem);
    const created = await soft.create({ data: { merchantId: 'm-a', name: 'soft' } });

    await soft.deleteById({ id: created.data.id });
    const afterDelete = await allRows();
    await soft.restoreById({ id: created.data.id });
    const afterRestore = await allRows();

    expect(
      afterDelete.map((row) => {
        return row.deletedAt !== null;
      }),
    ).toEqual([true]);
    expect(
      afterRestore.map((row) => {
        return row.deletedAt;
      }),
    ).toEqual([null]);
  });
});

describe('access.resolve on SQLite - write.mode assign', () => {
  test('fills an absent scope column from an equality scope', async () => {
    await build(AssignItem).create({ data: { name: 'one' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'one' }]);
  });

  test('still refuses a value that is present and disagrees', async () => {
    await refusal(build(AssignItem).create({ data: { merchantId: 'm-b', name: 'bad' } }));

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('cannot assign from an in list, so an absent column is refused', async () => {
    scope = { merchantId: { in: ['m-a', 'm-b'] } };

    await refusal(build(AssignItem).create({ data: { name: 'one' } }));

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('createAll stamps every row that lacks the column', async () => {
    await build(AssignItem).createAll({
      data: [{ name: 'one' }, { merchantId: 'm-a', name: 'two' }],
    });

    const result = await rows();
    expect(result).toEqual([
      { merchantId: 'm-a', name: 'one' },
      { merchantId: 'm-a', name: 'two' },
    ]);
  });

  test('UNRESTRICTED stamps nothing', async () => {
    scope = ScopeFilters.UNRESTRICTED;

    await build(AssignItem).create({ data: { name: 'absent' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: null, name: 'absent' }]);
  });
});

describe('access.resolve on SQLite - write.sharedRows', () => {
  const sharedScope = { or: [{ merchantId: { in: ['m-a'] } }, { merchantId: null }] };

  test('null is refused by default and allowed with sharedRows; another merchant stays refused', async () => {
    await refusal(build(RejectItem).create({ data: { merchantId: null, name: 'shared' } }));
    await build(SharedItem).create({ data: { merchantId: null, name: 'shared' } });
    await refusal(build(SharedItem).create({ data: { merchantId: 'm-b', name: 'bad' } }));
    await build(SharedItem).create({ data: { name: 'no-owner' } });

    const result = await rows();
    expect(result).toEqual([
      { merchantId: null, name: 'shared' },
      { merchantId: null, name: 'no-owner' },
    ]);
  });

  test('an or of the ids and null: the null branch is a read permission, not a write one', async () => {
    scope = sharedScope;

    await refusal(build(RejectItem).create({ data: { merchantId: null, name: 'shared' } }));
    await refusal(build(RejectItem).create({ data: { name: 'no-owner' } }));
    await build(RejectItem).create({ data: { merchantId: 'm-a', name: 'mine' } });
    await refusal(build(RejectItem).create({ data: { merchantId: 'm-c', name: 'outside' } }));

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'mine' }]);
  });

  describe('a shared row cannot be changed or deleted without sharedRows', () => {
    /** Three rows written without a scope: mine (m-a), shared (null) and theirs (m-b). */
    beforeEach(async () => {
      await insert([
        { merchantId: 'm-a', name: 'mine' },
        { merchantId: null, name: 'shared' },
        { merchantId: 'm-b', name: 'theirs' },
      ]);
      scope = sharedScope;
    });

    test('reads still return my rows and the shared rows, never the other merchant', async () => {
      const found = await build(RejectItem).find({ filter: {} });

      expect(
        found
          .map((row) => {
            return row.name;
          })
          .sort(),
      ).toEqual(['mine', 'shared']);
    });

    test('updateById and deleteById change my row and leave the shared one (count 0)', async () => {
      const repository = build(RejectItem);

      const mineUpdate = await repository.updateById({ id: 1, data: { name: 'mine-2' } });
      const sharedUpdate = await repository.updateById({ id: 2, data: { name: 'shared-2' } });
      const sharedDelete = await repository.deleteById({ id: 2 });
      const theirsDelete = await repository.deleteById({ id: 3 });

      expect(mineUpdate.count).toBe(1);
      expect(sharedUpdate.count).toBe(0);
      expect(sharedDelete.count).toBe(0);
      expect(theirsDelete.count).toBe(0);
      const result = await names();
      expect(result).toEqual(['mine-2', 'shared', 'theirs']);
    });

    test('updateBy and deleteBy touch only my rows', async () => {
      const repository = build(RejectItem);

      await repository.updateBy({ where: {}, data: { name: 'all' }, options: { force: true } });
      const afterUpdate = await names();
      const deleted = await repository.deleteBy({ where: {}, options: { force: true } });

      expect(afterUpdate).toEqual(['all', 'shared', 'theirs']);
      expect(deleted.count).toBe(1);
      const result = await names();
      expect(result).toEqual(['shared', 'theirs']);
    });

    test('soft delete and restore reach my row only, not a shared one', async () => {
      const repository = buildSoft(SoftItem);

      const shared = await repository.deleteById({ id: 2 });
      const mine = await repository.deleteById({ id: 1 });
      const restored = await repository.restoreById({ id: 1 });

      expect(shared.count).toBe(0);
      expect(mine.count).toBe(1);
      expect(restored.count).toBe(1);
    });

    test('with sharedRows true the shared row can be changed, deleted and soft deleted; the other merchant row cannot', async () => {
      const repository = build(SharedItem);

      const changed = await repository.updateById({ id: 2, data: { name: 'shared-2' } });
      const theirs = await repository.updateById({ id: 3, data: { name: 'theirs-2' } });
      const deleted = await repository.deleteById({ id: 2 });

      expect(changed.count).toBe(1);
      expect(theirs.count).toBe(0);
      expect(deleted.count).toBe(1);
      const result = await names();
      expect(result).toEqual(['mine', 'theirs']);

      await insert([{ merchantId: null, name: 'shared-soft' }]);
      const soft = buildSoft(SoftSharedItem);
      const softDeleted = await soft.deleteById({ id: 4 });
      const softRestored = await soft.restoreById({ id: 4 });

      expect(softDeleted.count).toBe(1);
      expect(softRestored.count).toBe(1);
    });

    test('a scope the guard cannot read refuses a delete instead of leaving shared rows reachable', async () => {
      scope = { or: [{ merchantId: 'm-a' }, { name: 'shared' }] };

      const error = await refusal(build(RejectItem).deleteById({ id: 2 }));

      expect(error.message).toMatch(/cannot be verified/);
      const result = await names();
      expect(result).toEqual(['mine', 'shared', 'theirs']);
    });
  });
});

describe('access.resolve on SQLite - a scope that cannot be verified', () => {
  test.each([
    [
      'an or over different columns',
      { or: [{ merchantId: 'm-a' }, { name: 'one' }] },
      /different columns/,
    ],
    ['a range', { merchantId: { gt: 'm' } }, /operator 'gt'/],
    ['two operators', { merchantId: { eq: 'm-a', neq: 'm-b' } }, /2 operators/],
  ])(
    '%s refuses the write with its own message, never a skip',
    async (_label, resolved, pattern) => {
      scope = resolved;

      const error = await refusal(
        build(RejectItem).create({ data: { merchantId: 'm-a', name: 'one' } }),
      );

      expect(error.message).toMatch(/cannot be verified/);
      expect(error.message).toMatch(pattern);
      const result = await rows();
      expect(result).toEqual([]);
    },
  );
});

describe('access.resolve on SQLite - declared columns', () => {
  test('a scope that constrains an undeclared column is refused as unverifiable', async () => {
    scope = { and: [{ merchantId: 'm-a' }, { name: 'one' }] };

    const error = await refusal(
      build(DeclaredItem).create({ data: { merchantId: 'm-a', name: 'one' } }),
    );

    expect(error.message).toContain("column 'name'");
  });

  test('a scope over the declared column passes', async () => {
    await build(DeclaredItem).create({ data: { merchantId: 'm-a', name: 'one' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'one' }]);
  });
});

describe('access.resolve on SQLite - operators the guard reads as an equality', () => {
  test('an eq operator, an array and an and-combination allow only their values', async () => {
    scope = { and: [{ merchantId: { eq: 'm-a' } }, { merchantId: ['m-a', 'm-b'] }] };

    await build(RejectItem).create({ data: { merchantId: 'm-a', name: 'ok' } });
    await refusal(build(RejectItem).create({ data: { merchantId: 'm-b', name: 'bad' } }));

    const result = await names();
    expect(result).toEqual(['ok']);
  });

  test('an in and an inq list allow each of their values and refuse others', async () => {
    for (const listed of [{ in: ['m-a', 'm-b'] }, { inq: ['m-a', 'm-b'] }]) {
      scope = { merchantId: listed };
      await build(RejectItem).createAll({
        data: [
          { merchantId: 'm-a', name: 'a' },
          { merchantId: 'm-b', name: 'b' },
        ],
      });
      await refusal(build(RejectItem).create({ data: { merchantId: 'm-c', name: 'c' } }));
    }

    const result = await names();
    expect(result).toEqual(['a', 'b', 'a', 'b']);
  });

  test('createAll with every row inside the scope writes them all', async () => {
    await build(RejectItem).createAll({
      data: [
        { merchantId: 'm-a', name: 'ok-1' },
        { merchantId: 'm-a', name: 'ok-2' },
      ],
    });

    const result = await names();
    expect(result).toEqual(['ok-1', 'ok-2']);
  });
});

describe('access.resolve on SQLite - a scope that cannot be verified, more shapes', () => {
  test.each([
    [
      'an or with a range',
      { or: [{ merchantId: 'm-a' }, { merchantId: { gt: 'm' } }] },
      /operator 'gt'/,
    ],
    [
      'an or branch with two conditions',
      { or: [{ merchantId: 'm-a', name: 'one' }] },
      /several conditions/,
    ],
    ['a path deeper than one member', { 'meta.merchant.id': 'm-a' }, /depth 1/],
    ['the same, in bracket spelling', { 'meta[merchant][id]': 'm-a' }, /depth 1/],
    ['a numeric part', { 'meta[0]': 'm-a' }, /plain member/],
    ['a member that reaches the prototype', { 'meta.__proto__': 'm-a' }, /plain member/],
  ])(
    '%s refuses the write with its own message, never a skip',
    async (_label, resolved, pattern) => {
      scope = resolved;

      const error = await refusal(
        build(RejectItem).create({ data: { merchantId: 'm-a', name: 'one' } }),
      );

      expect(error.message).toMatch(/cannot be verified/);
      expect(error.message).toMatch(pattern);
      const result = await rows();
      expect(result).toEqual([]);
    },
  );
});

describe('access.resolve on SQLite - UNRESTRICTED and an unresolved scope on a write', () => {
  test('UNRESTRICTED stamps nothing on createAll, whatever the row carries', async () => {
    scope = ScopeFilters.UNRESTRICTED;

    await build(AssignItem).createAll({
      data: [
        { merchantId: 'm-other', name: 'explicit' },
        { merchantId: null, name: 'shared' },
        { name: 'absent' },
      ],
    });

    const result = await rows();
    expect(result).toEqual([
      { merchantId: 'm-other', name: 'explicit' },
      { merchantId: null, name: 'shared' },
      { merchantId: null, name: 'absent' },
    ]);
  });

  test('UNRESTRICTED lets an update move a row to another scope', async () => {
    const repository = build(RejectItem);
    const created = await repository.create({ data: { merchantId: 'm-a', name: 'one' } });
    scope = ScopeFilters.UNRESTRICTED;

    await repository.updateById({ id: created.data.id, data: { merchantId: 'm-b' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-b', name: 'one' }]);
  });

  test('updateBy and updateBy with a payload inside the scope touch only the scoped rows', async () => {
    await seedTwoMerchants();
    const repository = build(RejectItem);

    await repository.updateBy({ where: {}, data: { name: 'renamed' }, options: { force: true } });
    await repository.updateBy({
      where: {},
      data: { name: 'renamed-by' },
      options: { force: true },
    });

    const result = await names();
    expect(result).toEqual(['renamed-by', 'renamed-by', 'b-active', 'b-deleted']);
  });

  test('deleteBy only reaches rows inside the scope', async () => {
    await seedTwoMerchants();
    const repository = build(RejectItem);

    const foreign = await repository.deleteBy({ where: { name: 'b-active' } });
    const own = await repository.deleteBy({ where: {}, options: { force: true } });

    expect(foreign.count).toBe(0);
    expect(own.count).toBe(2);
    const result = await names();
    expect(result).toEqual(['b-active', 'b-deleted']);
  });
});

describe('access.resolve on SQLite - a shared-rows scope: an or of the ids and null', () => {
  const sharedScope = (ids: string[]) => {
    return {
      or: [{ merchantId: { in: ids } }, { merchantId: null }],
    };
  };

  test.each([
    ['RejectItem', RejectItem],
    ['SharedItem', SharedItem],
  ])(
    '%s: an id in the list is accepted and an id outside the list is refused',
    async (_name, entity) => {
      scope = sharedScope(['m-a', 'm-b']);
      const repository = build(entity);

      await repository.create({ data: { merchantId: 'm-a', name: 'in-list' } });
      await repository.create({ data: { merchantId: 'm-b', name: 'also-in-list' } });
      await refusal(repository.create({ data: { merchantId: 'm-c', name: 'outside' } }));

      const result = await names();
      expect(result).toEqual(['in-list', 'also-in-list']);
    },
  );

  test('createAll with a null row and no sharedRows writes nothing', async () => {
    scope = sharedScope(['m-a']);

    await refusal(
      build(RejectItem).createAll({
        data: [
          { merchantId: 'm-a', name: 'ok' },
          { merchantId: null, name: 'shared' },
        ],
      }),
    );

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('an update may move a row to another listed id; to null only with sharedRows; never outside the list', async () => {
    scope = sharedScope(['m-a', 'm-b']);
    const repository = build(RejectItem);
    const created = await repository.create({ data: { merchantId: 'm-a', name: 'one' } });

    await repository.updateById({ id: created.data.id, data: { merchantId: 'm-b' } });
    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: null } }));
    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: 'm-c' } }));
    const kept = await rows();
    expect(
      kept.map((row) => {
        return row.merchantId;
      }),
    ).toEqual(['m-b']);

    await build(SharedItem).updateById({ id: created.data.id, data: { merchantId: null } });
    const moved = await rows();
    expect(
      moved.map((row) => {
        return row.merchantId;
      }),
    ).toEqual([null]);
  });

  test('UNRESTRICTED still bypasses it', async () => {
    scope = ScopeFilters.UNRESTRICTED;

    await build(RejectItem).create({ data: { merchantId: null, name: 'shared' } });

    const result = await rows();
    expect(result).toEqual([{ merchantId: null, name: 'shared' }]);
  });

  test('sharedRows also grants null when the scope has no null branch', async () => {
    await refusal(build(RejectItem).create({ data: { merchantId: null, name: 'shared' } }));
    await build(SharedItem).create({ data: { merchantId: null, name: 'shared' } });

    const result = await names();
    expect(result).toEqual(['shared']);
  });
});

describe('access.resolve on SQLite - an empty list scope', () => {
  test('refuses every create, including null and an absent column', async () => {
    scope = { merchantId: { in: [] } };
    const repository = build(RejectItem);

    await refusal(repository.create({ data: { merchantId: 'm-a', name: 'a' } }));
    await refusal(repository.create({ data: { merchantId: null, name: 'null' } }));
    await refusal(repository.create({ data: { name: 'absent' } }));
    await refusal(repository.createAll({ data: [{ merchantId: 'm-a', name: 'a' }] }));

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('refuses every update that names the column, whatever the value', async () => {
    const repository = build(RejectItem);
    const created = await repository.create({ data: { merchantId: 'm-a', name: 'one' } });
    scope = { merchantId: { in: [] } };

    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: 'm-a' } }));
    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: 'm-b' } }));
    await refusal(repository.updateById({ id: created.data.id, data: { merchantId: null } }));

    const result = await rows();
    expect(result).toEqual([{ merchantId: 'm-a', name: 'one' }]);
  });

  test('an inq with no values behaves the same', async () => {
    scope = { merchantId: { inq: [] } };

    await refusal(build(RejectItem).create({ data: { merchantId: 'm-a', name: 'a' } }));

    const result = await rows();
    expect(result).toEqual([]);
  });

  test('an empty list inside an or-null scope accepts only through sharedRows', async () => {
    scope = { or: [{ merchantId: { in: [] } }, { merchantId: null }] };

    await refusal(build(RejectItem).create({ data: { merchantId: 'm-a', name: 'a' } }));
    await refusal(build(RejectItem).create({ data: { merchantId: null, name: 'shared' } }));
    await build(SharedItem).create({ data: { merchantId: null, name: 'shared' } });
    await refusal(build(SharedItem).create({ data: { merchantId: 'm-a', name: 'a' } }));

    const result = await names();
    expect(result).toEqual(['shared']);
  });
});

describe('access.resolve on SQLite - a shared row, more write paths', () => {
  const sharedScope = { or: [{ merchantId: { in: ['m-a'] } }, { merchantId: null }] };

  /** Three rows written without a scope: mine (m-a), shared (null) and theirs (m-b). */
  beforeEach(async () => {
    await insert([
      { merchantId: 'm-a', name: 'mine' },
      { merchantId: null, name: 'shared' },
      { merchantId: 'm-b', name: 'theirs' },
    ]);
    scope = sharedScope;
  });

  test('updateBy and deleteBy touch only my rows', async () => {
    const repository = build(RejectItem);

    await repository.updateBy({ where: {}, data: { name: 'by' }, options: { force: true } });
    const afterUpdate = await names();
    const deleted = await repository.deleteBy({ where: {}, options: { force: true } });
    const again = await repository.deleteBy({ where: {}, options: { force: true } });

    expect(afterUpdate).toEqual(['by', 'shared', 'theirs']);
    expect(deleted.count).toBe(1);
    expect(again.count).toBe(0);
    const result = await names();
    expect(result).toEqual(['shared', 'theirs']);
  });

  test('a name filter cannot reach a shared row either', async () => {
    const result = await build(RejectItem).updateBy({
      where: { name: 'shared' },
      data: { name: 'x' },
    });

    expect(result.count).toBe(0);
    const untouched = await names();
    expect(untouched).toEqual(['mine', 'shared', 'theirs']);
  });

  test('UNRESTRICTED still reaches every row', async () => {
    const repository = build(RejectItem);
    scope = ScopeFilters.UNRESTRICTED;

    const updated = await repository.updateById({ id: 2, data: { name: 'a' } });
    const deleted = await repository.deleteById({ id: 3 });

    expect(updated.count).toBe(1);
    expect(deleted.count).toBe(1);
  });

  test('a scope that only allows null matches no row for a write', async () => {
    scope = { merchantId: null };
    const repository = build(RejectItem);

    const updated = await repository.updateById({ id: 2, data: { name: 'a' } });
    const deleted = await repository.deleteById({ id: 2 });

    expect(updated.count).toBe(0);
    expect(deleted.count).toBe(0);
    const untouched = await names();
    expect(untouched).toEqual(['mine', 'shared', 'theirs']);
  });

  test('a null inside a list is dropped for a write and the other values stay', async () => {
    scope = { merchantId: { inq: ['m-a', null] } };
    const repository = build(RejectItem);

    const shared = await repository.updateById({ id: 2, data: { name: 'a' } });
    const mine = await repository.updateById({ id: 1, data: { name: 'b' } });

    expect(shared.count).toBe(0);
    expect(mine.count).toBe(1);
  });

  test('a shared row soft deleted under UNRESTRICTED is restored only with sharedRows', async () => {
    const repository = buildSoft(SoftItem);
    scope = ScopeFilters.UNRESTRICTED;
    await repository.deleteById({ id: 2 });
    scope = sharedScope;

    const refused = await repository.restoreById({ id: 2 });
    const granted = await buildSoft(SoftSharedItem).restoreById({ id: 2 });

    expect(refused.count).toBe(0);
    expect(granted.count).toBe(1);
  });
});

describe('access.resolve on SQLite - where it differs from Postgres', () => {
  beforeEach(async () => {
    await seedTwoMerchants();
  });

  test('a scope that uses regexp is refused as NotSupported, not answered by an approximate query', async () => {
    scope = { merchantId: { regexp: '^m-a' } };

    const caught = await failure(() => {
      return build(RejectItem).find({ filter: {} });
    });

    expect(errorCode(caught)).toBe(NOT_SUPPORTED_CODE);
  });

  test('a scope that uses contains is refused as NotSupported', async () => {
    scope = { tags: { contains: ['x'] } };

    const caught = await failure(() => {
      return build(RejectItem).find({ filter: {} });
    });

    expect(errorCode(caught)).toBe(NOT_SUPPORTED_CODE);
  });

  test.each([
    ['regexp', { merchantId: { regexp: '^m-a' } }],
    ['contains', { tags: { contains: ['x'] } }],
  ])(
    'a write under a %s scope is refused by the guard, before any SQL, and writes nothing',
    async (operator, resolved) => {
      scope = resolved;

      const error = await refusal(
        build(RejectItem).create({ data: { merchantId: 'm-a', name: 'new' } }),
      );

      expect(error.message).toContain(`the operator '${operator}' cannot be checked on a write`);
      const untouched = await names();
      expect(untouched).toHaveLength(4);
    },
  );
});
