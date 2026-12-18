import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { SqliteQueryDialect } from '#src/relational/sqlite/query/dialect';
import {
  databaseError,
  expectBothFail,
  expectExact,
  plainOf,
  selectOf,
  shape,
  toolsOf,
  type IIncludeContext,
  type TConfig,
} from './include-statement-harness.ts';

interface ILink {
  fields: unknown[];
  references: unknown[];
  relationName?: string;
}

/** Names and rows of the include statement: every case compares hand-worked ids and plain Core selects of each level. */
export const defineIncludeRowCases = (context: IIncludeContext) => {
  const { isPg, core, tableOf } = toolsOf({ context });
  const plainTree = plainOf({ context });
  const { and, asc, desc, eq, inArray, lte, relations, sql }: Record<string, any> = drizzle;
  const { integer, text } = core;
  describe(`include statement rows [${context.target}]`, () => {
    let opened: Awaited<ReturnType<IIncludeContext['open']>>;
    // x, y, z, rank, name for each digit. `x in (1, 2)`: digits 1 and 3. `z = 1 and x = y`: digits 2 and 3.
    const DATA: Record<number, string> = {
      1: "1,9,0,2,'b'",
      2: "3,3,1,4,'a'",
      3: "2,2,1,1,'d'",
      4: "4,0,0,3,'c'",
    };
    const INSERT_ORDER = [4, 1, 2, 3];
    const SHOP_KEYS: Record<number, string> = { 1: '7,1', 2: '7,2', 3: 'null,1', 4: '8,null' };
    const itemIds = [1, 2, 3].flatMap((shopId) => {
      return INSERT_ORDER.map((digit) => {
        return shopId * 10 + digit;
      });
    });
    const partIds = itemIds.flatMap((itemId) => {
      return INSERT_ORDER.map((digit) => {
        return itemId * 10 + digit;
      });
    });

    const childRows = ({ ids, extra = '' }: { ids: number[]; extra?: string }) => {
      return ids.map((id) => {
        return `(${id},${Math.floor(id / 10)},${DATA[id % 10]}${extra})`;
      });
    };

    const range = ({ from, count }: { from: number; count: number }) => {
      return Array.from({ length: count }, (_, at) => {
        return from + at;
      });
    };

    const rankOf = ({ id }: { id: number }) => {
      return (id * 37) % 101;
    };

    // 120 roots; roots 1 to 3 have 60 children each, and the first two children of each have 60 children each.
    const tree = [
      ...range({ from: 1, count: 120 }),
      ...[1, 2, 3].flatMap((root) => {
        return [
          ...range({ from: root * 1000 + 1, count: 60 }),
          ...[1, 2].flatMap((child) => {
            return range({ from: (root * 1000 + child) * 1000 + 1, count: 60 });
          }),
        ];
      }),
    ];
    const treeRows = tree.map((id) => {
      return `(${id},${id > 1000 ? Math.floor(id / 1000) : 'null'},${rankOf({ id })})`;
    });
    const setup: string[] = [];

    /** A Drizzle table with an `id`, created from its columns with these rows. `type` replaces the SQL type of column `k`; `loose` has no index. */
    const make = (opts: { name: string; columns: object; rows: string[]; type?: string }) => {
      const { name, columns, rows, type } = opts;
      const table = tableOf(name, { id: integer('id').notNull(), ...columns });
      const types = Object.values(drizzle.getTableColumns(table)).map((column: any) => {
        return `${column.name} ${(column.name === 'k' && type) || column.getSQLType()}`;
      });
      setup.push(
        `create table ${name} (${types}); insert into ${name} values ${rows}; ${name === 'loose' ? '' : `create unique index ${name}_id on ${name} (id);`}`,
      );

      return table;
    };

    const family = () => {
      return {
        up: integer('up'),
        x: integer('x'),
        y: integer('y'),
        z: integer('z'),
        rank: integer('rank'),
        name: text('name'),
      };
    };

    const shop = make({
      name: 'shop',
      columns: { ...family(), town: text('town'), code: integer('code'), grp: integer('grp') },
      rows: INSERT_ORDER.map((id) => {
        return `(${id},null,${DATA[id]},'t',${SHOP_KEYS[id]})`;
      }),
    });
    const itemLite = tableOf('item', {
      id: integer('id').notNull(),
      up: integer('up'),
      title: text('name'),
    });
    const item = make({
      name: 'item',
      columns: { ...family(), mark: text('mark') },
      rows: childRows({ ids: itemIds, extra: ",'m'" }),
    });
    const part = make({ name: 'part', columns: family(), rows: childRows({ ids: partIds }) });
    const other = make({
      name: 'other',
      columns: family(),
      rows: ["(1,null,0,1,1,0,'o'),(2,null,0,2,1,0,'o'),(3,null,0,3,0,0,'o')"],
    });
    const badge = make({
      name: 'badge',
      columns: family(),
      rows: ["(1,1,null,0,0,1,'a'),(2,1,5,0,0,2,'b'),(3,1,6,0,0,3,'c'),(4,2,null,0,0,1,'d')"],
    });
    const flip = make({
      name: 'flip',
      columns: { up: integer('up'), a: integer('b'), b: integer('a') },
      rows: ['(1,1,2,1),(2,1,1,2)'],
    }); // SQL column a is 1, 2.
    const note = make({
      name: 'note',
      columns: { name: text('name'), code: integer('code'), grp: integer('grp') },
      rows: ["(1,'n1',7,1),(2,'n2',7,2),(3,'n3',null,1),(4,'n4',8,null)"],
    });
    const [node, loose] = ['node', 'loose'].map((name) => {
      return make({ name, columns: { up: integer('up'), rank: integer('rank') }, rows: treeRows });
    });
    const norow = tableOf('norow', { id: integer('id').primaryKey(), up: integer('up') });
    setup.push(
      `create index node_up on node (up, id); create table norow (id integer primary key, up integer)${isPg ? '' : ' without rowid'}; insert into norow values (1,1);`,
    );
    const keyA = make({
      name: 'key_a',
      columns: { k: text('k') },
      rows: [isPg ? "(1,'ab'),(2,'cd')" : "(1,'a'),(2,'A')"],
      type: isPg ? 'char(4)' : 'text',
    });
    const keyB = make({
      name: 'key_b',
      columns: { k: text('k') },
      rows: [isPg ? "(1,'ab'),(2,'ab  ')" : "(1,'A'),(2,'a')"],
      type: isPg ? 'text' : 'text collate nocase',
    });
    const keyC = make({
      name: 'key_c',
      columns: { k: text('k') },
      rows: ['(1,7),(2,8)'],
      type: isPg ? 'text collate "C"' : 'integer',
    });
    const keyD = make({
      name: 'key_d',
      columns: { k: text('k') },
      rows: ["(1,'07'),(2,'7'),(3,'x')"],
      type: isPg ? 'text collate "POSIX"' : 'text',
    });

    const link = ({ fields, references, relationName }: ILink) => {
      return {
        fields,
        references,
        relationName,
      };
    };

    const up = ({ table }: { table: any }) => {
      return relations(table, ({ one }: any) => {
        return {
          shop: one(shop, link({ fields: [table.up], references: [shop.id] })),
        };
      });
    };

    const selfRelations = ({ table }: { table: any }) => {
      return relations(table, ({ one, many }: any) => {
        return {
          parent: one(
            table,
            link({ fields: [table.up], references: [table.id], relationName: 'tree' }),
          ),
          children: many(table, { relationName: 'tree' }),
        };
      });
    };

    const listOf = ({ from, to }: { from: any; to: any }) => {
      return relations(from, ({ many }: any) => {
        return { list: many(to) };
      });
    };

    const firstOf = (opts: { from: any; to: any; rest?: (helpers: { one: any }) => object }) => {
      const {
        from,
        to,
        rest = () => {
          return {};
        },
      } = opts;

      return relations(from, ({ one }: any) => {
        return {
          first: one(to, link({ fields: [from.k], references: [to.k] })),
          ...rest({ one }),
        };
      });
    };

    // `item` is declared twice. The second declaration is the one in `tableNamesMap`, and every relation uses it.
    const schema = {
      shop,
      itemLite,
      item,
      part,
      other,
      badge,
      flip,
      note,
      node,
      loose,
      norow,
      keyA,
      keyB,
      keyC,
      keyD,
      fromA: listOf({ from: keyA, to: keyB }),
      toB: firstOf({ from: keyB, to: keyA }),
      fromC: listOf({ from: keyC, to: keyD }),
      toD: firstOf({
        from: keyD,
        to: keyC,
        rest: ({ one }) => {
          return {
            numberShop: one(
              shop,
              link({ fields: [keyD.k], references: [shop.code], relationName: 'number' }),
            ),
          };
        },
      }),
      shopRelations: relations(shop, ({ one, many }: any) => {
        return {
          items: many(item),
          badge: one(badge),
          flips: many(flip),
          bare: many(norow),
          notes: many(note, { relationName: 'code' }),
          both: many(note, { relationName: 'both' }),
          numbered: many(keyD, { relationName: 'number' }),
        };
      }),
      itemRelations: relations(item, ({ one, many }: any) => {
        return {
          shop: one(shop, link({ fields: [item.up], references: [shop.id] })),
          parts: many(part),
        };
      }),
      partRelations: relations(part, ({ one }: any) => {
        return {
          item: one(item, link({ fields: [part.up], references: [item.id] })),
        };
      }),
      noteRelations: relations(note, ({ one }: any) => {
        return {
          byCode: one(
            shop,
            link({ fields: [note.code], references: [shop.code], relationName: 'code' }),
          ),
          byBoth: one(
            shop,
            link({
              fields: [note.code, note.grp],
              references: [shop.code, shop.grp],
              relationName: 'both',
            }),
          ),
        };
      }),
      badgeRelations: up({ table: badge }),
      flipRelations: up({ table: flip }),
      norowRelations: up({ table: norow }),
      nodeRelations: selfRelations({ table: node }),
      looseRelations: selfRelations({ table: loose }),
    };
    beforeAll(async () => {
      const result = await context.open({ schema, setup: setup.join('\n') });
      opened = result;
    });
    afterAll(async () => {
      await opened.close();
    });

    const failing = (opts: {
      id: string;
      tableKey: string;
      config: TConfig;
      cause: { code: string } | { message: string };
    }) => {
      return test(`${opts.id} fails as a plain read does`, () => {
        return expectBothFail({
          cause: opts.cause,
          plain: () => {
            return plainTree({ db: opened.db, tableKey: opts.tableKey, config: opts.config });
          },
          tested: async () => {
            return selectOf({
              context,
              db: opened.db,
              tableKey: opts.tableKey,
              config: opts.config,
            });
          },
        });
      });
    };

    const byId = ({ table }: { table: any }) => {
      return [asc(table.id)];
    };

    const byRank = ({ table }: { table: any }) => {
      return [desc(table.rank), asc(table.id)];
    };

    /** Puts one level's config at the root (0), in the children (1) or in the grandchildren (2). */
    const atLevel = (opts: {
      level: number;
      build: (opts: { table: any }) => TConfig;
    }): TConfig => {
      const { level, build } = opts;

      if (level === 0) {
        return build({ table: shop });
      }

      if (level === 1) {
        return {
          where: lte(shop.id, 2),
          orderBy: byId({ table: shop }),
          with: { items: build({ table: item }) },
        };
      }

      return {
        where: eq(shop.id, 1),
        with: {
          items: {
            where: lte(item.id, 12),
            orderBy: byId({ table: item }),
            with: { parts: build({ table: part }) },
          },
        },
      };
    };

    /** The ids of `atLevel` when every parent has the rows with these digits, in this order. */
    const place = ({ level, digits }: { level: number; digits: string }) => {
      const under = ({ prefix }: { prefix: string }) => {
        return [...digits]
          .map((digit) => {
            return prefix + digit;
          })
          .join(' ');
      };

      return [
        under({ prefix: '' }),
        `1[${under({ prefix: '1' })}] 2[${under({ prefix: '2' })}]`,
        `1[11[${under({ prefix: '11' })}] 12[${under({ prefix: '12' })}]]`,
      ][level];
    };

    const run = (one: any) => {
      return test(one.id, async () => {
        const {
          tableKey = 'shop',
          config,
          ids,
          view = ({ rows }: { rows: any[] }) => {
            return rows;
          },
        } = one;

        const plain = async () => {
          const rows = await plainTree({
            db: opened.db,
            tableKey,
            config,
            lineBreak: one.lineBreak,
          });

          return view({ rows });
        };

        const query = selectOf({ context, db: opened.db, tableKey, config });

        // A statement of ordered levels repeats each order outside it, inside the aggregate on SQLite.
        for (let depth = 0; depth < (one.orderedLevels ?? 0); depth += 1) {
          expect(query.toSQL().sql).toContain(
            `order by "__ignis_a${depth}"."__ignis_o${depth}_0" desc`,
          );
        }

        if (context.target === 'libsql' && (one.orderedLevels ?? 0) > 0) {
          // The numbered form is the default; the order stays inside the aggregate only when the server reads it.
          expect(query.toSQL().sql.includes('row_number')).toBe(!context.isOrderInAggregate);
        }

        const answered = await query;
        const tested = view({ rows: answered });
        const expected = await plain();
        expect(shape({ rows: expected, config })).toBe(ids);
        expect(shape({ rows: tested, config })).toBe(ids);
        expectExact({ actual: tested, expected });
      });
    };

    const LEVELS = [0, 1, 2];

    // Subqueries on another table with the same column names.
    const condition = ({
      table,
      source,
      op,
      form,
    }: {
      table: any;
      source: any;
      op: string;
      form: string;
    }) => {
      const written = ({ column }: { column: any }) => {
        return form === 'template'
          ? column
          : sql.raw(`"${drizzle.getTableName(column.table)}"."${column.name}"`);
      };

      const [x, y, z] = [table.x, source.y, source.z].map((column) => {
        return written({ column });
      });
      const start = sql.raw(op);

      return op.endsWith('in')
        ? sql`${x} ${start} (select ${y} from ${source.table} where ${z} = 1)`
        : sql`${start} (select 1 from ${source.table} where ${y} = ${x} and ${z} = 1)`;
    };

    for (const level of LEVELS) {
      for (const op of ['in', 'not in', 'exists', 'not exists']) {
        for (const form of ['template', 'raw']) {
          const source = { table: other, y: other.y, z: other.z };

          const asked = ({ table }: { table: any }) => {
            return {
              where: condition({ table, source, op, form }),
              orderBy: byRank({ table }),
            };
          };

          run({
            id: `sub.${level}.${op}.${form}.other`,
            config: atLevel({ level, build: asked }),
            ids: place({ level, digits: op.startsWith('not') ? '24' : '13' }),
          });
        }
      }
    }

    // What holds at every level: subqueries on the same table, order, limit and offset, `or` and a trailing comment.
    for (const level of LEVELS) {
      const cases: Array<[string, (opts: { table: any }) => TConfig, string]> = [
        [
          'same.unaliased',
          ({ table: t }) => {
            return {
              where: sql`${t.rank} in (select ${t.x} from ${t} where ${t.z} = 1)`,
            };
          },
          '41',
        ],
        [
          'same.aliased',
          ({ table: t }) => {
            const twin = core.alias(t, 'twin');

            return {
              where: sql`exists (select 1 from ${t} "twin" where ${twin.id} = ${t.id} - 2 and ${twin.z} = 1)`,
            };
          },
          '4',
        ],
        [
          'order.name',
          ({ table: t }) => {
            return { orderBy: [desc(t.name), asc(t.id)] };
          },
          '3412',
        ],
        [
          'order.rank',
          ({ table: t }) => {
            return { orderBy: [asc(t.rank), asc(t.id)] };
          },
          '3142',
        ],
        [
          'page',
          () => {
            return { limit: 2, offset: 1 };
          },
          '41',
        ],
        [
          'limit0',
          () => {
            return { limit: 0 };
          },
          '',
        ],
      ];

      for (const [id, rest, digits] of cases) {
        const full = ({ build }: { build: (opts: { table: any }) => TConfig }) => {
          return atLevel({
            level,
            build: ({ table }) => {
              return { orderBy: byRank({ table }), ...build({ table }) };
            },
          });
        };

        run({
          id: `${id}.${level}`,
          config: full({ build: rest }),
          ids: place({ level, digits }),
        });
      }

      const either = ({ table }: { table: any }) => {
        return sql`${table.rank} = 1 or ${table.rank} = 2`;
      };

      run({
        id: `or.${level}`,
        config: atLevel({
          level,
          build: ({ table: t }: { table: any }) => {
            return {
              where: either({ table: t }),
              orderBy: byRank({ table: t }),
            };
          },
        }),
        ids: place({ level, digits: '13' }),
      });
      // Only here the plain condition is `(condition\n)`: without the line break, the comment swallows the rest of its line.
      run({
        id: `comment.${level}`,
        lineBreak: true,
        config: atLevel({
          level,
          build: ({ table: t }: { table: any }) => {
            return {
              where: sql`${either({ table: t })} -- note`,
              orderBy: byRank({ table: t }),
              limit: 1,
            };
          },
        }),
        ids: place({ level, digits: '1' }),
      });
    }

    // Order with many rows at three levels, worked out from the seed: with an index on (up, id), and with no index.
    const treeIds = (opts: { up?: number; depth: number; page: [number, number] }): string => {
      const { up: parent, depth, page } = opts;
      const ids = tree
        .filter((id) => {
          return parent ? Math.floor(id / 1000) === parent : id < 1000;
        })
        .sort((a, b) => {
          return rankOf({ id: b }) - rankOf({ id: a }) || a - b;
        })
        .slice(...page);

      return ids
        .map((id) => {
          return depth === 2 ? `${id}` : `${id}[${treeIds({ ...opts, up: id, depth: depth + 1 })}]`;
        })
        .join(' ');
    };

    const dialect = isPg ? new PostgresQueryDialect() : new SqliteQueryDialect();

    const namedTables = Object.entries({ node, loose });

    for (const [tableKey, table] of namedTables) {
      for (const paging of [{}, { limit: 40, offset: 5 }]) {
        const page: [number, number] = 'limit' in paging ? [5, 45] : [0, 1000];
        const order = ['rank DESC', 'id ASC'];
        const orderBy = dialect.toOrderBy({ tableName: tableKey, schema: table, order });

        const treeOf = ({ depth }: { depth: number }): TConfig => {
          return {
            orderBy,
            ...paging,
            ...(depth === 0 && { where: sql`${table.up} is null` }),
            ...(depth < 2 && { with: { children: treeOf({ depth: depth + 1 }) } }),
          };
        };

        run({
          id: `many.${tableKey}.${page}`,
          tableKey,
          config: treeOf({ depth: 0 }),
          ids: treeIds({ depth: 0, page }),
          orderedLevels: 3,
        });
      }
    }

    /** The two rows of each `z` tie, so each half is sorted by id on its own: a wrong `z` order still shows. */
    const settle = ({ rows }: { rows: any[] }) => {
      return [rows.slice(0, 2), rows.slice(2)].flatMap((half) => {
        return half.sort((a, b) => {
          return a.id - b.id;
        });
      });
    };

    const tied = ({ direction }: { direction: any }) => {
      return atLevel({
        level: 1,
        build: ({ table: t }: { table: any }) => {
          return { orderBy: [direction(t.z)] };
        },
      });
    };

    run({
      id: 'ties',
      config: tied({ direction: desc }),
      ids: place({ level: 1, digits: '2314' }),
      view: ({ rows }: { rows: any[] }) => {
        return rows.map((row: any) => {
          return { ...row, items: settle({ rows: row.items }) };
        });
      },
    });

    // Names used by accident, other relations, keys and columns. Roots are in id order unless a case says otherwise.
    const root = (rest: TConfig): TConfig => {
      return { orderBy: byId({ table: shop }), ...rest };
    };

    const withBadge = ({ badge: asked }: { badge: TConfig }) => {
      return root({ with: { badge: asked } });
    };

    const noParts = { parts: { where: sql`1 = 0` } };

    const named = ({ orderBy }: { orderBy: unknown }) => {
      return atLevel({
        level: 1,
        build: () => {
          return { columns: { name: true, rank: true }, orderBy, with: noParts };
        },
      });
    };

    const treeLevel = ({ where, children }: { where: string; children?: TConfig }): TConfig => {
      return {
        where: sql.raw(where),
        orderBy: byId({ table: node }),
        ...(children && { with: { children } }),
      };
    };

    const inOther = ({ table }: { table: any }) => {
      return {
        where: condition({
          table,
          source: { table: other, y: other.y, z: other.z },
          op: 'in',
          form: 'template',
        }),
        orderBy: byRank({ table }),
      };
    };

    const outerSub = ({ table, outer, from }: { table: any; outer: any; from: any }) => {
      return {
        where: sql`${table.x} in (select ${from.rank} from ${outer} where ${from.z} = 1)`,
        orderBy: byRank({ table }),
      };
    };

    const noColumns = Object.fromEntries(
      Object.keys(drizzle.getTableColumns(shop)).map((key) => {
        return [key, false];
      }),
    );
    const others: Array<Parameters<typeof run>[0]> = [
      {
        id: 'sub.outer.1',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return outerSub({ table: t, outer: shop, from: shop });
          },
        }),
        ids: place({ level: 1, digits: '41' }),
      },
      {
        id: 'sub.outer.2',
        config: atLevel({
          level: 2,
          build: ({ table: t }: { table: any }) => {
            return outerSub({ table: t, outer: item, from: item });
          },
        }),
        ids: place({ level: 2, digits: '41' }),
      },
      {
        id: 'self.names',
        tableKey: 'node',
        ids: '1[1001[1001001 1001002] 1002[]]',
        config: treeLevel({
          where: '"node"."id" = 1',
          children: treeLevel({
            where: '"node"."up" = 1 and "node"."id" <= 1002',
            children: treeLevel({ where: '"node"."id" <= 1001002' }),
          }),
        }),
      },
      {
        id: 'cycle',
        ids: '1[13[null]] 2[23[2[22]]]',
        config: root({
          where: lte(shop.id, 2),
          with: {
            items: {
              where: eq(item.rank, 1),
              with: {
                shop: { where: eq(shop.id, 2), with: { items: { where: eq(item.rank, 4) } } },
              },
            },
          },
        }),
      },
      {
        id: 'system',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return {
              where: isPg ? sql`ctid = '(0,2)'` : sql`rowid = 2`,
              orderBy: byRank({ table: t }),
            };
          },
        }),
        ids: '1[11] 2[]',
      },
      {
        id: 'position',
        config: named({ orderBy: sql`2 desc` }),
        ids: '1[a[] c[] b[] d[]] 2[a[] c[] b[] d[]]',
      },
      {
        id: 'output.1',
        config: root({ where: eq(shop.id, 1), with: { flips: { orderBy: sql`"a"` } } }),
        ids: '1[1 2]',
      },
      {
        id: 'output.0',
        tableKey: 'flip',
        config: { orderBy: sql`"a"` },
        ids: '1 2',
      },
      {
        id: 'key.shared',
        config: root({
          columns: { id: true },
          with: { notes: { columns: { id: true }, orderBy: byId({ table: note }) } },
        }),
        ids: '1[1 2] 2[1 2] 3[] 4[4]',
      },
      {
        id: 'key.composite',
        config: root({
          columns: { id: true },
          with: { both: { columns: { name: true }, orderBy: byId({ table: note }) } },
        }),
        ids: '1[n1] 2[n2] 3[] 4[]',
      },
      {
        id: 'key.text.many',
        tableKey: 'keyA',
        config: {
          columns: { id: true },
          orderBy: byId({ table: keyA }),
          with: { list: { orderBy: byId({ table: keyB }) } },
        },
        ...(isPg ? { ids: '1[1] 2[]' } : { ids: '1[1 2] 2[1 2]' }),
      },
      {
        id: 'key.text.one',
        tableKey: 'keyB',
        config: {
          columns: { id: true },
          orderBy: byId({ table: keyB }),
          with: { first: { orderBy: byId({ table: keyA }) } },
        },
        ...(isPg ? { ids: '1[1] 2[null]' } : { ids: '1[2] 2[1]' }),
      },
      {
        id: 'one.offset',
        config: withBadge({ badge: { orderBy: byRank({ table: badge }), offset: 1, limit: 5 } }),
        ids: '1[2] 2[null] 3[null] 4[null]',
      },
      {
        id: 'one.limit0',
        config: withBadge({ badge: { orderBy: byRank({ table: badge }), limit: 0 } }),
        ids: '1[3] 2[4] 3[null] 4[null]',
      },
      {
        id: 'one.nulls',
        config: withBadge({
          badge: { columns: { x: true }, orderBy: [asc(badge.rank), asc(badge.id)] },
        }),
        ids: '1[-] 2[-] 3[null] 4[null]',
      },
      {
        id: 'one.owning',
        tableKey: 'item',
        config: {
          where: inArray(item.id, [11, 21]),
          orderBy: byId({ table: item }),
          with: { shop: { where: eq(shop.id, 2) } },
        },
        ids: '11[null] 21[2]',
      },
      {
        id: 'columns.listed',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return {
              ...inOther({ table: t }),
              columns: { rank: true, id: true, name: false },
            };
          },
        }),
        ids: place({ level: 1, digits: '13' }),
      },
      {
        id: 'columns.left',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return {
              ...inOther({ table: t }),
              columns: { up: false, x: false },
            };
          },
        }),
        ids: place({ level: 1, digits: '13' }),
      },
      {
        id: 'columns.none',
        config: {
          columns: {},
          where: eq(shop.id, 1),
          with: { items: inOther({ table: item }), badge: false },
        },
        ids: '-[11 13]',
      },
      {
        id: 'columns.allLeft',
        config: {
          columns: noColumns,
          where: eq(shop.id, 1),
          with: { items: inOther({ table: item }) },
        },
        ids: '-[11 13]',
      },
      {
        id: 'twice.root',
        tableKey: 'itemLite',
        config: { where: and(eq(itemLite.title, 'a'), eq(itemLite.up, 1)) },
        ids: '12',
      },
      {
        id: 'twice.sub',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return {
              where: sql`${t.name} in (select ${itemLite.title} from ${itemLite} where ${itemLite.id} = 12)`,
            };
          },
        }),
        ids: '1[12] 2[22]',
      },
    ];

    for (const one of others) {
      run(one);
    }

    // Both sides must fail: [id, level, config, PostgreSQL code, SQLite text].
    const fails: Array<[string, number, (opts: { table: any }) => TConfig, string, string]> = [
      [
        'bare.town',
        1,
        () => {
          return { where: sql`town is not null` };
        },
        '42703',
        'no such column: town',
      ],
      [
        'bare.town',
        2,
        () => {
          return { where: sql`town is not null` };
        },
        '42703',
        'no such column: town',
      ],
      [
        'bare.mark',
        2,
        () => {
          return { where: sql`mark is not null` };
        },
        '42703',
        'no such column: mark',
      ],
      [
        'raw.shop',
        1,
        () => {
          return { where: sql`"shop"."id" = 1` };
        },
        '42P01',
        'no such column: shop.id',
      ],
      [
        'raw.shop',
        2,
        () => {
          return { where: sql`"shop"."id" = 1` };
        },
        '42P01',
        'no such column: shop.id',
      ],
      [
        'raw.item',
        2,
        () => {
          return { where: sql`"item"."id" = 11` };
        },
        '42P01',
        'no such column: item.id',
      ],
      [
        'object.shop',
        1,
        () => {
          return { where: eq(shop.id, 1) };
        },
        '42P01',
        'no such column: shop.id',
      ],
      [
        'object.item',
        2,
        () => {
          return { where: eq(item.id, 11) };
        },
        '42P01',
        'no such column: item.id',
      ],
      [
        'order.shop',
        1,
        () => {
          return { orderBy: [asc(shop.id)] };
        },
        '42P01',
        'no such column: shop.id',
      ],
      [
        'row.shop',
        1,
        () => {
          return { where: sql`shop is not null` };
        },
        '42703',
        'no such column: shop',
      ],
      // This libsql build has no text fallback for a double-quoted unknown name, so the read fails.
      [
        'quoted.town',
        1,
        () => {
          return { where: sql`"town" = 'town'` };
        },
        '42703',
        'no such column: town',
      ],
    ];

    for (const [caseId, level, rest, code, message] of fails) {
      failing({
        id: `${caseId}.${level}`,
        tableKey: 'shop',
        config: atLevel({ level, build: rest }),
        cause: isPg ? { code } : { message },
      });
    }

    // A plain read refuses this order position; the include selects more columns, so the position exists.
    test('position3.1 answers where a plain read refuses', async () => {
      const config = atLevel({
        level: 1,
        build: () => {
          return {
            columns: { name: true, rank: true },
            orderBy: sql`3`,
            with: noParts,
          };
        },
      });
      const failure = await captureRejection(() => {
        return plainTree({ db: opened.db, tableKey: 'shop', config });
      });
      const cause = databaseError({ error: failure });

      if (isPg) {
        expect(cause?.code).toBe('42P10');
      } else {
        expect(cause?.message).toContain('ORDER BY term out of range');
      }

      const result5 = await selectOf({ context, db: opened.db, tableKey: 'shop', config });
      expect(result5).toHaveLength(2);
    });

    const noLimit = ({ table: t }: { table: any }) => {
      return {
        orderBy: byRank({ table: t }),
        offset: 1,
      };
    };

    if (isPg) {
      run({
        id: 'row.own',
        config: atLevel({
          level: 1,
          build: ({ table: t }: { table: any }) => {
            return {
              where: sql`"item"::text like '(11,%'`,
              orderBy: byRank({ table: t }),
            };
          },
        }),
        ids: '1[11] 2[]',
      });

      for (const level of LEVELS) {
        run({
          id: `offset.${level}`,
          config: atLevel({ level, build: noLimit }),
          ids: place({ level, digits: '413' }),
        });
      }

      failing({
        id: 'key.numberText',
        tableKey: 'shop',
        config: root({ with: { numbered: true } }),
        cause: { code: '42883' },
      });
      failing({
        id: 'key.collations',
        tableKey: 'keyC',
        config: { with: { list: { orderBy: byId({ table: keyD }) } } },
        cause: { code: '42P22' },
      });
    } else {
      run({
        id: 'key.affinity',
        tableKey: 'keyC',
        config: {
          orderBy: byId({ table: keyC }),
          with: { list: { orderBy: byId({ table: keyD }) } },
        },
        ids: '1[1 2] 2[]',
      });

      for (const level of LEVELS) {
        failing({
          id: `offset.${level}`,
          tableKey: 'shop',
          config: atLevel({ level, build: noLimit }),
          cause: { message: 'near "offset": syntax error' },
        });
      }

      failing({
        id: 'rowid.outer',
        tableKey: 'shop',
        config: root({ with: { bare: { where: sql`rowid = 1` } } }),
        cause: { message: 'no such column: rowid' },
      });
    }

    test('callbacks run once, with the real columns', async () => {
      const seen: boolean[] = [];
      const callbacks = {
        where: (columns: any, ops: any) => {
          return (seen.push(columns.id === shop.id), ops.eq(columns.id, 1));
        },
        orderBy: (columns: any, ops: any) => {
          return (seen.push(columns.id === shop.id), [ops.asc(columns.id)]);
        },
      };

      const rows = await selectOf({ context, db: opened.db, tableKey: 'shop', config: callbacks });
      expect([
        rows
          .map((row: any) => {
            return row.id;
          })
          .join(' '),
        ...seen,
      ]).toEqual(['1', true, true]);
    });

    const refusedPaging = [
      [{ limit: -1 }, "'limit' must be a non-negative integer"],
      [{ limit: 1.5 }, "'limit' must be a non-negative integer"],
      [{ offset: -1 }, "'offset' must be a non-negative integer"],
      [{ offset: 1.5 }, "'offset' must be a non-negative integer"],
      [{ extras: { one: sql`1`.as('one') } }, 'Query keys that are not supported: extras'],
    ] as const;

    for (const [bad, message] of refusedPaging) {
      for (const level of [0, 1]) {
        test(`refuses ${Object.keys(bad)[0]} ${Object.values(bad)[0]} at level ${level}`, () => {
          expect(() => {
            return selectOf({
              context,
              db: opened.db,
              tableKey: 'shop',
              config: atLevel({
                level,
                build: () => {
                  return bad;
                },
              }),
            });
          }).toThrow(message);
        });
      }
    }

    for (const [tableName, columnName] of [
      ['__ignis_bad', 'up'],
      ['clash', '__ignis_bad'],
    ]) {
      test(`refuses the reserved name ${tableName}.${columnName}`, async () => {
        const clash = tableOf(tableName, { id: integer('id').notNull(), up: integer(columnName) });
        const reserved = await context.open({
          schema: { clash, clashRelations: selfRelations({ table: clash }) },
          setup: `create table ${tableName} (id integer, ${columnName} integer)`,
        });

        for (const _ of [1, 2]) {
          expect(() => {
            return selectOf({
              context,
              db: reserved.db,
              tableKey: 'clash',
              config: { with: { children: true } },
            });
          }).toThrow('reserved prefix');
        }

        await reserved.close();
      });
    }
  });
};
