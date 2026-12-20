import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import type { TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { datasource, model, ScopeFilters, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories.ts';

/**
 * `ScopeFilters.UNRESTRICTED` is the third `resolve()` state, proven here against a real engine:
 * it applies NO scope for the one call that returned it, `undefined` still denies (the safety
 * property the whole feature exists to protect), and the choice is re-evaluated per call, never
 * cached across requests. `pglite-scope-filter.test.ts` already covers the `where`/deny/allow
 * two-state behavior this file does not repeat.
 */
const TABLE_NAME = 'scope_filter_unrestricted_e2e';

const CONTROL_TABLE_NAME = 'scope_filter_unrestricted_control';

const scopeTable = pgTable(TABLE_NAME, {
  id: serial('id').primaryKey(),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
  deletedAt: timestamp('deleted_at'),
});

/** No `settings.access` at all - the control proving `ScopeFilters.UNRESTRICTED` left this path untouched. */
const controlTable = pgTable(CONTROL_TABLE_NAME, {
  id: serial('id').primaryKey(),
  tenant: text('tenant').notNull(),
  name: text('name').notNull(),
});

type TTenantState = TNullable<string> | typeof ScopeFilters.UNRESTRICTED;

let currentTenant: TTenantState = 'tenant-a';

@model({
  name: TABLE_NAME,
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        if (currentTenant === ScopeFilters.UNRESTRICTED) {
          return ScopeFilters.UNRESTRICTED;
        }

        return currentTenant == null ? currentTenant : { tenant: currentTenant };
      },
    },
    query: { filter: { where: { deletedAt: null } } },
  },
})
class UnrestrictedScopedEntity extends BasePostgresEntity<typeof scopeTable> {
  static override schema = scopeTable;
}

@model({ name: CONTROL_TABLE_NAME, type: 'entity' })
class NoScopeFilterEntity extends BasePostgresEntity<typeof controlTable> {
  static override schema = controlTable;
}

@datasource({ driver: PGliteDriver })
class UnrestrictedScopeDataSource extends BasePostgresDataSource<
  {},
  TAnyDataSourceSchema,
  {},
  PGlite
> {
  constructor(opts: { client: PGlite }) {
    super({
      name: UnrestrictedScopeDataSource.name,
      config: {},
      schema: { [TABLE_NAME]: scopeTable, [CONTROL_TABLE_NAME]: controlTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }

  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

let client: PGlite;

let dataSource: UnrestrictedScopeDataSource;

let repository: PGliteSoftDeletableRepository<typeof scopeTable>;

let controlRepository: PGliteDefaultRepository<typeof controlTable>;

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;

  await client.exec(`
    CREATE TABLE ${TABLE_NAME} (
      id serial primary key,
      tenant text not null,
      name text not null,
      deleted_at timestamp
    );
    CREATE TABLE ${CONTROL_TABLE_NAME} (
      id serial primary key,
      tenant text not null,
      name text not null
    );
  `);

  dataSource = new UnrestrictedScopeDataSource({ client });

  repository = new PGliteSoftDeletableRepository<typeof scopeTable>(dataSource, {
    entityClass: UnrestrictedScopedEntity,
  });

  controlRepository = new PGliteDefaultRepository<typeof controlTable>(dataSource, {
    entityClass: NoScopeFilterEntity,
  });
});

afterAll(async () => {
  await dataSource.endDriver();
});

const rawRow = async (
  id: number,
): Promise<{ name: string; deletedAt: Date | null } | undefined> => {
  // Aliased to camelCase in the query itself - the boundary mapping, not a snake_case TS field.
  const { rows } = await client.query<{ name: string; deletedAt: Date | null }>(
    `SELECT name, deleted_at AS "deletedAt" FROM ${TABLE_NAME} WHERE id = $1`,
    [id],
  );

  return rows[0];
};

/** id=1/2 belong to tenant-a (one active, one soft-deleted); id=3/4 the same shape for tenant-b. */
const seed = async (): Promise<void> => {
  await client.exec(`TRUNCATE TABLE ${TABLE_NAME} RESTART IDENTITY;`);
  await client.exec(`
    INSERT INTO ${TABLE_NAME} (tenant, name, deleted_at) VALUES
      ('tenant-a', 'a-active', NULL),
      ('tenant-a', 'a-deleted', now()),
      ('tenant-b', 'b-active', NULL),
      ('tenant-b', 'b-deleted', now());
  `);

  await client.exec(`TRUNCATE TABLE ${CONTROL_TABLE_NAME} RESTART IDENTITY;`);
  await client.exec(`
    INSERT INTO ${CONTROL_TABLE_NAME} (tenant, name) VALUES
      ('tenant-a', 'control-a'),
      ('tenant-b', 'control-b');
  `);
};

beforeEach(async () => {
  currentTenant = 'tenant-a';
  await seed();
});

describe('scopeFilter - UNRESTRICTED applies no scope for this call', () => {
  test('find sees every tenant (defaultFilter still excludes soft-deleted rows, unrelated to scope)', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    const rows = await repository.find({ filter: { order: ['id asc'] } });
    expect(
      rows.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'b-active']);
  });

  test('findById reaches a row belonging to a tenant other than the caller', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    const crossTenant = await repository.findById({ id: 3 });
    expect(crossTenant?.name).toBe('b-active');
  });

  test('count counts every tenant', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    const { count } = await repository.count({ where: {} });
    expect(count).toBe(2);
  });

  test('updateBy reaches every tenant', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    await repository.updateBy({
      data: { name: 'updated-everywhere' },
      where: {},
      options: { force: true, shouldReturn: false },
    });

    const row1 = await rawRow(1);
    const row3 = await rawRow(3);
    expect(row1?.name).toBe('updated-everywhere');
    expect(row3?.name).toBe('updated-everywhere');
  });

  test('deleteBy (soft) reaches every tenant', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    await repository.deleteBy({ where: {}, options: { force: true, shouldReturn: false } });

    const row1 = await rawRow(1);
    const row3 = await rawRow(3);
    expect(row1?.deletedAt).not.toBeNull();
    expect(row3?.deletedAt).not.toBeNull();
  });

  test('restoreById reaches a row belonging to another tenant', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    const result = await repository.restoreById({ id: 4 });

    expect(result.count).toBe(1);
    const row4 = await rawRow(4);
    expect(row4?.deletedAt).toBeNull();
  });

  test('restoreBy reaches every tenant', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;

    // A non-empty `where` (`id > 0`, i.e. every row) - `restoreBy` skips `defaultFilter`, and an
    // UNRESTRICTED scope contributes nothing either, so a literal `where: {}` here would hit the
    // repository's unrelated "empty where needs `force`" guard rather than exercising scoping.
    await repository.restoreBy({
      where: { id: { gt: 0 } },
      options: { shouldReturn: false },
    });

    const row2 = await rawRow(2);
    const row4 = await rawRow(4);
    expect(row2?.deletedAt).toBeNull();
    expect(row4?.deletedAt).toBeNull();
  });
});

describe('scopeFilter - undefined still denies (the safety property, contrasted with UNRESTRICTED above)', () => {
  test('a resolver returning undefined matches zero rows, never every row', async () => {
    currentTenant = undefined;

    const rows = await repository.find({ filter: {} });
    expect(rows).toEqual([]);

    const { count } = await repository.count({ where: {} });
    expect(count).toBe(0);
  });

  test('null behaves exactly like undefined - both are "cannot determine", neither is UNRESTRICTED', async () => {
    currentTenant = null;

    const rows = await repository.find({ filter: {} });
    expect(rows).toEqual([]);
  });
});

describe('scopeFilter - UNRESTRICTED is per-call, not cached', () => {
  test('the resolver flips between UNRESTRICTED and a where clause across consecutive calls', async () => {
    currentTenant = ScopeFilters.UNRESTRICTED;
    const unrestricted = await repository.find({ filter: { order: ['id asc'] } });
    expect(
      unrestricted.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'b-active']);

    currentTenant = 'tenant-a';
    const scoped = await repository.find({ filter: { order: ['id asc'] } });
    expect(
      scoped.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active']);

    currentTenant = ScopeFilters.UNRESTRICTED;
    const unrestrictedAgain = await repository.find({ filter: { order: ['id asc'] } });
    expect(
      unrestrictedAgain.map((row) => {
        return row.name;
      }),
    ).toEqual(['a-active', 'b-active']);
  });
});

describe('scopeFilter - a model without scopeFilter is byte-identical to today', () => {
  test("every row is visible regardless of the unrelated scoped model's current resolver state", async () => {
    currentTenant = null;

    const rows = await controlRepository.find({ filter: { order: ['id asc'] } });
    expect(
      rows.map((row) => {
        return row.name;
      }),
    ).toEqual(['control-a', 'control-b']);
  });
});
