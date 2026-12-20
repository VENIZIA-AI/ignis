/** An object condition with a key that is no operator is refused, unless the column itself stores objects. */

import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import { MeilisearchQueryDialect } from '#src/search/meilisearch/repositories/dialect/query-dialect';
import { TypesenseQueryDialect } from '#src/search/typesense/repositories/dialect/query-dialect';
import { describe, expect, test } from 'bun:test';
import { integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { integer as liteInteger, sqliteTable, text as liteText } from 'drizzle-orm/sqlite-core';

const engines = [
  {
    engine: 'postgres',
    dialect: new PostgresQueryDialect(),
    table: pgTable('t', {
      id: integer('id'),
      name: text('name'),
      data: jsonb('data'),
    }),
  },
  {
    engine: 'sqlite',
    dialect: new SqliteQueryDialect(),
    table: sqliteTable('t', {
      id: liteInteger('id'),
      name: liteText('name'),
      data: liteText('data', { mode: 'json' }),
    }),
  },
] as const;

const REFUSED: Array<[string, object, string, string]> = [
  ['a misspelt operator', { id: { eqq: 1 } }, 'eqq', 'id'],
  ['a known operator beside an unknown one', { id: { gt: 1, eqq: 2 } }, 'eqq', 'id'],
  ['inside not', { name: { not: { eqq: 'a' } } }, 'eqq', 'name'],
  ['inside a logical group', { or: [{ id: 1 }, { name: { likee: 'a' } }] }, 'likee', 'name'],
  ['on a JSON path', { 'data.k': { eqq: 1 } }, 'eqq', 'data.k'],
  ['mixed, on a JSON column', { data: { eq: 1, eqq: 2 } }, 'eqq', 'data'],
];

const ACCEPTED: Array<[string, object]> = [
  ['an object compared with a JSON column', { data: { city: 'x' } }],
  ['a negated object on a JSON column', { data: { not: { city: 'x' } } }],
  ['an object with operator names under eq', { data: { eq: { gt: 1, city: 'x' } } }],
  ['known operators', { id: { gt: 1, lt: 5 } }],
  ['a negated operator object', { id: { not: { gt: 1 } } }],
  ['operators on a JSON path', { 'data.k': { gt: 1 } }],
];

for (const { engine, dialect, table } of engines) {
  const compile = (where: object) => {
    return dialect.toWhere({ tableName: 't', schema: table, where });
  };

  describe(`unknown operator in a column condition | ${engine}`, () => {
    test.each(REFUSED)('%s is a 400 naming the operator and the column', (_, where, op, column) => {
      expect(() => {
        return compile(where);
      }).toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining(
            `Unknown query operator | operator: '${op}' | column: '${column}'`,
          ),
        }),
      );
    });

    test.each(ACCEPTED)('%s still compiles', (_, where) => {
      expect(compile(where)).toBeDefined();
    });
  });
}

describe.each([
  ['typesense', new TypesenseQueryDialect()],
  ['meilisearch', new MeilisearchQueryDialect()],
])('unknown operator in a column condition | %s', (_, dialect) => {
  test.each([{ eqq: 1 }, { gt: 1, eqq: 2 }, { not: { eqq: 1 } }])('%o is refused', (value) => {
    expect(() => {
      return dialect.toWhere({ where: { rating: value } });
    }).toThrow(expect.objectContaining({ statusCode: 400 }));
  });
});
