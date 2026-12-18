import type { IDatabaseTransaction } from '#src/relational/postgres/datasources/common/index';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { PGliteDefaultRepository } from './pglite-repositories.ts';
import type { PGlite } from '@electric-sql/pglite';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { afterAll, beforeAll } from 'bun:test';
import { integer, jsonb, pgTable, serial, text } from 'drizzle-orm/pg-core';
import type { IConformanceHarness } from './repository-conformance.ts';
import { runRepositoryConformance } from './repository-conformance.ts';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/**
 * The model registry is a process-wide singleton keyed by table name, so a name shared with the
 * sibling engine suite would silently swap one engine's schema for the other's.
 */
const TABLE_NAME = 'pglite_conformance';

const conformanceTable = pgTable(TABLE_NAME, {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  tenant: text('tenant').notNull(),
  score: integer('score'),
  secret: text('secret'),
  tags: text('tags').array(),
  metadata: jsonb('metadata'),
});

@model({ name: TABLE_NAME, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class ConformanceEntity extends BasePostgresEntity {
  static override schema = conformanceTable;
}

@model({
  name: `${TABLE_NAME}_ScopedConformanceEntity`,
  type: 'entity',
  settings: {
    properties: { hidden: ['secret'] },
    query: { filter: { where: { tenant: 'acme' } } },
  },
})
class ScopedConformanceEntity extends BasePostgresEntity {
  static override schema = conformanceTable;
}

@datasource({ driver: PGliteDriver })
class ConformancePostgresDataSource extends BasePostgresDataSource<
  {},
  TAnyDataSourceSchema,
  {},
  PGlite
> {
  constructor(opts: { client: PGlite }) {
    super({
      name: ConformancePostgresDataSource.name,
      config: {},
      schema: { [TABLE_NAME]: conformanceTable },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }

  /**
   * The suite shuts down through the driver rather than `client.close()`: `end()` is the path a
   * real application takes, and the only one that clears the exit status PGlite plants on the host
   * process. Closing the client directly left this file exiting 99 with zero failures.
   */
  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

/**
 * ONE PGlite boot for the whole suite - it costs seconds, and every test re-seeds the single table.
 */
let client: PGlite;

let dataSource: ConformancePostgresDataSource;

let harness: IConformanceHarness<IDatabaseTransaction>;

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;

  await client.exec(`
    CREATE TABLE ${TABLE_NAME} (
      id serial primary key,
      name text not null,
      tenant text not null,
      score integer,
      secret text,
      tags text[],
      metadata jsonb
    );
  `);

  dataSource = new ConformancePostgresDataSource({ client });

  harness = {
    repository: new PGliteDefaultRepository(dataSource, {
      entityClass: ConformanceEntity,
    }),
    scopedRepository: new PGliteDefaultRepository(dataSource, {
      entityClass: ScopedConformanceEntity,
    }),
    beginTransaction: () => {
      return dataSource.beginTransaction();
    },
  };
});

afterAll(async () => {
  await dataSource.endDriver();
});

runRepositoryConformance({
  engine: 'postgres (PGlite)',
  capabilities: {
    rowLocking: true,
    regexp: true,
    arrayOperators: true,
    caseInsensitiveLike: false,
    nullsSortHigh: true,
    jsonPathAppendsPastArrayEnd: true,
    jsonPathRaisesOnScalarRoot: true,
  },
  build: () => {
    return harness;
  },
});
