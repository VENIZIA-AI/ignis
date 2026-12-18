import { RelationTypes, model, datasource } from '@venizia/ignis-kernel';
import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import * as drizzle from 'drizzle-orm';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';

/**
 * Reads with `include` through the repository: each level's conditions mean what they mean in a plain read, hidden columns
 * stay hidden, the relation tables agree, and errors and retries behave as before. Shared by PGlite and libsql.
 */
export interface IIncludeWiringEngine {
  engine: 'postgres' | 'sqlite';
  tableOf: any;
  integer: any;
  text: any;
  /** A column whose decoder runs `fromDriver`. */
  custom: (opts: { name: string; fromDriver: (value: unknown) => unknown }) => any;
  Entity: any;
  DataSource: any;
  driver: any;
  Repository: new (...args: any[]) => any;
  /** A new database with `setup` run in it; `encoding` is set before any table (SQLite only). */
  open(opts: {
    setup: string[];
    encoding?: string;
  }): Promise<{ client: any; close(): Promise<void> }>;
}

export const defineIncludeWiringCases = ({ context }: { context: IIncludeWiringEngine }) => {
  const { engine, tableOf, integer, text, custom, Entity, DataSource, Repository } = context;
  const { sql }: Record<string, any> = drizzle;
  let decoded = 0;
  let isBroken = false;
  const OWNER = 'wire_owner';
  const ITEM = 'wire_item';
  const GRANT = 'wire_grant';
  const owner = tableOf('wire_owner', {
    id: integer('id').primaryKey(),
    name: text('name'),
    secret: text('secret'),
    parentId: integer('parent_id'),
  });
  const item = tableOf('wire_item', {
    id: integer('id').primaryKey(),
    ownerId: integer('owner_id'),
    name: text('name'),
    secret: text('secret'),
    flag: integer('flag'),
    mark: custom({
      name: 'mark',
      fromDriver: (value) => {
        decoded += 1;

        if (isBroken) {
          throw new Error('mark cannot be read');
        }

        return value;
      },
    }),
    removed: integer('removed'),
  });
  // The same column names as the item table: a condition on this table must stay on this table.
  const grant = tableOf('wire_grant', { id: integer('id').primaryKey(), flag: integer('flag') });

  const allowed = () => {
    return {
      id: { inSql: sql`select ${grant.id} from ${grant} where ${grant.flag} = 1` },
    };
  };

  // An empty scope would deny every row.
  const everyRow = () => {
    return { id: { gt: 0 } };
  };

  let scopeNow: () => object = everyRow;

  const ownerRelations = [
    { name: 'items', type: RelationTypes.MANY, schema: item, metadata: { relationName: 'owner' } },
    {
      name: 'children',
      type: RelationTypes.MANY,
      schema: owner,
      metadata: { relationName: 'parent' },
    },
    {
      name: 'parent',
      type: RelationTypes.ONE,
      schema: owner,
      metadata: { fields: [owner.parentId], references: [owner.id] },
    },
  ];
  const itemRelations = [
    {
      name: 'owner',
      type: RelationTypes.ONE,
      schema: owner,
      metadata: { fields: [item.ownerId], references: [owner.id] },
    },
  ];

  class Owner extends Entity {
    static schema = owner;
    static relations = () => {
      return ownerRelations;
    };
  }
  model({ name: 'wire_owner', type: 'entity', settings: { properties: { hidden: ['secret'] } } })(
    Owner,
  );

  class Item extends Entity {
    static schema = item;
    static relations = () => {
      return itemRelations;
    };
  }
  model({
    name: 'wire_item',
    type: 'entity',
    settings: {
      properties: { hidden: ['secret'] },
      access: {
        resolve: () => {
          return scopeNow();
        },
      },
      query: { filter: { where: { removed: null } } },
    },
  })(Item);

  const schema = {
    [OWNER]: owner,
    [ITEM]: item,
    [GRANT]: grant,
    ownerRelations: RelationsFactory.create({ source: owner, relations: ownerRelations as any })
      .relations,
    itemRelations: RelationsFactory.create({ source: item, relations: itemRelations as any })
      .relations,
  };
  const setup = [
    'create table wire_owner (id integer primary key, name text, secret text, parent_id integer)',
    'create table wire_item (id integer primary key, owner_id integer, name text, secret text, flag integer, mark text, removed integer)',
    'create table wire_grant (id integer primary key, flag integer)',
    "insert into wire_owner values (1, 'o1', 's', null), (2, 'o2', 's', 1)",
    // Row 11 is granted; row 12 only carries the same flag as a grant; row 13 is deleted.
    "insert into wire_item values (11, 1, 'a', 's', 0, 'm', null), (12, 1, 'b', 's', 1, 'm', null), (13, 1, 'c', 's', 0, 'm', 1)",
    'insert into wire_grant values (11, 1), (12, 0), (13, 1)',
  ];

  const open = async (
    opts: { schema?: object; override?: (query: any) => void; encoding?: string } = {},
  ) => {
    const database = await context.open({ setup, encoding: opts.encoding });
    class Source extends DataSource {
      constructor() {
        super({ name: 'WireSource', config: {}, schema: opts.schema ?? schema });
        (this as any).client = database.client;
      }

      configure() {}

      getConnectionString() {
        return 'wire://memory';
      }
    }
    datasource({ driver: context.driver })(Source);
    const source = new (Source as any)();
    const { override } = opts;
    class Overridden extends Repository {
      buildQuery(args: any) {
        const query = super.buildQuery(args);
        override?.(query);

        return query;
      }
    }

    return {
      source: source as any,
      owners: new Overridden(source, { entityClass: Owner }) as any,
      close: database.close,
    };
  };

  const itemsOf = (row: any): number[] => {
    return row.items
      .map((one: any) => {
        return one.id;
      })
      .sort();
  };

  const withItems = (scope: object = {}) => {
    return {
      filter: { where: { id: 1 }, include: [{ relation: 'items', scope }] },
    };
  };

  describe(`include wiring [${engine}]`, () => {
    beforeEach(() => {
      scopeNow = everyRow;
      isBroken = false;
    });

    const verbs: Array<[string, (opts: { owners: any; filter: any }) => Promise<any>]> = [
      [
        'find',
        async ({ owners, filter }) => {
          const rows = await owners.find({ filter });

          return rows[0];
        },
      ],
      [
        'findOne',
        async ({ owners, filter }) => {
          return owners.findOne({ filter });
        },
      ],
      [
        'find in a transaction',
        async ({ owners, filter }) => {
          const transaction = await owners.beginTransaction();

          try {
            const rows = await owners.find({ filter, options: { transaction } });

            return rows[0];
          } finally {
            await transaction.rollback();
          }
        },
      ],
    ];

    for (const [verb, read] of verbs) {
      test(`${verb}: a condition on another table in the include scope`, async () => {
        const opened = await open();
        const { filter } = withItems({ where: allowed() });
        const result = await read({ owners: opened.owners, filter });
        expect(itemsOf(result)).toEqual([11]);
        await opened.close();
      });

      test(`${verb}: a condition on another table in the related row scope`, async () => {
        const opened = await open();
        scopeNow = allowed;
        const { filter } = withItems();
        const scoped = await read({ owners: opened.owners, filter });
        expect(itemsOf(scoped)).toEqual([11]);
        await opened.close();
      });
    }

    test('hidden columns and deleted related rows stay out', async () => {
      const opened = await open();
      const row = await opened.owners.findOne(withItems());
      expect(Object.keys(row).sort()).toEqual(['id', 'items', 'name', 'parentId']);
      expect(itemsOf(row)).toEqual([11, 12]);
      expect(
        row.items.every((one: any) => {
          return !('secret' in one);
        }),
      ).toBe(true);
      await opened.close();
    });

    // Each override replaces the selection after the repository has built it.
    const selections: Array<[string, (query: any) => void, string[], string[] | undefined]> = [
      [
        'a false entry that is not hidden, at the root',
        (query) => {
          return (query.columns = { name: false });
        },
        ['id', 'items', 'parentId'],
        undefined,
      ],
      [
        'a false entry that is not hidden, below the root',
        (query) => {
          return (query.with.items = { columns: { name: false } });
        },
        ['id', 'items', 'name', 'parentId'],
        ['flag', 'id', 'mark', 'ownerId', 'removed'],
      ],
      [
        'false only at the root',
        (query) => {
          return (query.columns = { name: false, secret: false });
        },
        ['id', 'items', 'parentId'],
        undefined,
      ],
      [
        'a false hidden entry alone',
        (query) => {
          return (query.columns = { secret: false });
        },
        ['id', 'items', 'name', 'parentId'],
        undefined,
      ],
      [
        'true and false at the root',
        (query) => {
          return (query.columns = { name: true, secret: false });
        },
        ['items', 'name'],
        undefined,
      ],
      [
        'nothing selected at the root',
        (query) => {
          return (query.columns = {});
        },
        ['items'],
        undefined,
      ],
      [
        'every column below the root',
        (query) => {
          return (query.with.items = {});
        },
        ['id', 'items', 'name', 'parentId'],
        ['flag', 'id', 'mark', 'name', 'ownerId', 'removed'],
      ],
      [
        'false only below the root',
        (query) => {
          return (query.with.items = { columns: { name: false, secret: false } });
        },
        ['id', 'items', 'name', 'parentId'],
        ['flag', 'id', 'mark', 'ownerId', 'removed'],
      ],
      [
        'true and false below the root',
        (query) => {
          return (query.with.items = { columns: { id: true, secret: false } });
        },
        ['id', 'items', 'name', 'parentId'],
        ['id'],
      ],
      [
        'a hidden column an override asks for by name',
        (query) => {
          return (query.columns = { id: true, secret: true });
        },
        ['id', 'items', 'secret'],
        undefined,
      ],
    ];

    for (const [title, override, keys, itemKeys] of selections) {
      test(title, async () => {
        const opened = await open({ override });
        const row = await opened.owners.findOne(withItems());
        expect(Object.keys(row).sort()).toEqual(keys);

        if (itemKeys) {
          expect(Object.keys(row.items[0]).sort()).toEqual(itemKeys);
        }

        await opened.close();
      });
    }

    test('empty extras and a key the query does not read change nothing', async () => {
      const opened = await open({
        override: (query) => {
          return Object.assign(query, { extras: {}, unread: 1 });
        },
      });
      const row = await opened.owners.findOne(withItems());
      expect(itemsOf(row)).toEqual([11, 12]);
      await opened.close();
    });

    test('a relation of a table to itself is read', async () => {
      const opened = await open();
      const include = [{ relation: 'children', scope: { include: [{ relation: 'parent' }] } }];
      const row = await opened.owners.findOne({ filter: { where: { id: 1 }, include } });
      expect(
        row.children.map((one: any) => {
          return [one.id, one.parent.id];
        }),
      ).toEqual([[2, 1]]);
      await opened.close();
    });

    if (engine === 'sqlite') {
      test('an include on a UTF-16 database is refused, in a transaction too', async () => {
        const opened = await open({ encoding: 'UTF-16le' });
        const outside = await captureRejection(() => {
          return opened.owners.find(withItems());
        });
        const transaction = await opened.owners.beginTransaction();
        const inside = await captureRejection(() => {
          return opened.owners.find({ ...withItems(), options: { transaction } });
        });
        await transaction.rollback();
        expect(String(outside)).toContain('UTF-16');
        expect(String(inside)).toContain('UTF-16');
        // The database is the server's, not the caller's.
        expect(Object(outside).statusCode).toBe(500);
        expect(Object(inside).statusCode).toBe(500);
        await opened.close();
      });

      /** The SQL every statement of the connector's client was sent with, in order. */
      const sentBy = (connector: any) => {
        const sent: string[] = [];
        const original = connector.$client.execute.bind(connector.$client);
        const spy = spyOn(connector.$client, 'execute').mockImplementation((statement: any) => {
          sent.push(typeof statement === 'string' ? statement : statement.sql);

          return original(statement);
        });

        return {
          sent,
          restore: () => {
            return spy.mockRestore();
          },
        };
      };

      const PROBE = 'json_group_array(x order by x)';

      const ordered = () => {
        return withItems({ order: ['id DESC'], limit: 2 });
      };

      const refuseOrderInAggregate = (connector: any) => {
        const original = connector.all.bind(connector);

        return spyOn(connector, 'all').mockImplementation((statement: any) => {
          const written = new SQLiteSyncDialect().sqlToQuery(statement).sql;

          if (written.includes(PROBE)) {
            throw new Error('SQLITE_ERROR: near "order": syntax error');
          }

          return original(statement);
        });
      };

      test('an ordered many level keeps its order inside the aggregate where the server reads it', async () => {
        const opened = await open();
        const sending = sentBy(opened.source.getConnector());
        const rows = await opened.owners.find(ordered());
        sending.restore();
        const read = sending.sent.find((written) => {
          return written.includes('__ignis_a0');
        });
        expect(
          rows[0].items.map((one: any) => {
            return one.id;
          }),
        ).toEqual([12, 11]);
        expect(read).not.toContain('row_number');
        expect(read).toContain('order by');
        await opened.close();
      });

      test('a server that refuses an order inside the aggregate gets the numbered form, with the same rows', async () => {
        const opened = await open();
        const connector = opened.source.getConnector();
        const refusing = refuseOrderInAggregate(connector);
        const sending = sentBy(connector);
        const rows = await opened.owners.find(ordered());
        sending.restore();
        refusing.mockRestore();
        const read = sending.sent.find((written) => {
          return written.includes('__ignis_a0');
        });
        expect(
          rows[0].items.map((one: any) => {
            return one.id;
          }),
        ).toEqual([12, 11]);
        expect(read).toContain('row_number');
        await opened.close();
      });

      test('the probe runs once for a connector, whichever answer it gave', async () => {
        for (const refuses of [false, true]) {
          const opened = await open();
          const connector = opened.source.getConnector();
          const refusing = refuses ? refuseOrderInAggregate(connector) : undefined;
          const sending = sentBy(connector);
          await opened.owners.find(ordered());
          await opened.owners.find(ordered());
          await opened.owners.find(ordered());
          sending.restore();
          // A refused probe never reaches the client, an accepted one does: either way it is asked once.
          const asked = refusing
            ? refusing.mock.calls.filter(([one]: any[]) => {
                return new SQLiteSyncDialect().sqlToQuery(one).sql.includes(PROBE);
              }).length
            : sending.sent.filter((written) => {
                return written.includes(PROBE);
              }).length;
          refusing?.mockRestore();
          expect(asked).toBe(1);
          await opened.close();
        }
      });

      test('a read in a transaction and a read outside it both get the ordered rows, each connector asked once', async () => {
        const opened = await open();
        const connector = opened.source.getConnector();
        const sending = sentBy(connector);
        const transaction = await opened.owners.beginTransaction();
        const firstInside = await opened.owners.find({ ...ordered(), options: { transaction } });
        const secondInside = await opened.owners.find({ ...ordered(), options: { transaction } });

        await transaction.rollback();

        const firstOutside = await opened.owners.find(ordered());
        const secondOutside = await opened.owners.find(ordered());

        sending.restore();

        for (const rows of [firstInside, secondInside, firstOutside, secondOutside]) {
          expect(
            rows[0].items.map((one: any) => {
              return one.id;
            }),
          ).toEqual([12, 11]);
        }

        // Two reads in the transaction and two outside: its connector is asked once and the root connector once.
        expect(
          sending.sent.filter((written) => {
            return written.includes(PROBE);
          }).length,
        ).toBe(2);
        await opened.close();
      });

      test('a probe error that is not a syntax error reaches the caller and is not remembered', async () => {
        const opened = await open();
        const connector = opened.source.getConnector();
        const original = connector.all.bind(connector);
        const failing = spyOn(connector, 'all')
          .mockImplementationOnce(original)
          .mockImplementationOnce(() => {
            throw new Error('the server went away');
          });
        const first = await captureRejection(() => {
          return opened.owners.find(ordered());
        });
        failing.mockRestore();
        expect(String(first)).toContain('the server went away');
        const rows = await opened.owners.find(ordered());
        expect(
          rows[0].items.map((one: any) => {
            return one.id;
          }),
        ).toEqual([12, 11]);
        await opened.close();
      });

      test('a failed encoding check is not remembered as a pass', async () => {
        const opened = await open();
        const connector = opened.source.getConnector();
        const original = connector.all.bind(connector);

        const isEncodingCheck = (statement: any) => {
          return new SQLiteSyncDialect().sqlToQuery(statement).sql.includes('as blob');
        };

        const check = spyOn(connector, 'all').mockImplementation((statement: any) => {
          if (
            isEncodingCheck(statement) &&
            check.mock.calls.filter(([one]: any[]) => {
              return isEncodingCheck(one);
            }).length === 1
          ) {
            throw new Error('the check failed');
          }

          return original(statement);
        });
        const first = await captureRejection(() => {
          return opened.owners.find(withItems());
        });
        expect(String(first)).toContain('the check failed');
        await opened.owners.find(withItems());
        await opened.owners.find(withItems());
        expect(
          check.mock.calls.filter(([one]: any[]) => {
            return isEncodingCheck(one);
          }).length,
        ).toBe(2);
        check.mockRestore();
        await opened.close();
      });
    }

    test('a relation that resolves to another table object is refused', async () => {
      const twin = tableOf('wire_item', {
        id: integer('id').primaryKey(),
        ownerId: integer('owner_id'),
      });
      const opened = await open({
        schema: {
          [OWNER]: owner,
          [ITEM]: twin,
          [GRANT]: grant,
          ownerRelations: drizzle.relations(owner, ({ many }: any) => {
            return { items: many(twin) };
          }),
          twinRelations: drizzle.relations(twin, ({ one }: any) => {
            return {
              owner: one(owner, { fields: [twin.ownerId], references: [owner.id] }),
            };
          }),
        },
      });
      const error = await captureRejection(() => {
        return opened.owners.find(withItems());
      });
      expect(String(error)).toContain("Relation 'items' resolves to another table");
      expect(Object(error).statusCode).toBe(500);
      await opened.close();
    });

    test('a relation the datasource has but the model does not declare is refused, its hidden columns being unknown', async () => {
      const extra = [
        ...ownerRelations,
        {
          name: 'sameOwner',
          type: RelationTypes.ONE,
          schema: owner,
          metadata: { fields: [owner.parentId], references: [owner.id] },
        },
      ];
      const opened = await open({
        schema: {
          ...schema,
          ownerRelations: RelationsFactory.create({ source: owner, relations: extra as any })
            .relations,
        },
        override: (query) => {
          return (query.with = { ...query.with, sameOwner: true });
        },
      });
      const error = await captureRejection(() => {
        return opened.owners.findOne({
          filter: { where: { id: 2 }, include: [{ relation: 'parent' }] },
        });
      });
      expect(String(error)).toContain("'sameOwner' is not declared by the model");
      expect(Object(error).statusCode).toBe(500);
      await opened.close();
    });

    test('a decoding error is not retried', async () => {
      const opened = await open();
      isBroken = true;
      decoded = 0;
      const retry = { maxAttempts: 3 };
      const error = await captureRejection(() => {
        return opened.owners.find({ ...withItems(), options: { retry } });
      });
      isBroken = false;
      expect(String(error)).toContain('mark cannot be read');
      expect(decoded).toBe(1);
      await opened.close();
    });

    test('a database error keeps its class', async () => {
      const opened = await open();
      const error = await captureRejection(() => {
        return opened.owners.find(
          withItems({ where: { id: { inSql: sql`select missing from wire_grant` } } }),
        );
      });
      expect(Object(error).constructor.name).toBe('DrizzleQueryError');
      await opened.close();
    });

    test('a selection of nothing without an include is refused as before', async () => {
      const opened = await open({
        override: (query) => {
          return (query.columns = {});
        },
      });
      const error = await captureRejection(() => {
        return opened.owners.find({ filter: { fields: ['id'] } });
      });
      expect(String(error)).toContain('No fields selected');
      await opened.close();
    });
  });
};
