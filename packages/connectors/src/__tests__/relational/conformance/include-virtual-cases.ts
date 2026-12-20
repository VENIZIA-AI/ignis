import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { datasource, MetadataRegistry, model, RelationTypes } from '@venizia/ignis-kernel';
import type { IVirtualColumn } from '@venizia/ignis-kernel';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import type { IIncludeWiringEngine } from './include-wiring-cases.ts';

/** What the repository answers for rows, or the error it throws, as a plain value. */
const failureOf = async (task: () => Promise<unknown>) => {
  try {
    await task();
  } catch (error) {
    return {
      statusCode: Reflect.get(Object(error), 'statusCode'),
      message: String(Reflect.get(Object(error), 'message')),
    };
  }

  return undefined;
};

/**
 * Virtual columns: computed on the server, named by a client in `fields`, read only. At the root, in a fields read and at
 * every include level they follow the row scope, the default filter, the limits and the hidden columns, and a plain
 * read and an include give the same value. Shared by PGlite and libsql.
 */
export const defineIncludeVirtualCases = ({ context }: { context: IIncludeWiringEngine }) => {
  const { engine, tableOf, integer, text, Entity, DataSource, Repository } = context;
  const isPg = engine === 'postgres';
  const OWNER_TABLE = 'virt_owner';
  const ITEM_TABLE = 'virt_item';
  const RESERVED = '__ignis_x';
  const { sql } = drizzle;
  const owner = tableOf('virt_owner', {
    id: integer('id').primaryKey(),
    first: text('first'),
    last: text('last'),
    secret: text('secret'),
  });
  const item = tableOf('virt_item', {
    id: integer('id').primaryKey(),
    ownerId: integer('owner_id'),
    price: integer('price'),
    qty: integer('qty'),
    removed: integer('removed'),
  });
  const ownerRelations: TRelationConfig[] = [
    { name: 'items', type: RelationTypes.MANY, schema: item, metadata: { relationName: 'owner' } },
  ];
  const itemRelations: TRelationConfig[] = [
    {
      name: 'owner',
      type: RelationTypes.ONE,
      schema: owner,
      metadata: { fields: [item.ownerId], references: [owner.id] },
    },
  ];
  const yes = isPg ? sql.raw('true') : sql.raw('1 = 1');

  const jsonOf = ({ body }: { body: string }) => {
    return isPg ? sql.raw(`'${body}'::jsonb`) : sql.raw(`'${body}'`);
  };

  /** Values that look like numbers or JSON but are not of the declared type, read the same at the root and in an include. */
  const strictVirtual: Record<string, IVirtualColumn> = {
    numberAsText: {
      sql: () => {
        return sql.raw('42');
      },
      type: 'text',
    },
    textAsInteger: {
      sql: () => {
        return sql.raw("'42'");
      },
      type: 'integer',
    },
    paddedInteger: {
      sql: () => {
        return sql.raw("' 7 '");
      },
      type: 'integer',
    },
    hexInteger: {
      sql: () => {
        return sql.raw("'0x10'");
      },
      type: 'integer',
    },
    exponentInteger: {
      sql: () => {
        return sql.raw("'1e3'");
      },
      type: 'integer',
    },
    infinityReal: {
      sql: () => {
        return sql.raw("'Infinity'");
      },
      type: 'real',
    },
    paddedReal: {
      sql: () => {
        return sql.raw("' 1.5 '");
      },
      type: 'real',
    },
    badJSON: {
      sql: () => {
        return sql.raw("'{oops'");
      },
      type: 'json',
    },
  };
  const ownerVirtual: Record<string, IVirtualColumn> = {
    ...strictVirtual,
    fullName: {
      sql: ({ table }) => {
        return sql`${table.first} || ' ' || ${table.last}`;
      },
      type: 'text',
    },
    itemCount: {
      sql: ({ table }) => {
        return sql`(select count(*) from virt_item i where i.owner_id = ${table.id})`;
      },
      type: 'integer',
    },
    ratio: {
      sql: ({ table }) => {
        return sql`${table.id} * 0.5`;
      },
      type: 'real',
    },
    isFirst: {
      sql: ({ table }) => {
        return sql`${table.id} = 1`;
      },
      type: 'boolean',
    },
    tags: {
      sql: () => {
        return jsonOf({ body: '{"a":[1,2]}' });
      },
      type: 'json',
    },
    // A line comment ends the expression: the bracket the reader writes must not be swallowed by it.
    commented: {
      sql: ({ table }) => {
        return sql`${table.first} -- a note`;
      },
      type: 'text',
    },
    hiddenOne: {
      sql: () => {
        return sql.raw("'h'");
      },
      type: 'text',
    },
    notInteger: {
      sql: () => {
        return sql.raw("'abc'");
      },
      type: 'integer',
    },
  };
  const itemVirtual: Record<string, IVirtualColumn> = {
    ...strictVirtual,
    total: {
      sql: ({ table }) => {
        return sql`${table.price} * ${table.qty}`;
      },
      type: 'integer',
    },
    always: {
      sql: () => {
        return yes;
      },
      type: 'boolean',
    },
  };

  class Owner extends Entity {
    static schema = owner;
    static relations = () => {
      return ownerRelations;
    };
  }
  model({
    name: `virt_owner_${engine}`,
    type: 'entity',
    settings: { properties: { hidden: ['secret', 'hiddenOne'], virtual: ownerVirtual } },
  })(Owner);

  class Item extends Entity {
    static schema = item;
    static relations = () => {
      return itemRelations;
    };
  }
  model({
    name: `virt_item_${engine}`,
    type: 'entity',
    settings: {
      properties: { virtual: itemVirtual },
      query: { filter: { where: { removed: null } } },
    },
  })(Item);

  const schema = {
    [`${OWNER_TABLE}_${engine}`]: owner,
    [`${ITEM_TABLE}_${engine}`]: item,
    ownerRelations: RelationsFactory.create({ source: owner, relations: ownerRelations }).relations,
    itemRelations: RelationsFactory.create({ source: item, relations: itemRelations }).relations,
  };
  const setup = [
    'create table virt_owner (id integer primary key, first text, last text, secret text)',
    'create table virt_item (id integer primary key, owner_id integer, price integer, qty integer, removed integer)',
    "insert into virt_owner values (1, 'Ada', 'Lovelace', 's'), (2, 'Alan', 'Turing', 's')",
    // Item 14 is deleted: the default filter keeps it out of every read and every count that reads items.
    'insert into virt_item values (11, 1, 5, 2, null), (12, 1, 3, 4, null), (13, 1, 7, 1, null), (14, 1, 9, 9, 1)',
  ];

  const open = async () => {
    const database = await context.open({ setup });
    class Source extends DataSource {
      constructor() {
        super({ name: 'VirtSource', config: {}, schema });
        Object.assign(this, { client: database.client });
      }

      configure() {}

      getConnectionString() {
        return 'virt://memory';
      }
    }
    datasource({ driver: context.driver })(Source);
    const source = new Source();

    return {
      owners: new Repository(source, { entityClass: Owner }),
      items: new Repository(source, { entityClass: Item }),
      close: database.close,
    };
  };

  describe(`virtual columns [${engine}]`, () => {
    let opened: Awaited<ReturnType<typeof open>>;
    beforeAll(async () => {
      const database = await open();
      opened = database;
    });
    afterAll(async () => {
      await opened.close();
    });

    const one = async ({ fields, include }: { fields: string[]; include?: object[] }) => {
      const rows = await opened.owners.find({ filter: { where: { id: 1 }, fields, include } });

      return rows[0];
    };

    test('a default read selects no virtual column', async () => {
      const rows = await opened.owners.find({ filter: { where: { id: 1 } } });
      expect(Object.keys(rows[0]).sort()).toEqual(['first', 'id', 'last']);
    });

    test('a client names them in fields, and gets the declared types', async () => {
      const row = await one({
        fields: ['id', 'fullName', 'itemCount', 'ratio', 'isFirst', 'tags'],
      });
      expect(row).toEqual({
        id: 1,
        fullName: 'Ada Lovelace',
        itemCount: 4,
        ratio: 0.5,
        isFirst: true,
        tags: { a: [1, 2] },
      });
    });

    test('a false at the second owner decodes the same way', async () => {
      const rows = await opened.owners.find({
        filter: { where: { id: 2 }, fields: ['isFirst', 'itemCount'] },
      });
      expect(rows[0]).toEqual({ isFirst: false, itemCount: 0 });
    });

    test('a line comment in the expression does not swallow what follows it', async () => {
      const row = await one({ fields: ['id', 'commented'] });
      expect(row).toEqual({ id: 1, commented: 'Ada' });
    });

    test('a hidden virtual column is not read', async () => {
      const row = await one({ fields: ['id', 'hiddenOne'] });
      expect(row).toEqual({ id: 1 });
    });

    test('a value that does not fit its type is refused, not coerced', async () => {
      const failure = await failureOf(() => {
        return one({ fields: ['notInteger'] });
      });
      expect(failure?.statusCode).toBe(500);
      expect(failure?.message).toContain("'notInteger'");
    });

    // PostgreSQL gives a number as text only for a type wider than a JavaScript number, and an untyped text literal looks the same.
    const refusedOnBoth = [
      'numberAsText',
      'paddedInteger',
      'hexInteger',
      'exponentInteger',
      'infinityReal',
      'paddedReal',
      'badJSON',
    ];
    const refusedOnSqlite = ['textAsInteger'];
    const strictCases = [...refusedOnBoth, ...(isPg ? [] : refusedOnSqlite)];

    for (const name of strictCases) {
      test(`${name} is refused at the root and in an include, with no value in the message`, async () => {
        const root = await failureOf(() => {
          return one({ fields: [name] });
        });
        const level = await failureOf(() => {
          return one({
            fields: ['id'],
            include: [{ relation: 'items', scope: { fields: ['id', name] } }],
          });
        });

        expect(root?.statusCode).toBe(500);
        expect(level?.statusCode).toBe(500);
        expect(root?.message).toContain(`'${name}'`);
        expect(level?.message).toContain(`'${name}'`);
        expect(root?.message).not.toMatch(/oops|0x10|Infinity'\s*\|/);
      });
    }

    if (isPg) {
      test('a whole number that PostgreSQL writes as text is read as a number, one that is not canonical is not', async () => {
        const row = await one({ fields: ['textAsInteger'] });

        expect(row.textAsInteger).toBe(42);
      });
    }

    test('an include level reads them as the root does', async () => {
      const include = [{ relation: 'items', scope: { fields: ['id', 'total', 'always'] } }];
      const row = await one({ fields: ['id', 'fullName'], include });
      const items = [...row.items].sort((a, b) => {
        return a.id - b.id;
      });
      expect(row.fullName).toBe('Ada Lovelace');
      // The deleted item 14 stays out, as the default filter of the item model says.
      expect(items).toEqual([
        { id: 11, total: 10, always: true },
        { id: 12, total: 12, always: true },
        { id: 13, total: 7, always: true },
      ]);
    });

    test('a many level keeps its order, limit and offset', async () => {
      const include = [
        {
          relation: 'items',
          scope: { fields: ['id', 'total'], order: ['id DESC'], limit: 2, offset: 1 },
        },
      ];
      const row = await one({ fields: ['id'], include });
      expect(row.items).toEqual([
        { id: 12, total: 12 },
        { id: 11, total: 10 },
      ]);
    });

    test('a json, integer and real virtual column at the root reads with an include in the same read', async () => {
      const row = await one({
        fields: ['id', 'tags', 'itemCount', 'ratio', 'fullName'],
        include: [{ relation: 'items', scope: { fields: ['id', 'total'] } }],
      });
      expect(row.tags).toEqual({ a: [1, 2] });
      expect(row.itemCount).toBe(4);
      expect(row.ratio).toBe(0.5);
      expect(row.fullName).toBe('Ada Lovelace');
      expect(row.items.length).toBe(3);
    });

    test('a one relation reads the parent virtual column', async () => {
      const include = [{ relation: 'owner', scope: { fields: ['id', 'fullName', 'itemCount'] } }];
      const rows = await opened.items.find({
        filter: { where: { id: 12 }, fields: ['id', 'total'], include },
      });
      expect(rows[0]).toEqual({
        id: 12,
        total: 12,
        owner: { id: 1, fullName: 'Ada Lovelace', itemCount: 4 },
      });
    });

    test('a plain read and an include give the same value', async () => {
      const plain = await opened.owners.find({
        filter: { where: { id: 1 }, fields: ['id', 'fullName', 'itemCount', 'ratio', 'tags'] },
      });
      const include = [
        { relation: 'owner', scope: { fields: ['id', 'fullName', 'itemCount', 'ratio', 'tags'] } },
      ];
      const through = await opened.items.find({
        filter: { where: { id: 11 }, fields: ['id'], include },
      });
      expect(through[0].owner).toEqual(plain[0]);
    });

    test('a where or an order on a virtual column is a 400', async () => {
      const where = await failureOf(() => {
        return opened.owners.find({ filter: { where: { fullName: 'Ada Lovelace' } } });
      });
      const order = await failureOf(() => {
        return opened.owners.find({ filter: { order: ['fullName ASC'] } });
      });
      expect(where?.statusCode).toBe(400);
      expect(where?.message).toContain("'fullName'");
      expect(where?.message).toContain('read-only');
      expect(order?.statusCode).toBe(400);
      expect(order?.message).toContain("'fullName'");
      expect(order?.message).toContain('read-only');
    });

    test('an extras entry the app wrote is still refused', async () => {
      const failure = await failureOf(() => {
        return opened.owners.find({ filter: { where: { id: 1 }, fields: ['id'] } });
      });
      expect(failure).toBeUndefined();
      const raw = sql.raw("'x'").as('raw');
      const ownerWithRaw = await context.open({ setup });
      class Source2 extends DataSource {
        constructor() {
          super({ name: 'VirtSource2', config: {}, schema });
          Object.assign(this, { client: ownerWithRaw.client });
        }

        configure() {}

        getConnectionString() {
          return 'virt://memory2';
        }
      }
      datasource({ driver: context.driver })(Source2);
      class Overridden extends Repository {
        buildQuery(args: Parameters<InstanceType<typeof Repository>['buildQuery']>[0]) {
          return { ...super.buildQuery(args), extras: { raw } };
        }
      }
      const repository = new Overridden(new Source2(), { entityClass: Owner });
      const refused = await failureOf(() => {
        return repository.find({ filter: { where: { id: 1 }, fields: ['id'] } });
      });
      await ownerWithRaw.close();
      expect(refused?.statusCode).toBe(500);
      expect(refused?.message).toContain('extras');
    });

    test('a request that selects a virtual column in fields is allowed', () => {
      const fields = () => {
        return opened.owners.assertRequestFilter({ filter: { fields: ['fullName'] } });
      };

      expect(fields).not.toThrow();
    });

    test('a hidden virtual column answers as an unknown name does, everywhere', async () => {
      const answer = async (name: string) => {
        const same = (failure: { statusCode?: unknown; message: string } | undefined) => {
          return (
            failure && {
              statusCode: failure.statusCode,
              message: failure.message.replaceAll(name, 'X'),
            }
          );
        };

        const reads = {
          where: () => {
            return opened.owners.find({ filter: { where: { [name]: 'x' } } });
          },
          order: () => {
            return opened.owners.find({ filter: { order: [`${name} ASC`] } });
          },
          fields: () => {
            return opened.owners.find({ filter: { fields: ['id', name] } });
          },
          includeWhere: () => {
            return opened.items.find({
              filter: { include: [{ relation: 'owner', scope: { where: { [name]: 'x' } } }] },
            });
          },
          includeOrder: () => {
            return opened.items.find({
              filter: { include: [{ relation: 'owner', scope: { order: [`${name} ASC`] } }] },
            });
          },
          includeFields: () => {
            return opened.items.find({
              filter: { include: [{ relation: 'owner', scope: { fields: ['id', name] } }] },
            });
          },
        };
        const entries = await Promise.all(
          Object.entries(reads).map(async ([key, read]) => {
            const failure = await failureOf(read);

            return [key, same(failure)];
          }),
        );

        return Object.fromEntries(entries);
      };

      const hidden = await answer('hiddenOne');
      const unknown = await answer('nothingLikeIt');
      expect(hidden).toEqual(unknown);
      expect(JSON.stringify(hidden)).not.toContain('read-only');
    });

    test('a where on a virtual column is a 400 in an include scope too', async () => {
      const include = [{ relation: 'items', scope: { where: { total: 10 } } }];
      const failure = await failureOf(() => {
        return opened.owners.find({ filter: { include } });
      });
      expect(failure?.statusCode).toBe(400);
      expect(failure?.message).toContain('read-only');
    });
  });

  describe(`virtual column boot checks [${engine}]`, () => {
    // A table of their own: the probes must not claim the table the other cases read.
    const probeTable = tableOf('virt_probe', {
      id: integer('id').primaryKey(),
      first: text('first'),
    });
    const probeRelations: TRelationConfig[] = [
      {
        name: 'items',
        type: RelationTypes.MANY,
        schema: item,
        metadata: { relationName: 'owner' },
      },
    ];
    const probeNames: string[] = [];

    afterAll(() => {
      for (const name of probeNames) {
        MetadataRegistry.getInstance().models.remove({ name });
      }
    });

    const declared = (virtual: unknown) => {
      const name = `virt_probe_${probeNames.length}`;
      probeNames.push(name);

      class Probe extends Entity {
        static schema = probeTable;
        static relations = () => {
          return probeRelations;
        };
      }
      // The declaration is wrong on purpose, so the decorator is applied without its types.
      const decorator = Reflect.apply(model, undefined, [
        { type: 'entity', name, settings: { properties: { virtual } } },
      ]);
      Reflect.apply(decorator, undefined, [Probe]);

      return {
        repository: () => {
          return new Repository(undefined, { entityClass: Probe });
        },
        probe: Probe,
      };
    };

    const text1 = {
      sql: () => {
        return sql.raw("'x'");
      },
      type: 'text',
    };
    const refusals: Array<[string, unknown, string]> = [
      ['a column name', { first: text1 }, "'first'"],
      ['a relation name', { items: text1 }, "'items'"],
      ['the reserved prefix', { [RESERVED]: text1 }, '__ignis_'],
      ['a type that is not supported', { x: { sql: text1.sql, type: 'bigint' } }, "'bigint'"],
      ['a sql that is not a function', { x: { sql: "'x'", type: 'text' } }, "'x'"],
      [
        'a sql that does not build SQL',
        {
          x: {
            sql: () => {
              return 'x';
            },
            type: 'text',
          },
        },
        "'x'",
      ],
    ];

    for (const [title, virtual, needle] of refusals) {
      test(`refuses ${title}`, () => {
        let message = '';

        try {
          declared(virtual).repository();
        } catch (error) {
          message = String(Reflect.get(Object(error), 'message'));
        }

        expect(message).toContain(needle);
        expect(message.toLowerCase()).toContain('virtual');
      });
    }

    test('a datasource refuses the declaration when it builds its schema, with no repository made', () => {
      const { probe } = declared({ x: { sql: text1.sql, type: 'bigint' } });

      class ProbeSource extends DataSource {
        constructor() {
          super({ name: 'ProbeSource', config: {} });
        }

        configure() {}

        getConnectionString() {
          return 'virt://probe';
        }
      }
      datasource({ driver: context.driver })(ProbeSource);
      MetadataRegistry.getInstance().repositories.bind({
        repository: class ProbeRepository {},
        model: probe,
        dataSource: ProbeSource,
      });

      expect(() => {
        return new ProbeSource().getSchema();
      }).toThrow("'bigint'");
    });

    test('a level of an include is checked when its schema was given by hand', async () => {
      const side = tableOf('virt_side', { id: integer('id').primaryKey() });
      const leaf = tableOf('virt_leaf', {
        id: integer('id').primaryKey(),
        sideId: integer('side_id'),
      });
      const leafRelations: TRelationConfig[] = [
        {
          name: 'side',
          type: RelationTypes.ONE,
          schema: side,
          metadata: { fields: [leaf.sideId], references: [side.id] },
        },
      ];

      class Side extends Entity {
        static schema = side;
      }
      class Leaf extends Entity {
        static schema = leaf;
        static relations = () => {
          return leafRelations;
        };
      }
      const sideName = `virt_side_${engine}`;
      const leafName = `virt_leaf_${engine}`;
      probeNames.push(sideName, leafName);
      // Not checked by the decorator: only a repository, a datasource build or an include reads it.
      Reflect.apply(
        Reflect.apply(model, undefined, [
          {
            type: 'entity',
            name: sideName,
            settings: { properties: { virtual: { x: { sql: text1.sql, type: 'bigint' } } } },
          },
        ]),
        undefined,
        [Side],
      );
      model({ type: 'entity', name: leafName })(Leaf);

      const database = await context.open({
        setup: [
          'create table virt_side (id integer primary key)',
          'create table virt_leaf (id integer primary key, side_id integer)',
          'insert into virt_side values (1)',
          'insert into virt_leaf values (1, 1)',
        ],
      });

      try {
        class HandSource extends DataSource {
          constructor() {
            super({
              name: 'HandSource',
              config: {},
              schema: {
                [sideName]: side,
                [leafName]: leaf,
                leafRelations: RelationsFactory.create({ source: leaf, relations: leafRelations })
                  .relations,
              },
            });
            Object.assign(this, { client: database.client });
          }

          configure() {}

          getConnectionString() {
            return 'virt://hand';
          }
        }
        datasource({ driver: context.driver })(HandSource);

        const failure = await failureOf(() => {
          return new Repository(new HandSource(), { entityClass: Leaf }).find({
            filter: { include: [{ relation: 'side' }] },
          });
        });

        expect(failure?.message).toContain("'bigint'");
      } finally {
        await database.close();
      }
    });
  });
};
