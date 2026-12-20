import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import {
  many,
  ModelFactory,
  one,
  RelationDeclaration,
} from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import {
  datasource,
  MetadataRegistry,
  model,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import { PGliteDefaultRepository } from './pglite-repositories.ts';

/** A class that takes a model's name over (the override pattern) is the one model: its settings hold for the parent's repository and for every include into the table. */
const ownerTable = pgTable('override_owner', {
  id: integer('id').primaryKey(),
  deletedAt: text('deleted_at'),
});

const toyTable = pgTable('override_toy', {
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

@model({ name: 'override_owner', type: 'entity' })
class ParentOwner extends OwnerBase {}

@model({
  name: 'override_owner',
  type: 'entity',
  settings: { query: { filter: { where: { deletedAt: null } } } },
})
class ChildOwner extends ParentOwner {}

@model({ name: 'override_toy', type: 'entity' })
class OverrideToy extends ToyBase {}

@datasource({ driver: PGliteDriver })
class OverrideDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: OverrideDataSource.name,
      config: {},
      schema: {
        ['override_owner']: ownerTable,
        ['override_toy']: toyTable,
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

// The override is a model of its own name: its registration is the thing under test.
const overrideClass = ChildOwner;

let parentRepository: PGliteDefaultRepository<typeof ownerTable>;

let toyRepository: PGliteDefaultRepository<typeof toyTable>;

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE override_owner (id integer primary key, deleted_at text);
    CREATE TABLE override_toy (id integer primary key, owner_id integer);
    INSERT INTO override_owner VALUES (1, null), (2, 'gone');
    INSERT INTO override_toy VALUES (5, 1), (6, 2);
  `);

  const dataSource = new OverrideDataSource({ client });
  expect(MetadataRegistry.getInstance().models.get({ name: 'override_owner' })?.target).toBe(
    overrideClass,
  );
  parentRepository = new PGliteDefaultRepository<typeof ownerTable>(dataSource, {
    entityClass: ParentOwner,
  });
  toyRepository = new PGliteDefaultRepository<typeof toyTable>(dataSource, {
    entityClass: OverrideToy,
  });
});

afterAll(async () => {
  await client.close();
});

describe('an override that takes a model name over', () => {
  test("the parent's repository applies the override's settings at the root", async () => {
    const rows = await parentRepository.find({ filter: {} });

    expect(
      rows.map((row) => {
        return row.id;
      }),
    ).toEqual([1]);
  });

  test('an include into the table applies the same settings', async () => {
    const rows = await toyRepository.find({
      filter: { order: ['id'], include: [{ relation: 'owner' }] },
    });

    expect(
      rows.map((row) => {
        return [row.id, Reflect.get(row, 'owner')?.id ?? null];
      }),
    ).toEqual([
      [5, 1],
      [6, null],
    ]);
  });
});
