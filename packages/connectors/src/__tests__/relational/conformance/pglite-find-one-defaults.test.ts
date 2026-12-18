import type { PGlite } from '@electric-sql/pglite';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import {
  many,
  ModelFactory,
  one,
  RelationDeclaration,
} from '#src/relational/postgres/models/index';
import { PGliteDefaultRepository } from './pglite-repositories.ts';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/** `findOne` and `findById` read the default `fields` and `include` as `find` does. A locked read does not. */
const ownerTable = pgTable('one_defaults_owner', {
  id: integer('id').primaryKey(),
  name: text('name'),
  deletedAt: text('deleted_at'),
});

const toyTable = pgTable('one_defaults_toy', {
  id: integer('id').primaryKey(),
  ownerId: integer('owner_id').references(() => {
    return ownerTable.id;
  }),
});

const OwnerBase = ModelFactory.defineEntity({
  table: ownerTable,
  relations: () => {
    return { toys: many(toyTable, { relationName: 'owner' }) };
  },
});

const ToyBase = ModelFactory.defineEntity({
  table: toyTable,
  relations: () => {
    return { owner: one(ownerTable) };
  },
});

const where = { deletedAt: null };

@model({ name: 'one_defaults_toy', type: 'entity' })
class Toy extends ToyBase {}

@model({
  name: 'one_defaults_owner',
  type: 'entity',
  settings: { query: { filter: { where, fields: ['id'] } } },
})
class WithFields extends OwnerBase {}

@model({
  name: 'one_defaults_owner_WithInclude',
  type: 'entity',
  settings: {
    query: {
      filter: { where, include: [{ relation: 'toys' }] },
      limit: { max: 10, default: 5 },
    },
  },
})
class WithInclude extends OwnerBase {}

@datasource({ driver: PGliteDriver })
class DefaultsDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: DefaultsDataSource.name,
      config: {},
      schema: {
        ['one_defaults_owner']: ownerTable,
        // A second model on the table is read under its own name, so the schema holds the table under that name too.
        ['one_defaults_owner_WithInclude']: ownerTable,
        ['one_defaults_toy']: toyTable,
        ownerRelations: RelationsFactory.create({
          source: ownerTable,
          relations: RelationDeclaration.toConfigs({
            relations: OwnerBase.relationDefinitions ?? {},
          }),
        }).relations,
        toyRelations: RelationsFactory.create({
          source: toyTable,
          relations: RelationDeclaration.toConfigs({
            relations: ToyBase.relationDefinitions ?? {},
          }),
        }).relations,
      },
    });

    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

let client: PGlite;

let withFields: PGliteDefaultRepository<typeof ownerTable>;

let withInclude: PGliteDefaultRepository<typeof ownerTable>;

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE one_defaults_owner (id integer primary key, name text, deleted_at text);
    CREATE TABLE one_defaults_toy (id integer primary key, owner_id integer);
    INSERT INTO one_defaults_owner VALUES (1, 'ann', null), (2, 'bo', 'gone');
    INSERT INTO one_defaults_toy VALUES (5, 1);
  `);

  const dataSource = new DefaultsDataSource({ client });
  withFields = new PGliteDefaultRepository<typeof ownerTable>(dataSource, {
    entityClass: WithFields,
  });
  withInclude = new PGliteDefaultRepository<typeof ownerTable>(dataSource, {
    entityClass: WithInclude,
  });
  expect(Toy.name).toBe('Toy');
});

afterAll(async () => {
  await client.close();
});

const row = { id: 1, name: 'ann', deletedAt: null };

describe('findOne reads default fields and include like find', () => {
  test('default fields', async () => {
    const result = await withFields.findOne({ filter: {} });
    expect<unknown>(result).toEqual({ id: 1 });
    const result2 = await withFields.findById({ id: 1 });
    expect<unknown>(result2).toEqual({ id: 1 });
    const result3 = await withFields.findById({ id: 2 });
    expect(result3).toBeNull();
  });

  test('default include, which include: [] leaves out', async () => {
    const expected = { ...row, toys: [{ id: 5, ownerId: 1 }] };

    const result4 = await withInclude.findOne({ filter: {} });
    expect<unknown>(result4).toEqual(expected);
    const result5 = await withInclude.findById({ id: 1 });
    expect<unknown>(result5).toEqual(expected);
    const result6 = await withInclude.findById({ id: 1, filter: { include: [] } });
    expect<unknown>(result6).toEqual(row);
  });

  test('a locked read keeps the default where and reads whole rows', async () => {
    for (const repository of [withFields, withInclude]) {
      const transaction = await repository.beginTransaction();
      const options = { transaction, lock: { strength: 'update' as const } };

      try {
        const result7 = await repository.findById({ id: 1, options });
        expect<unknown>(result7).toEqual(row);
        const result8 = await repository.findById({ id: 2, options });
        expect(result8).toBeNull();

        for (const filter of [{ include: [{ relation: 'toys' }] }, { fields: ['id' as const] }]) {
          const error = await captureRejection(() => {
            return repository.findOne({ filter, options });
          });

          expect(String(error)).toContain('incompatible with Query API');
        }
      } finally {
        await transaction.rollback();
      }
    }
  });
});

describe('findOne checks include limits', () => {
  test('a negative include limit is refused', async () => {
    const error = await captureRejection(() => {
      return withInclude.findOne({
        filter: { include: [{ relation: 'toys', scope: { limit: -1 } }] },
      });
    });

    expect(String(error)).toContain("Invalid 'limit' on relation scope");
  });

  test('a top-level limit above the maximum is not refused', async () => {
    const result = await withInclude.findOne({ filter: { limit: 1000 } });
    expect<unknown>(result).toMatchObject(row);
  });
});
