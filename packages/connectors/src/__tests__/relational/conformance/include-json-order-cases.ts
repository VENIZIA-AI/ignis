import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import {
  expectExact,
  plainOf,
  selectOf,
  toolsOf,
  type IIncludeContext,
  type TConfig,
} from './include-statement-harness.ts';

/** A JSON-path order IGNIS builds is repeated outside the level and ranks a many level, and the rows are a plain read's. */
export const defineIncludeJSONOrderCases = (context: IIncludeContext) => {
  const { isPg, core, tableOf } = toolsOf({ context });
  const plainTree = plainOf({ context });
  const { relations }: Record<string, any> = drizzle;
  const { integer } = core;

  const json = (name: string) => {
    return isPg ? core.jsonb(name) : core.text(name, { mode: 'json' });
  };

  const dialect: any = isPg ? new PostgresQueryDialect() : new SqliteQueryDialect();
  const jdoc = tableOf('jdoc', { id: integer('id').primaryKey(), meta: json('meta') });
  const jpart = tableOf('jpart', {
    id: integer('id').primaryKey(),
    up: integer('up'),
    meta: json('meta'),
  });
  const schema = {
    jdoc,
    jpart,
    jdocRelations: relations(jdoc, ({ many }: any) => {
      return { parts: many(jpart) };
    }),
    jpartRelations: relations(jpart, ({ one }: any) => {
      return {
        doc: one(jdoc, { fields: [jpart.up], references: [jdoc.id] }),
      };
    }),
  };
  const type = isPg ? 'jsonb' : 'text';
  // A number, text, a missing key and a null at the same path.
  const docs = [
    '{"score": 10}',
    '{"score": 2}',
    '{"score": "b"}',
    '{"score": "a"}',
    '{}',
    '{"score": null}',
  ];
  const parts = [
    [11, 1, '{"score": 5}'],
    [12, 1, '{"score": "z"}'],
    [13, 1, '{}'],
    [14, 1, '{"score": null}'],
    [15, 1, '{"score": 1.5}'],
    [16, 1, '{"score": "a"}'],
    [21, 2, '{"score": 3}'],
    [22, 2, '{"score": 1}'],
    [23, 2, '{"score": 1}'],
  ];
  const setup = `create table jdoc (id integer primary key, meta ${type}); create table jpart (id integer primary key, up integer, meta ${type});
    insert into jdoc values ${docs
      .map((meta, index) => {
        return `(${index + 1}, '${meta}')`;
      })
      .join(', ')};
    insert into jpart values ${parts
      .map(([id, up, meta]) => {
        return `(${id}, ${up}, '${meta}')`;
      })
      .join(', ')};`;

  const ordered = ({ table, order }: { table: any; order: string[] }) => {
    return dialect.toOrderBy({ tableName: 'any', schema: table, order });
  };

  describe(`include statement, JSON-path orders [${context.target}]`, () => {
    let opened: Awaited<ReturnType<IIncludeContext['open']>>;
    beforeAll(async () => {
      const result = await context.open({ schema, setup });
      opened = result;
    });
    afterAll(async () => {
      await opened.close();
    });

    const sqlOf = (config: TConfig) => {
      return selectOf({ context, db: opened.db, tableKey: 'jdoc', config }).toSQL().sql;
    };

    for (const [title, rootOrder, partOrder] of [
      ['ascending', 'meta.score', 'meta.score'],
      ['descending', 'meta.score DESC', 'meta.score DESC'],
      ['mixed directions', 'meta.score DESC', 'meta.score ASC'],
    ]) {
      test(`the root and a many level, ${title}, read as a plain read does`, async () => {
        const config = {
          orderBy: ordered({ table: jdoc, order: [rootOrder] }),
          with: { parts: { orderBy: ordered({ table: jpart, order: [partOrder] }) } },
        };
        const result = await selectOf({ context, db: opened.db, tableKey: 'jdoc', config });
        const expected = await plainTree({ db: opened.db, tableKey: 'jdoc', config });
        expectExact({ actual: result, expected });
        // The order is repeated outside the root and, on SQLite, numbered after the limit for the many level.
        expect(sqlOf(config)).toMatch(/order by "__ignis_a0"\."__ignis_o0_0"/);
        expect(sqlOf(config)).toContain(
          isPg
            ? 'as "__ignis_a1" order by "__ignis_a1"'
            : context.isOrderInAggregate
              ? ') order by "__ignis_a1"'
              : 'row_number() over (order by',
        );
      });
    }

    test("a limit and an offset on a many level keep the plain read's rows", async () => {
      const config = {
        orderBy: ordered({ table: jdoc, order: ['meta.score DESC'] }),
        with: {
          parts: { orderBy: ordered({ table: jpart, order: ['meta.score'] }), limit: 3, offset: 1 },
        },
      };
      const result = await selectOf({ context, db: opened.db, tableKey: 'jdoc', config });
      const expected = await plainTree({ db: opened.db, tableKey: 'jdoc', config });
      expectExact({ actual: result, expected });
    });

    test('a relation to one row is read as a plain read does', async () => {
      const config = {
        orderBy: ordered({ table: jpart, order: ['meta.score DESC'] }),
        with: { doc: true },
      };
      const result = await selectOf({ context, db: opened.db, tableKey: 'jpart', config });
      const expected = await plainTree({ db: opened.db, tableKey: 'jpart', config });
      expectExact({ actual: result, expected });
    });

    test('an order built by the app is not repeated outside', () => {
      const config = { orderBy: [drizzle.sql`${jdoc.id} desc`] };
      expect(sqlOf(config)).not.toMatch(/order by "__ignis_a0"\."__ignis_o0_0"/);
    });
  });
};
