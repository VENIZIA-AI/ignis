import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { many, ModelFactory, one, RelationDeclaration } from '#src/relational/sqlite/models/index';
import { DefaultSqliteRepository } from '#src/relational/sqlite/repositories/index';
import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import { datasource, model, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** A `fields` selection with no `true` entry selects nothing in particular: the whole row is read. */
const AUTHOR_TABLE = 'lite_fields_author';

const BOOK_TABLE = 'lite_fields_book';

const authorTable = sqliteTable(AUTHOR_TABLE, {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  secret: text('secret'),
});

const bookTable = sqliteTable(BOOK_TABLE, {
  id: integer('id').primaryKey(),
  authorId: integer('author_id')
    .notNull()
    .references(() => {
      return authorTable.id;
    }),
});

const AuthorBase = ModelFactory.defineEntity({
  table: authorTable,
  relations: () => {
    return { books: many(bookTable, { relationName: 'author' }) };
  },
});

const BookBase = ModelFactory.defineEntity({
  table: bookTable,
  relations: () => {
    return { author: one(authorTable) };
  },
});

@model({ name: AUTHOR_TABLE, type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class Author extends AuthorBase {}

@model({ name: BOOK_TABLE, type: 'entity' })
class Book extends BookBase {}

@datasource({ driver: LibSQLDriver })
class FieldsDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: FieldsDataSource.name,
      config: { url: ':memory:' },
      schema: {
        [AUTHOR_TABLE]: authorTable,
        [BOOK_TABLE]: bookTable,
        authorRelations: RelationsFactory.create({
          source: authorTable,
          relations: RelationDeclaration.toConfigs({
            relations: AuthorBase.relationDefinitions ?? {},
          }),
        }).relations,
        bookRelations: RelationsFactory.create({
          source: bookTable,
          relations: RelationDeclaration.toConfigs({
            relations: BookBase.relationDefinitions ?? {},
          }),
        }).relations,
      },
    });

    this.client = opts.client;
  }

  override configure(): void {}
}

let client: Client;

let authors: DefaultSqliteRepository<typeof authorTable>;

let books: DefaultSqliteRepository<typeof bookTable>;

beforeAll(async () => {
  client = createClient({ url: ':memory:' });
  await client.executeMultiple(`
    CREATE TABLE ${AUTHOR_TABLE} (id integer primary key, name text not null, secret text);
    CREATE TABLE ${BOOK_TABLE} (id integer primary key, author_id integer not null references ${AUTHOR_TABLE}(id));
    INSERT INTO ${AUTHOR_TABLE} VALUES (1, 'ann', 'hidden-value');
    INSERT INTO ${BOOK_TABLE} VALUES (7, 1);
  `);

  const dataSource = new FieldsDataSource({ client });
  authors = new DefaultSqliteRepository<typeof authorTable>(dataSource, { entityClass: Author });
  books = new DefaultSqliteRepository<typeof bookTable>(dataSource, { entityClass: Book });
});

afterAll(() => {
  client.close();
});

const AUTHOR_ROW = { id: 1, name: 'ann' };

describe('fields with no true entry', () => {
  test('find reads the whole row', async () => {
    const rows = await authors.find({ filter: { fields: { name: false } } });

    expect<unknown>(rows).toStrictEqual([AUTHOR_ROW]);
  });

  test('findOne reads the whole row', async () => {
    const row = await authors.findOne({ filter: { fields: { name: false } } });

    expect<unknown>(row).toStrictEqual(AUTHOR_ROW);
  });

  test('an empty list reads the whole row beside an include', async () => {
    const rows = await authors.find({ filter: { fields: [], include: [{ relation: 'books' }] } });

    expect<unknown>(rows).toStrictEqual([{ ...AUTHOR_ROW, books: [{ id: 7, authorId: 1 }] }]);
  });

  test('an include keeps the row beside its relation', async () => {
    const rows = await authors.find({
      filter: { fields: { name: false }, include: [{ relation: 'books' }] },
    });

    expect<unknown>(rows).toStrictEqual([{ ...AUTHOR_ROW, books: [{ id: 7, authorId: 1 }] }]);
  });

  test('inside an include scope, the related row is whole', async () => {
    const rows = await books.find({
      filter: { include: [{ relation: 'author', scope: { fields: { name: false } } }] },
    });

    expect<unknown>(rows).toStrictEqual([{ id: 7, authorId: 1, author: AUTHOR_ROW }]);
  });
});

describe('fields with only false entries on a model with a hidden property', () => {
  const book = { id: 7, authorId: 1 };

  for (const fields of [{ secret: false }, { secret: false, name: false }]) {
    const label = JSON.stringify(fields);

    test(`${label} reads the visible columns on find, findOne and findById`, async () => {
      const found = await authors.find({ filter: { fields } });
      const single = await authors.findOne({ filter: { fields } });
      const byId = await authors.findById({ id: 1, filter: { fields } });

      expect<unknown>(found).toStrictEqual([AUTHOR_ROW]);
      expect<unknown>(single).toStrictEqual(AUTHOR_ROW);
      expect<unknown>(byId).toStrictEqual(AUTHOR_ROW);
      expect(JSON.stringify([found, single, byId])).not.toContain('hidden-value');
    });

    test(`${label} reads the visible columns beside an include`, async () => {
      const filter = { fields, include: [{ relation: 'books' }] };
      const expected = { ...AUTHOR_ROW, books: [book] };

      const found = await authors.find({ filter });
      const single = await authors.findOne({ filter });
      const byId = await authors.findById({ id: 1, filter });

      expect<unknown>(found).toStrictEqual([expected]);
      expect<unknown>(single).toStrictEqual(expected);
      expect<unknown>(byId).toStrictEqual(expected);
      expect(JSON.stringify([found, single, byId])).not.toContain('hidden-value');
    });

    test(`${label} in an include scope reads the visible related row`, async () => {
      const filter = { include: [{ relation: 'author', scope: { fields } }] };
      const expected = { ...book, author: AUTHOR_ROW };

      const found = await books.find({ filter });
      const single = await books.findOne({ filter });
      const byId = await books.findById({ id: 7, filter });

      expect<unknown>(found).toStrictEqual([expected]);
      expect<unknown>(single).toStrictEqual(expected);
      expect<unknown>(byId).toStrictEqual(expected);
      expect(JSON.stringify([found, single, byId])).not.toContain('hidden-value');
    });
  }
});
