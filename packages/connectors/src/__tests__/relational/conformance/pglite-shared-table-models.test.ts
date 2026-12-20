import type {
  TTableInsert,
  TTableObject,
  TTableSchemaWithId,
} from '#src/relational/core/models/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { PostgresFilterBuilder } from '#src/relational/postgres/query/filter';
import type { IDatabaseExtraOptions } from '#src/relational/postgres/repositories/common/index';
import { DefaultCRUDRepository } from '#src/relational/postgres/repositories/index';
import type { PGlite } from '@electric-sql/pglite';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { datasource, MetadataRegistry, model } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

// Two models over one drizzle table: the schema object no longer names ONE of them, so the registry
// drops that mapping rather than answering with whichever registered last - which would apply the
// wrong `hidden properties` and return a hidden column.
const TABLE_NAME = 'shared_table_account';

const accountTable = pgTable(TABLE_NAME, {
  id: serial('id').primaryKey(),
  email: text('email').notNull(),
  secret: text('secret').notNull(),
});

@model({ name: TABLE_NAME, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class SharedTableAccount extends BasePostgresEntity<typeof accountTable> {
  static override schema = accountTable;
}

/** Registered after, under another name, with no settings - the one that used to win. */
@model({ type: 'entity', name: `${TABLE_NAME}_public` })
class SharedTableAccountPublic extends BasePostgresEntity<typeof accountTable> {
  static override schema = accountTable;
}

@datasource({ driver: PGliteDriver })
class SharedTableDataSource extends BasePostgresDataSource<{}, {}, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: SharedTableDataSource.name,
      config: {},
      schema: { [SharedTableAccount.name]: accountTable },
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

type TRepository<Schema extends TTableSchemaWithId> = DefaultCRUDRepository<
  Schema,
  TTableObject<Schema>,
  TTableInsert<Schema>,
  IDatabaseExtraOptions,
  SharedTableDataSource
>;

interface IAccountRow {
  id: number;
  email: string;
  secret?: string;
}

let dataSource: SharedTableDataSource;

let repository: TRepository<typeof accountTable>;

beforeAll(async () => {
  const client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE ${TABLE_NAME} (id serial primary key, email text not null, secret text not null);
    INSERT INTO ${TABLE_NAME} (email, secret) VALUES ('a@b.c', 'top-secret');
  `);

  dataSource = new SharedTableDataSource({ client });
  repository = new DefaultCRUDRepository<
    typeof accountTable,
    TTableObject<typeof accountTable>,
    TTableInsert<typeof accountTable>,
    IDatabaseExtraOptions,
    SharedTableDataSource
  >(dataSource, { entityClass: SharedTableAccount });
});

afterAll(async () => {
  await dataSource.endDriver();
});

describe('a table claimed by two models keeps the settings of the model that names it', () => {
  test('the registry refuses to answer by schema once the claim is ambiguous', () => {
    const registry = MetadataRegistry.getInstance();

    expect(registry.models.getBySchema({ schema: accountTable })).toBeUndefined();
    expect(registry.models.get({ name: TABLE_NAME })?.target).toBe(SharedTableAccount);
    expect(registry.models.get({ name: `${TABLE_NAME}_public` })?.target).toBe(
      SharedTableAccountPublic,
    );
  });

  test('a read still hides the column the naming model hides', async () => {
    const rows = await repository.find<IAccountRow>({ filter: {} });

    expect(rows).toEqual([{ id: 1, email: 'a@b.c' }]);
  });

  // The path that reads the schema map: an included relation is known by its table object alone.
  test('a lookup by the schema object is refused, not answered by one of the two', () => {
    const resolve = () => {
      return new PostgresFilterBuilder().resolveHiddenProperties({ schema: accountTable });
    };

    expect(resolve).toThrow(/An include through table 'shared_table_account' is refused/);
  });
});
