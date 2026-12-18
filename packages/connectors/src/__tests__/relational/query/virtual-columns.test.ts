import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { TVirtualColumnType } from '@venizia/ignis-kernel';
import { VirtualColumns } from '#src/relational/core/query/virtual-columns';

const people = pgTable('vc_people', { first: text('first'), last: text('last') });

const dialect = new PgDialect();

const virtual = {
  fullName: {
    sql: ({ table }: { table: Readonly<Record<string, unknown>> }) => {
      return sql`${table.first} || ' ' || ${table.last}`;
    },
    type: 'text' as const,
  },
};

describe('VirtualColumns', () => {
  test('the expression stands in its own brackets, each on its own line', () => {
    const query = VirtualColumns.split({
      query: { columns: { fullName: true } },
      virtual,
      hidden: new Set(),
      table: people,
    });
    const node = query.extras?.fullName;
    expect(Object.keys(query.columns ?? {})).toEqual([]);
    expect(VirtualColumns.find({ node })?.name).toBe('fullName');
    expect(dialect.sqlToQuery(sql`select ${sql.raw('1')}`).sql).toBe('select 1');
    expect(
      node && typeof node === 'object' && 'sql' in node
        ? dialect.sqlToQuery(sql`${node.sql}`).sql
        : undefined,
    ).toBe('(\n"vc_people"."first" || \' \' || "vc_people"."last"\n)');
  });

  test('a hidden virtual column is dropped, a query naming none is returned as it is', () => {
    const query = { columns: { first: true } };
    const hidden = VirtualColumns.split({
      query: { columns: { fullName: true } },
      virtual,
      hidden: new Set(['fullName']),
      table: people,
    });
    expect(hidden.extras).toEqual({});
    expect(VirtualColumns.split({ query, virtual, hidden: new Set(), table: people })).toBe(query);
  });

  test('an expression the app wrote is not marked', () => {
    expect(VirtualColumns.find({ node: sql.raw('1').as('x') })).toBeUndefined();
  });

  const decoded: Array<[string, 'postgres' | 'sqlite', TVirtualColumnType, unknown, unknown]> = [
    ['text', 'postgres', 'text', 'a', 'a'],
    ['integer from a bigint string', 'postgres', 'integer', '42', 42],
    ['integer', 'sqlite', 'integer', 7, 7],
    ['real from text', 'postgres', 'real', '0.5', 0.5],
    ['boolean', 'postgres', 'boolean', false, false],
    ['boolean from 1', 'sqlite', 'boolean', 1, true],
    ['boolean from 0', 'sqlite', 'boolean', 0, false],
    ['json text on PostgreSQL', 'postgres', 'json', '{"a":1}', { a: 1 }],
    ['json text', 'sqlite', 'json', '{"a":1}', { a: 1 }],
    ['null', 'sqlite', 'integer', null, null],
  ];

  for (const [title, engine, type, value, expected] of decoded) {
    test(`decodes ${title}`, () => {
      const decoder = VirtualColumns.decoderOf({ engine, mark: { name: 'x', type } });
      expect(decoder.mapFromDriverValue(value)).toEqual(expected);
    });
  }

  const refused: Array<[string, 'postgres' | 'sqlite', TVirtualColumnType, unknown]> = [
    ['text that is a number', 'postgres', 'text', 1],
    ['an integer that is text', 'sqlite', 'integer', 'abc'],
    ['an integer that is not whole', 'postgres', 'integer', 1.5],
    ['a real that is text', 'sqlite', 'real', 'abc'],
    ['a boolean that is 2', 'sqlite', 'boolean', 2],
    ['a boolean that is 1 on PostgreSQL', 'postgres', 'boolean', 1],
    ['a json that is a number on SQLite', 'sqlite', 'json', 5],
  ];

  for (const [title, engine, type, value] of refused) {
    test(`refuses ${title}`, () => {
      const decoder = VirtualColumns.decoderOf({ engine, mark: { name: 'x', type } });
      expect(() => {
        return decoder.mapFromDriverValue(value);
      }).toThrow("Virtual column 'x'");
    });
  }
});
