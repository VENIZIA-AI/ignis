import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import { IncludeStatement } from '#src/relational/core/query/include-statement';
import {
  expectExact,
  expectRefusedUnsent,
  plainOf,
  selectOf,
  toolsOf,
  type IIncludeContext,
  type TConfig,
} from './include-statement-harness.ts';

/** Every refusal not covered elsewhere, with no SQL sent, and reads under casing and a PostgreSQL schema. */
export const defineIncludeRefusalCases = (context: IIncludeContext) => {
  const { engine, isPg, core, tableOf } = toolsOf({ context });
  const plainTree = plainOf({ context });
  const { asc, relations, sql }: Record<string, any> = drizzle;
  const { integer, text } = core;
  const shop = tableOf('shop', { id: integer('id').primaryKey(), name: text('name') });
  const item = tableOf('item', { id: integer('id').primaryKey(), up: integer('up') });
  const aliased = core.alias(item, 'other');
  const itemTwin = tableOf('item', { id: integer('id').primaryKey(), up: integer('up') });
  // 101 columns: one more than a level below the root may hold.
  const wideNames = Array.from({ length: 100 }, (_, at) => {
    return `c${at}`;
  });
  const wide = tableOf('wide', {
    id: integer('id').primaryKey(),
    ...Object.fromEntries(
      wideNames.map((value) => {
        return [value, integer(value)];
      }),
    ),
  });
  const stranger = tableOf('item', { id: integer('id').primaryKey(), up: integer('up') });
  const schema = {
    shop,
    first: item,
    item: itemTwin,
    aliased,
    wide,
    odd: tableOf('odd', { id: integer('id').primaryKey() }),
    shopRelations: relations(shop, ({ one, many }: any) => {
      return {
        declared: one(item, { fields: [shop.id], references: [item.id] }),
        wide: one(wide, { fields: [shop.id], references: [wide.id] }),
        wides: many(wide),
        many: many(itemTwin),
      };
    }),
    wideRelations: relations(wide, ({ one }: any) => {
      return {
        owner: one(shop, { fields: [wide.c1], references: [shop.id] }),
      };
    }),
    itemRelations: relations(itemTwin, ({ one }: any) => {
      return {
        shop: one(shop, { fields: [itemTwin.up], references: [shop.id] }),
      };
    }),
  };
  const strangerSchema = {
    shop,
    item,
    shopRelations: relations(shop, ({ one }: any) => {
      return {
        borrowed: one(item, { fields: [stranger.id], references: [item.id] }),
        lent: one(item, { fields: [shop.id], references: [stranger.id] }),
      };
    }),
  };
  const setup = `create table shop (id integer primary key, name text); insert into shop values (1, 's1');
    create table item (id integer primary key, up integer); insert into item values (1, 1);
    create table odd (id integer primary key);
    create table wide (id integer primary key, ${wideNames
      .map((value) => {
        return `${value} integer`;
      })
      .join(', ')});
    insert into wide values (1, ${wideNames
      .map((_, at) => {
        return at;
      })
      .join(', ')}), (2, ${wideNames
      .map((_, at) => {
        return at + (at === 1 ? 0 : 100);
      })
      .join(', ')});`;
  const itself: TConfig = { with: {} };
  itself.with.many = { with: { shop: itself } };

  const refusals: Array<[string, string, TConfig, string]> = [
    ['a level that is no object', 'shop', { with: { many: 5 } }, 'must be an object that does not'],
    ['a config that contains itself', 'shop', itself, 'must be an object that does not'],
    ['an alias table', 'aliased', {}, 'is an alias'],
    ['a where that is not SQL', 'shop', { where: 'id = 1' }, "'where' must be SQL"],
    ['an order that is not SQL', 'shop', { orderBy: ['id'] }, "'orderBy' must hold SQL"],
    ['a with that is no object', 'shop', { with: 5 }, "'with' must be an object"],
    ['columns that are no object', 'shop', { columns: 'id' }, "'columns' must be an object"],
    ['an unknown relation', 'shop', { with: { nothing: true } }, 'is not a relation of'],
    ['an empty selection', 'shop', { columns: {} }, 'No fields selected'],
    ['an unknown table', 'nothing', {}, 'No table is registered'],
    ['101 columns below the root', 'shop', { with: { wide: true } }, 'More than 100'],
    [
      'a relation to a table declared twice, with nothing below it',
      'shop',
      { with: { declared: true } },
      'declared more than once',
    ],
    [
      'a relation asked through a table declared twice',
      'shop',
      { with: { declared: { with: { shop: true } } } },
      'declared more than once',
    ],
  ];

  describe(`include statement refusals [${context.target}]`, () => {
    let opened: Awaited<ReturnType<IIncludeContext['open']>>;
    beforeAll(async () => {
      const result = await context.open({ schema, setup });
      opened = result;
    });
    afterAll(async () => {
      await opened.close();
    });

    const refused = (opts: { db: any; tableKey: string; config: TConfig; message: string }) => {
      return expectRefusedUnsent({ context, ...opts });
    };

    test('the statement counter sees a read', async () => {
      const prepared = spyOn(opened.db.session, 'prepareQuery');
      await selectOf({ context, db: opened.db, tableKey: 'shop', config: {} });
      expect(prepared).toHaveBeenCalledTimes(1);
      prepared.mockRestore();
    });

    for (const [title, tableKey, config, message] of refusals) {
      test(`refuses ${title}`, () => {
        return refused({ db: opened.db, tableKey, config, message });
      });
    }

    for (const [side, relationName] of [
      ['parent', 'borrowed'],
      ['child', 'lent'],
    ]) {
      test(`refuses a ${side} key from another table object`, async () => {
        const other = await context.open({ schema: strangerSchema, setup });
        const config = { with: { [relationName]: true } };
        const message = 'belong to another table object';
        refused({ db: other.db, tableKey: 'shop', config, message });
        await other.close();
      });
    }

    test('allows exactly 100 columns and relations below the root', async () => {
      const config = { with: { wide: { columns: { c99: false } } } };
      const rows = await selectOf({ context, db: opened.db, tableKey: 'shop', config });
      expect(Object.keys(rows[0].wide)).toHaveLength(100);
      const result7 = await plainTree({ db: opened.db, tableKey: 'shop', config });
      expectExact({
        actual: rows,
        expected: result7,
      });
    });

    test('a numbered many level of exactly 100 columns reads as a plain read does', async () => {
      const config = { with: { wides: { columns: { c99: false }, orderBy: [asc(wide.id)] } } };
      const rows = await selectOf({ context, db: opened.db, tableKey: 'shop', config });
      expect(rows[0].wides).toHaveLength(2);
      expect(Object.keys(rows[0].wides[0])).toHaveLength(100);
      const result8 = await plainTree({ db: opened.db, tableKey: 'shop', config });
      expectExact({ actual: rows, expected: result8 });
    });

    test('allows more than 100 columns at the root', async () => {
      const config = { orderBy: [asc(wide.id)] };
      const rows = await selectOf({ context, db: opened.db, tableKey: 'wide', config });
      expect(Object.keys(rows[0])).toHaveLength(101);
      const result2 = await plainTree({ db: opened.db, tableKey: 'wide', config });
      expectExact({
        actual: rows,
        expected: result2,
      });
    });

    test('refuses a relation or a row that is not an array', () => {
      const config = { columns: {}, with: { many: { columns: { id: true } } } };
      const built = IncludeStatement.build({
        engine,
        connector: opened.db,
        tableKey: 'shop',
        config,
      });
      const [rows] = built.fields;
      expect(() => {
        return rows.decoder.mapFromDriverValue('{}');
      }).toThrow('did not come back as an array');
      expect(() => {
        return rows.decoder.mapFromDriverValue('[5]');
      }).toThrow('A row did not come back');
    });

    test('refuses a one relation, or a nested relation, of the wrong shape', () => {
      const decoderOf = ({ config }: { config: TConfig }) => {
        const built = IncludeStatement.build({
          engine,
          connector: opened.db,
          tableKey: 'shop',
          config: { columns: {}, ...config },
        });
        const [field] = built.fields;

        return ({ value }: { value: string }) => {
          return () => {
            return field.decoder.mapFromDriverValue(value);
          };
        };
      };

      const ids = { columns: { id: true } };
      const one = decoderOf({ config: { with: { wide: ids } } });

      for (const value of ['5', '{}']) {
        expect(one({ value })).toThrow('A row did not come back');
      }

      const back = { ...ids, with: { many: ids } };
      const nested = decoderOf({ config: { with: { many: { ...ids, with: { shop: back } } } } });
      expect(nested({ value: '[[1, 5]]' })).toThrow('A row did not come back');
      expect(nested({ value: '[[1, [1, 5]]]' })).toThrow('did not come back as an array');
    });

    test('reads a schema with casing as plain selects do', async () => {
      const casingShop = tableOf('casing_shop', { id: integer().primaryKey(), shopName: text() });
      const casingItem = tableOf('casing_item', {
        id: integer().primaryKey(),
        upShop: integer(),
        itemRank: integer(),
      });
      const other = await context.open({
        casing: 'snake_case',
        schema: {
          casingShop,
          casingItem,
          casingShopRelations: relations(casingShop, ({ many }: any) => {
            return {
              list: many(casingItem),
            };
          }),
          casingItemRelations: relations(casingItem, ({ one }: any) => {
            return {
              owner: one(casingShop, { fields: [casingItem.upShop], references: [casingShop.id] }),
            };
          }),
        },
        setup: `create table casing_shop (id integer primary key, shop_name text); insert into casing_shop values (1, 'a'), (2, 'b');
          create table casing_item (id integer primary key, up_shop integer, item_rank integer); insert into casing_item values (11, 1, 2), (12, 1, 1), (21, 2, 1);`,
      });
      const config = {
        orderBy: [asc(casingShop.id)],
        with: {
          list: { orderBy: [asc(casingItem.itemRank), asc(casingItem.id)], with: { owner: true } },
        },
      };
      const result3 = await selectOf({ context, db: other.db, tableKey: 'casingShop', config });
      const result5 = await plainTree({ db: other.db, tableKey: 'casingShop', config });
      expectExact({
        actual: result3,
        expected: result5,
      });
      await other.close();
    });

    if (isPg) {
      test('reads tables of a PostgreSQL schema as plain selects do', async () => {
        const inventory = core.pgSchema('inventory');
        const crate = inventory.table('crate', {
          id: integer('id').primaryKey(),
          name: text('name'),
        });
        const piece = inventory.table('piece', {
          id: integer('id').primaryKey(),
          up: integer('up'),
        });
        const other = await context.open({
          schema: {
            crate,
            piece,
            crateRelations: relations(crate, ({ many }: any) => {
              return { pieces: many(piece) };
            }),
            pieceRelations: relations(piece, ({ one }: any) => {
              return {
                crate: one(crate, { fields: [piece.up], references: [crate.id] }),
              };
            }),
          },
          setup: `create schema inventory; create table inventory.crate (id integer primary key, name text); insert into inventory.crate values (1, 'a'), (2, 'b');
            create table inventory.piece (id integer primary key, up integer); insert into inventory.piece values (11, 1), (21, 2);`,
        });
        const config = {
          orderBy: [asc(crate.id)],
          where: sql`${crate.id} > 0`,
          with: { pieces: { orderBy: [asc(piece.id)], with: { crate: true } } },
        };
        const result4 = await selectOf({ context, db: other.db, tableKey: 'crate', config });
        const result6 = await plainTree({ db: other.db, tableKey: 'crate', config });
        expectExact({
          actual: result4,
          expected: result6,
        });
        await other.close();
      });
    }
  });
};
