import { IncludeStatement } from '#src/relational/core/query/include-statement';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import {
  expectExact,
  expectRefusedUnsent,
  type IIncludeContext,
  plainOf,
  selectOf,
  type TConfig,
  toolsOf,
} from './include-statement-harness.ts';

/** Output names through `connector.select`, missing rows, key lists, parsers, tags, the name check and the order. */
export const defineIncludeStatementNewCases = (context: IIncludeContext) => {
  const { engine, isPg, core, tableOf } = toolsOf({ context });
  const plainTree = plainOf({ context });
  const { asc, eq, relations, sql }: Record<string, any> = drizzle;
  const { integer, text } = core;
  const dialect: any = isPg ? new PostgresQueryDialect() : new SqliteQueryDialect();

  // Both levels name their columns `id` and `name`, and the keys compare columns of two levels.
  const shop = tableOf('shop', { id: integer('id').primaryKey(), name: text('name') });
  const item = tableOf('item', {
    id: integer('id').primaryKey(),
    up: integer('up'),
    name: text('name'),
    rank: integer('rank'),
  });
  const label = tableOf('label', {
    id: integer('id').primaryKey(),
    up: integer('up'),
    name: text('name'),
  });
  // Text that ignores case on SQLite, so a re-sort that lost the column's collation would show.
  const part = tableOf('part', {
    id: integer('id').primaryKey(),
    up: integer('up'),
    name: text('name'),
    rank: integer('rank'),
  });
  const schema = {
    part,
    partRelations: relations(part, ({ one }: any) => {
      return {
        item: one(item, { fields: [part.up], references: [item.id] }),
      };
    }),
    shop,
    item,
    label,
    shopRelations: relations(shop, ({ many }: any) => {
      return { items: many(item), labels: many(label) };
    }),
    itemRelations: relations(item, ({ one, many }: any) => {
      return {
        shop: one(shop, { fields: [item.up], references: [shop.id] }),
        parts: many(part),
      };
    }),
    labelRelations: relations(label, ({ one }: any) => {
      return {
        shop: one(shop, { fields: [label.up], references: [shop.id] }),
      };
    }),
  };
  const setup = `create table shop (id integer primary key, name text); create table item (id integer primary key, up integer, name text, rank integer); create table label (id integer primary key, up integer, name text);
    insert into shop values (1, 's1'), (2, 's2');
    insert into item values (11, 1, 'b', 2), (12, 1, 'B', null), (13, 1, 'a', 1), (14, 1, 'c', 2), (21, 2, 'z', 1), (31, null, 'lost', 1);
    insert into label values (91, 1, 'l1'), (92, 2, 'l2');
    create table part (id integer primary key, up integer, name text ${isPg ? '' : 'collate nocase'}, rank integer);
    insert into part values (111, 11, 'b', 2), (112, 11, 'A', null), (113, 11, 'C', 1), (114, 11, 'a', 2), (141, 14, 'x', 1), (142, 31, 'y', 1);`;

  describe(`include statement [${context.target}]`, () => {
    let opened: Awaited<ReturnType<IIncludeContext['open']>>;
    beforeAll(async () => {
      const result = await context.open({ schema, setup });
      opened = result;
    });
    afterAll(async () => {
      await opened.close();
    });

    const read = (opts: { tableKey: string; config: TConfig }) => {
      return selectOf({ context, db: opened.db, ...opts });
    };

    const textOf = (opts: { tableKey: string; config: TConfig }): string => {
      return read(opts).toSQL().sql;
    };

    test('values stay apart: same column names, two sibling relations, one relation twice', async () => {
      const named = { columns: { name: true }, orderBy: [asc(item.id)], limit: 1 };
      const config = {
        columns: { name: true },
        orderBy: [asc(shop.id)],
        with: {
          items: {
            ...named,
            with: { shop: { columns: { name: true }, with: { items: { ...named, offset: 1 } } } },
          },
          labels: { columns: { name: true } },
        },
      };
      const result2 = await read({ tableKey: 'shop', config });
      expectExact({
        actual: result2,
        expected: [
          {
            name: 's1',
            items: [{ name: 'b', shop: { name: 's1', items: [{ name: 'B' }] } }],
            labels: [{ name: 'l1' }],
          },
          {
            name: 's2',
            items: [{ name: 'z', shop: { name: 's2', items: [] } }],
            labels: [{ name: 'l2' }],
          },
        ],
      });
    });

    test('a missing one relation at the root is null', async () => {
      const config = { columns: { id: true }, where: eq(item.id, 31), with: { shop: true } };
      const rows = await read({ tableKey: 'item', config });
      expectExact({ actual: rows, expected: [{ id: 31, shop: null }] });
    });

    test('a one relation missing below an item that exists is null', async () => {
      const config = {
        columns: { id: true },
        where: eq(part.id, 142),
        with: { item: { columns: { id: true }, with: { shop: true } } },
      };
      const rows = await read({ tableKey: 'part', config });
      expectExact({ actual: rows, expected: [{ id: 142, item: { id: 31, shop: null } }] });
    });

    for (const [shapeName, fields, references] of [
      ['empty', [], []],
      ['fewer fields than references', [item.up], [shop.id, shop.name]],
      ['more fields than references', [item.up, item.name], [shop.id]],
    ] as const) {
      test(`refuses ${shapeName} key lists, from both sides`, async () => {
        const odd = {
          shop,
          item,
          shopRelations: relations(shop, ({ many }: any) => {
            return { items: many(item) };
          }),
          itemRelations: relations(item, ({ one }: any) => {
            return {
              shop: one(shop, { fields: [...fields], references: [...references] }),
            };
          }),
        };
        const other = await context.open({ schema: odd, setup: 'select 1;' });

        for (const [tableKey, name] of [
          ['item', 'shop'],
          ['shop', 'items'],
        ]) {
          expect(() => {
            return selectOf({
              context,
              db: other.db,
              tableKey,
              config: { with: { [name]: true } },
            });
          }).toThrow('key lists');
        }

        await other.close();
      });
    }

    test('refuses a relation to a table the schema does not register, before any SQL', async () => {
      // Named as the root's alias, with a column named as the root's key: a key condition would read it.
      const outsider = tableOf('__ignis_a0', {
        id: integer('id'),
        up: integer('up'),
        own: integer('__ignis_k0_0'),
      });
      const odd = {
        shop,
        shopRelations: relations(shop, ({ one }: any) => {
          return {
            stray: one(outsider, { fields: [shop.id], references: [outsider.up] }),
          };
        }),
      };
      const other = await context.open({
        schema: odd,
        setup: `create table shop (id integer primary key, name text); insert into shop values (1, 's1'), (2, 's2');
          create table "__ignis_a0" (id integer, up integer, "__ignis_k0_0" integer); insert into "__ignis_a0" values (50, 7, 7);`,
      });
      const config = { orderBy: [asc(shop.id)], with: { stray: true } };
      const message = 'is not registered';
      expectRefusedUnsent({ context, db: other.db, tableKey: 'shop', config, message });
      await other.close();
    });

    // A fault of the schema, the data or the engine is the server's (500); only the caller's own input is a 400.
    const statuses: Array<[string, string, TConfig, number]> = [
      ['a negative limit', 'shop', { with: { items: { limit: -1 } } }, 400],
      ['a relation the table does not have', 'shop', { with: { nothing: true } }, 400],
      ['nothing selected', 'shop', { columns: {} }, 400],
      ['extras', 'shop', { extras: { one: sql`1` } }, 500],
      ['a table that is not registered', 'missing', {}, 500],
    ];

    for (const [title, tableKey, config, status] of statuses) {
      test(`refuses ${title} with status ${status}`, () => {
        let thrown: unknown;

        try {
          IncludeStatement.build({ engine, connector: opened.db, tableKey, config });
        } catch (error) {
          thrown = error;
        }

        expect(Object(thrown).statusCode).toBe(status);
      });
    }

    test('the name check keeps its answer for a schema object', () => {
      const fullSchema = { ...opened.db._.fullSchema };
      const connector = { _: { ...opened.db._, fullSchema } };

      const build = () => {
        return IncludeStatement.build({ engine, connector, tableKey: 'shop', config: {} });
      };

      build();
      fullSchema.late = tableOf('__ignis_late', { id: integer('id') });
      expect(build).not.toThrow();
      const clash = { _: { ...opened.db._, fullSchema: { ...fullSchema } } };

      for (const _ of [1, 2]) {
        expect(() => {
          return IncludeStatement.build({ engine, connector: clash, tableKey: 'shop', config: {} });
        }).toThrow('reserved prefix');
      }
    });

    if (isPg) {
      test("the app's JSON parser does not read a relation", async () => {
        const other = await context.open({
          schema,
          setup,
          parseJSON: () => {
            return 'mangled';
          },
        });
        const config = { orderBy: [asc(shop.id)], limit: 1, with: { labels: true } };
        const result6 = await selectOf({ context, db: other.db, tableKey: 'shop', config });
        expectExact({
          actual: result6,
          expected: [{ id: 1, name: 's1', labels: [{ id: 91, up: 1, name: 'l1' }] }],
        });
        await other.close();
      });
    } else {
      test('an unknown tag or an unreadable real throws', () => {
        const built = IncludeStatement.build({
          engine,
          connector: opened.db,
          tableKey: 'shop',
          config: { columns: {}, with: { labels: { columns: { name: true } } } },
        });
        const [labels] = built.fields;

        const decode = ({ value }: { value: string }) => {
          return () => {
            return labels.decoder.mapFromDriverValue(JSON.stringify([[value]]));
          };
        };

        expect(decode({ value: 'qabc' })).toThrow('[IncludeStatement]');
        expect(decode({ value: '' })).toThrow('[IncludeStatement]');
        expect(decode({ value: 'rfoo' })).toThrow('[IncludeStatement]');
        expect(decode({ value: 'r' })).toThrow('[IncludeStatement]');
        expect(decode({ value: 'rInf' })()).toEqual([{ name: Infinity }]);
      });
    }

    const ordered = ({ table, order }: { table: any; order: string[] }) => {
      return dialect.toOrderBy({ tableName: 'any', schema: table, order });
    };

    const ids = ({ rows }: { rows: any[] }) => {
      return rows.map((row) => {
        return row.id;
      });
    };

    const items = (config: TConfig) => {
      return {
        columns: { id: true },
        where: eq(shop.id, 1),
        with: { items: { columns: { id: true }, ...config } },
      };
    };

    const outer = /"__ignis_o\d+_\d+"/;

    for (const order of [
      ['rank ASC'],
      ['rank DESC'],
      ['name ASC'],
      ['name DESC'],
      ['rank DESC', 'name ASC'],
    ]) {
      test(`IGNIS order ${order.join(', ')}: the rows of a plain read, ordered outside too`, async () => {
        const config = {
          columns: { id: true },
          orderBy: ordered({ table: item, order }),
          limit: 4,
          with: { shop: { columns: { id: true } } },
        };
        const result7 = await read({ tableKey: 'item', config });
        const plainRows = await plainTree({ db: opened.db, tableKey: 'item', config });
        expect(ids({ rows: result7 })).toEqual(ids({ rows: plainRows }));
        const parts = { columns: { id: true }, orderBy: ordered({ table: part, order }) };
        const nested = items({ orderBy: ordered({ table: item, order }), with: { parts } });
        const result8 = await read({ tableKey: 'shop', config: nested });
        const result13 = await plainTree({ db: opened.db, tableKey: 'shop', config: nested });
        expectExact({ actual: result8, expected: result13 });
        expect(textOf({ tableKey: 'item', config })).toMatch(
          /order by "__ignis_a0"\."__ignis_o0_0" (asc|desc)/,
        );
        expect(textOf({ tableKey: 'shop', config: nested })).toMatch(
          /order by "__ignis_a1"\."__ignis_o1_0" (asc|desc)/,
        );
        expect(textOf({ tableKey: 'shop', config: nested })).toMatch(
          /order by "__ignis_a2"\."__ignis_o2_0" (asc|desc)/,
        );
      });
    }

    if (!isPg) {
      test('a numbered list is sorted by its number, whatever order the rows arrive in', () => {
        const built = IncludeStatement.build({
          engine,
          connector: opened.db,
          tableKey: 'shop',
          config: items({
            columns: { id: true },
            orderBy: ordered({ table: item, order: ['name ASC'] }),
          }),
        });
        const decoder: any = built.fields.find(({ property }) => {
          return property === 'items';
        })?.decoder;
        const arrived = JSON.stringify([
          [3, 14],
          [1, 13],
          [2, 11],
        ]);
        expect(decoder.mapFromDriverValue(arrived)).toEqual([{ id: 13 }, { id: 11 }, { id: 14 }]);
        expect(() => {
          return decoder.mapFromDriverValue(JSON.stringify([14]));
        }).toThrow('with its number');
      });

      test('ascending, descending, nulls and NOCASE two levels down, by hand', async () => {
        const partIds = async ({ order }: { order: string[] }) => {
          const parts = { columns: { id: true }, orderBy: ordered({ table: part, order }) };
          const config = items({
            orderBy: ordered({ table: item, order: ['id ASC'] }),
            limit: 1,
            with: { parts },
          });
          const [row] = await read({ tableKey: 'shop', config });

          return ids({ rows: row.items[0].parts });
        };

        const result9 = await partIds({ order: ['rank ASC'] });
        expect(result9).toEqual([112, 113, 111, 114]);
        const result10 = await partIds({ order: ['rank DESC'] });
        expect(result10).toEqual([111, 114, 113, 112]);
        const result11 = await partIds({ order: ['name ASC'] });
        expect(result11).toEqual([112, 114, 111, 113]);
      });
    }

    test('the outer order of the root and of a relation, in the direction asked', () => {
      expect(
        textOf({
          tableKey: 'item',
          config: { orderBy: ordered({ table: item, order: ['rank DESC'] }) },
        }),
      ).toMatch(/order by "__ignis_a0"\."__ignis_o0_0" desc, "__ignis_a0"\."__ignis_o0_1" asc$/);
      const order = '"__ignis_a1"."__ignis_o1_0" asc, "__ignis_a1"."__ignis_o1_1" asc';
      expect(
        textOf({
          tableKey: 'shop',
          config: items({ orderBy: ordered({ table: item, order: ['name ASC'] }) }),
        }),
      ).toContain(
        // PostgreSQL, and SQLite where the order stays in the aggregate, keep the order in the level; otherwise the rows are numbered.
        isPg
          ? `as "__ignis_a1" order by ${order}`
          : context.isOrderInAggregate
            ? `order by ${order}) from (`
            : `row_number() over (order by ${order}) as "__ignis_r1" from (`,
      );
    });

    const unrecorded: Array<[string, () => unknown[]]> = [
      [
        'raw SQL',
        () => {
          return [sql`${item.rank} desc`, sql`${item.id} asc`];
        },
      ],
      [
        "the app's own asc()",
        () => {
          return [asc(item.id)];
        },
      ],
      [
        'a mixed list',
        () => {
          return [...ordered({ table: item, order: ['rank DESC'] }), sql`${item.name}`];
        },
      ],
    ];

    for (const [orderName, orderBy] of unrecorded) {
      test(`${orderName} adds no outer order and reads as a plain read does`, async () => {
        const config = items({ orderBy: orderBy() });
        expect(textOf({ tableKey: 'shop', config })).not.toMatch(outer);
        const result12 = await read({ tableKey: 'shop', config });
        const result14 = await plainTree({ db: opened.db, tableKey: 'shop', config });
        expectExact({ actual: result12, expected: result14 });
      });
    }

    test('a recorded column of another table object, of an alias or of another table adds no outer order', () => {
      const twin = tableOf('item', { id: integer('id').primaryKey(), rank: integer('rank') });

      const otherTables = [twin, core.alias(item, 'other'), label];

      for (const table of otherTables) {
        expect(
          textOf({ tableKey: 'item', config: { orderBy: ordered({ table, order: ['id ASC'] }) } }),
        ).not.toMatch(outer);
      }
    });

    test('a one relation gets no outer order', () => {
      const config = { with: { shop: { orderBy: ordered({ table: shop, order: ['name ASC'] }) } } };
      expect(textOf({ tableKey: 'item', config })).not.toMatch(outer);
    });

    test('one order node for each column and direction, as before', () => {
      const [first] = ordered({ table: item, order: ['id ASC'] });
      expect(ordered({ table: item, order: ['id ASC'] })[0]).toBe(first);
    });
  });
};
