/** The condition text IGNIS writes: unchanged without SQL operands, and one bracketed comparison with them. */

import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import { describe, expect, test } from 'bun:test';
import { type SQL, sql } from 'drizzle-orm';
import { integer, jsonb, PgDialect, pgTable, text } from 'drizzle-orm/pg-core';
import {
  integer as liteInteger,
  SQLiteSyncDialect,
  sqliteTable,
  text as liteText,
} from 'drizzle-orm/sqlite-core';

const engines = [
  {
    engine: 'postgres',
    dialect: new PostgresQueryDialect(),
    renderer: new PgDialect(),
    table: pgTable('t', { id: integer('id'), name: text('name'), data: jsonb('data') }),
    other: pgTable('o', { id: integer('id') }),
  },
  {
    engine: 'sqlite',
    dialect: new SqliteQueryDialect(),
    renderer: new SQLiteSyncDialect(),
    table: sqliteTable('t', {
      id: liteInteger('id'),
      name: liteText('name'),
      data: liteText('data', { mode: 'json' }),
    }),
    other: sqliteTable('o', { id: liteInteger('id') }),
  },
] as const;

const EXPECTED: Record<string, Record<string, [string, unknown[]]>> = {
  postgres: {
    'a bare value': ['"t"."name" = $1', ['a']],
    null: ['"t"."name" is null', []],
    'a list': ['"t"."id" in ($1, $2)', [1, 2]],
    'an empty list': ['false', []],
    'operators on one column': ['("t"."id" > $1 and "t"."id" <= $2 and "t"."id" <> $3)', [1, 5, 3]],
    'a range': ['"t"."id" between $1 and $2', [1, 5]],
    'a negated range': ['not "t"."id" between $1 and $2', [1, 5]],
    'a membership': ['("t"."id" in ($1) and "t"."id" not in ($2))', [1, 2]],
    'text operators': [
      '("t"."name" like $1 and "t"."name" ilike $2 and "t"."name" not like $3)',
      ['a%', 'b%', 'c%'],
    ],
    'a negation': ['not "t"."name" = $1', ['a']],
    'a negated operator object': ['not ("t"."id" > $1 and "t"."id" < $2)', [1, 4]],
    groups: ['("t"."id" = $1 and ("t"."name" = $2 or "t"."name" = $3))', [1, 'a', 'b']],
    'a JSON path': ['"t"."data" #>> \'{"k"}\' = $1', ['v']],
    'JSON path operators': [
      '(CASE WHEN ("t"."data" #>> \'{"n"}\') ~ \'^-?[0-9]+(\\.[0-9]+)?$\' THEN ("t"."data" #>> \'{"n"}\')::numeric ELSE NULL END > $1 and not CASE WHEN ("t"."data" #>> \'{"n"}\') ~ \'^-?[0-9]+(\\.[0-9]+)?$\' THEN ("t"."data" #>> \'{"n"}\')::numeric ELSE NULL END < $2)',
      [1, 4],
    ],
    'a column operand': ['"t"."id" = "o"."id"', []],
  },
  sqlite: {
    'a bare value': ['"t"."name" = ?', ['a']],
    null: ['"t"."name" is null', []],
    'a list': ['"t"."id" in (?, ?)', [1, 2]],
    'an empty list': ['false', []],
    'operators on one column': ['("t"."id" > ? and "t"."id" <= ? and "t"."id" <> ?)', [1, 5, 3]],
    'a range': ['"t"."id" between ? and ?', [1, 5]],
    'a negated range': ['not "t"."id" between ? and ?', [1, 5]],
    'a membership': ['("t"."id" in (?) and "t"."id" not in (?))', [1, 2]],
    'text operators': [
      '("t"."name" like ? and "t"."name" like ? and "t"."name" not like ?)',
      ['a%', 'b%', 'c%'],
    ],
    'a negation': ['not "t"."name" = ?', ['a']],
    'a negated operator object': ['not ("t"."id" > ? and "t"."id" < ?)', [1, 4]],
    groups: ['("t"."id" = ? and ("t"."name" = ? or "t"."name" = ?))', [1, 'a', 'b']],
    'a JSON path': ['json_extract("t"."data", \'$."k"\') = ?', ['v']],
    'JSON path operators': [
      '(json_extract("t"."data", \'$."n"\') > ? and not json_extract("t"."data", \'$."n"\') < ?)',
      [1, 4],
    ],
    'a column operand': ['"t"."id" = "o"."id"', []],
  },
};

for (const { engine, dialect, renderer, table, other } of engines) {
  const render = ({ where }: { where: object }): [string, unknown[]] => {
    const condition: SQL | undefined = dialect.toWhere({ tableName: 't', schema: table, where });
    const query = renderer.sqlToQuery(condition ?? sql``);

    return [query.sql, query.params];
  };

  const plain: Array<[string, object]> = [
    ['a bare value', { name: 'a' }],
    ['null', { name: null }],
    ['a list', { id: [1, 2] }],
    ['an empty list', { id: [] }],
    ['operators on one column', { id: { gt: 1, lte: 5, neq: 3 } }],
    ['a range', { id: { between: [1, 5] } }],
    ['a negated range', { id: { notBetween: [1, 5] } }],
    ['a membership', { id: { inq: [1], nin: [2] } }],
    ['text operators', { name: { like: 'a%', ilike: 'b%', nlike: 'c%' } }],
    ['a negation', { name: { not: 'a' } }],
    ['a negated operator object', { id: { not: { gt: 1, lt: 4 } } }],
    ['groups', { and: [{ id: 1 }, { or: [{ name: 'a' }, { name: 'b' }] }] }],
    ['a JSON path', { 'data.k': 'v' }],
    ['JSON path operators', { 'data.n': { gt: 1, not: { lt: 4 } } }],
    ['a column operand', { id: { eq: other.id } }],
  ];

  describe(`condition text [${engine}]`, () => {
    for (const [title, where] of plain) {
      test(`${title} is written as before`, () => {
        expect(render({ where })).toEqual(EXPECTED[engine][title]);
      });
    }

    const written: any = sql.raw('1 or 2');
    const held: Array<[string, object, number]> = [
      ['a value', { name: written }, 1],
      ['an operator', { id: { gt: written } }, 1],
      ['a range', { id: { between: [0, written] } }, 1],
      ['a list', { id: [3, written] }, 1],
      ['a nested list', { id: { inq: [[written]] } }, 1],
      ['a negation', { name: { not: written } }, 1],
      ['a JSON path', { 'data.k': written }, 1],
      ['two operators', { id: { gt: written, lt: written } }, 2],
    ];

    for (const [title, where, count] of held) {
      test(`${title} holding SQL is one bracketed comparison`, () => {
        const [statement] = render({ where });
        expect(statement.split('\n)')).toHaveLength(count + 1);
      });
    }

    test('a subquery operator is written as before', () => {
      const [statement] = render({ where: { id: { inSql: sql`select 1` } } });
      expect(statement).not.toContain('\n');
    });
  });
}
