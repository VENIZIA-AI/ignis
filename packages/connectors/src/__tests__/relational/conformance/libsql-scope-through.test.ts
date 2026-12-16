import type { Client } from '@libsql/client';
import { createClient } from '@libsql/client';
import type { TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { ExecutionModes } from '@venizia/ignis-helpers/core';
import {
  datasource,
  model,
  ScopeFilters,
  ScopeThrough,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { RelationsFactory } from '@/relational/core/models/relation-factory';
import { BaseSqliteDataSource } from '@/relational/sqlite/datasources';
import { LibSqlDriver } from '@/relational/sqlite/drivers/libsql';
import { many, ModelFactory, one, RelationDeclarations } from '@/relational/sqlite/models';
import { DefaultSqliteRepository } from '@/relational/sqlite/repositories';
import { relatedOf } from './related-rows';

/**
 * `access.through` on SQLite: the same chain as the Postgres suite (Option through Variant through Product), run
 * against libsql. The model registry is keyed by table name for the whole process, so these tables have their own names.
 */
const PRODUCT_TABLE = 'lite_through_product';
const VARIANT_TABLE = 'lite_through_variant';
const OPTION_TABLE = 'lite_through_option';

const productTable = sqliteTable(PRODUCT_TABLE, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  merchantId: text('merchant_id').notNull(),
  name: text('name').notNull(),
});

const variantTable = sqliteTable(VARIANT_TABLE, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  productId: integer('product_id')
    .notNull()
    .references(() => {
      return productTable.id;
    }),
  name: text('name').notNull(),
});

const optionTable = sqliteTable(OPTION_TABLE, {
  id: integer('id').primaryKey({ autoIncrement: true }),
  variantId: integer('variant_id')
    .notNull()
    .references(() => {
      return variantTable.id;
    }),
  name: text('name').notNull(),
});

let merchant: TNullable<string> | typeof ScopeFilters.UNRESTRICTED = 'm1';

const ProductBase = ModelFactory.defineEntity({
  table: productTable,
  relations: () => {
    return { variants: many(variantTable, { relationName: 'product' }) };
  },
});

@model({
  name: PRODUCT_TABLE,
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        if (merchant === ScopeFilters.UNRESTRICTED || merchant === null) {
          return merchant;
        }

        return { merchantId: merchant };
      },
    },
  },
})
class Product extends ProductBase {}

const VariantBase = ModelFactory.defineEntity({
  table: variantTable,
  relations: () => {
    return {
      product: one(productTable),
      options: many(optionTable, { relationName: 'variant' }),
    };
  },
});

@model({
  name: VARIANT_TABLE,
  type: 'entity',
  settings: {
    access: { through: ScopeThrough.of({ entity: VariantBase, relation: 'product' }) },
  },
})
class Variant extends VariantBase {}

const OptionBase = ModelFactory.defineEntity({
  table: optionTable,
  relations: () => {
    return { variant: one(variantTable) };
  },
});

@model({
  name: OPTION_TABLE,
  type: 'entity',
  settings: {
    access: { through: ScopeThrough.of({ entity: OptionBase, relation: 'variant' }) },
  },
})
class Option extends OptionBase {}

/** drizzle runs the relational query API on the relations it is given with the tables. */
const relationsOf = (opts: {
  source: typeof productTable | typeof variantTable | typeof optionTable;
  entity: {
    relationDefinitions:
      | Parameters<typeof RelationDeclarations.toRelationConfigs>[0]['relations']
      | undefined;
  };
}) => {
  return RelationsFactory.create({
    source: opts.source,
    relations: RelationDeclarations.toRelationConfigs({
      relations: opts.entity.relationDefinitions ?? {},
    }),
  }).relations;
};

@datasource({ driver: LibSqlDriver })
class ThroughSqliteDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client }) {
    super({
      name: ThroughSqliteDataSource.name,
      config: { url: ':memory:' },
      schema: {
        [PRODUCT_TABLE]: productTable,
        [VARIANT_TABLE]: variantTable,
        [OPTION_TABLE]: optionTable,
        productRelations: relationsOf({ source: productTable, entity: ProductBase }),
        variantRelations: relationsOf({ source: variantTable, entity: VariantBase }),
        optionRelations: relationsOf({ source: optionTable, entity: OptionBase }),
      },
    });

    this.client = opts.client;
  }

  override configure(): TValueOrPromise<void> {}
}

let client: Client;
let products: DefaultSqliteRepository<typeof productTable>;
let variants: DefaultSqliteRepository<typeof variantTable>;
let options: DefaultSqliteRepository<typeof optionTable>;

beforeAll(async () => {
  client = createClient({ url: ':memory:' });
  await client.executeMultiple(`
    CREATE TABLE ${PRODUCT_TABLE} (id integer primary key autoincrement, merchant_id text not null, name text not null);
    CREATE TABLE ${VARIANT_TABLE} (id integer primary key autoincrement, product_id integer not null references ${PRODUCT_TABLE}(id), name text not null);
    CREATE TABLE ${OPTION_TABLE} (id integer primary key autoincrement, variant_id integer not null references ${VARIANT_TABLE}(id), name text not null);
  `);

  const dataSource = new ThroughSqliteDataSource({ client });

  products = new DefaultSqliteRepository<typeof productTable>(dataSource, {
    entityClass: Product,
  });
  variants = new DefaultSqliteRepository<typeof variantTable>(dataSource, {
    entityClass: Variant,
  });
  options = new DefaultSqliteRepository<typeof optionTable>(dataSource, {
    entityClass: Option,
  });
});

afterAll(() => {
  client.close();
});

/** Products 1 and 2 belong to m1, product 3 to m2. Each product has a variant, each variant an option. */
beforeEach(async () => {
  merchant = 'm1';
  await client.executeMultiple(`
    DELETE FROM ${OPTION_TABLE};
    DELETE FROM ${VARIANT_TABLE};
    DELETE FROM ${PRODUCT_TABLE};
    DELETE FROM sqlite_sequence;
    INSERT INTO ${PRODUCT_TABLE} (merchant_id, name) VALUES ('m1', 'p1'), ('m1', 'p2'), ('m2', 'p3');
    INSERT INTO ${VARIANT_TABLE} (product_id, name) VALUES (1, 'v1'), (2, 'v2'), (3, 'v3');
    INSERT INTO ${OPTION_TABLE} (variant_id, name) VALUES (1, 'o1'), (2, 'o2'), (3, 'o3');
  `);
});

const names = (rows: Array<{ name: string }>): string[] => {
  return rows
    .map((row) => {
      return row.name;
    })
    .sort();
};

describe('access.through on SQLite', () => {
  test('a child is scoped by its parent, at one hop and at two', async () => {
    const listedVariants = await variants.find({ filter: {} });
    const listedOptions = await options.find({ filter: {} });
    const foreign = await variants.findById({ id: 3 });

    expect(names(listedVariants)).toEqual(['v1', 'v2']);
    expect(names(listedOptions)).toEqual(['o1', 'o2']);
    expect(foreign ?? null).toBeNull();
  });

  test('the parent scopes itself', async () => {
    const listed = await products.find({ filter: {} });

    expect(names(listed)).toEqual(['p1', 'p2']);
  });

  test('UNRESTRICTED and an unresolved scope come from the parent', async () => {
    merchant = ScopeFilters.UNRESTRICTED;
    const unrestricted = await options.find({ filter: {} });

    merchant = null;
    const unresolved = await options.find({ filter: {} });

    expect(names(unrestricted)).toEqual(['o1', 'o2', 'o3']);
    expect(unresolved).toEqual([]);
  });

  test('a system frame leaves a missing parent to the database, not to the scope', async () => {
    const previous = globalThis.ignisExecutionRunner;
    globalThis.ignisExecutionRunner = {
      read: () => {
        return { mode: ExecutionModes.SYSTEM, reason: 'test', values: {} };
      },
      capture: () => {
        return { values: {} };
      },
      run: (run) => {
        return run.task();
      },
      runFrame: (run) => {
        return run.task();
      },
    };
    const [outcome] = await Promise.allSettled([
      variants.create({ data: { productId: 999, name: 'orphan' } }),
    ]);
    globalThis.ignisExecutionRunner = previous;

    expect(outcome).not.toMatchObject({ status: 'rejected', reason: { statusCode: 403 } });
  });

  test('an included relation applies its own through scope', async () => {
    const scoped = await variants.find({
      filter: { include: [{ relation: 'options' }], order: ['id asc'] },
    });

    expect(
      scoped.map((row) => {
        return relatedOf({ row, relation: 'options' }).map((item) => {
          return item.name;
        });
      }),
    ).toEqual([['o1'], ['o2']]);
  });
});

/** The text of the error a write raised, or '' when it went through. */
const refusal = async (write: () => Promise<unknown>): Promise<string> => {
  try {
    await write();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  return '';
};

const variantNames = async (): Promise<string[]> => {
  const { rows } = await client.execute(`SELECT name FROM ${VARIANT_TABLE} ORDER BY id`);

  return rows.map((row) => {
    return String(row.name);
  });
};

describe('a write to a through model on SQLite', () => {
  test('a create names a parent the caller may reach; a foreign and a missing parent give the same refusal', async () => {
    await variants.create({ data: { productId: 1, name: 'v-new' } });
    const foreign = await refusal(() => {
      return variants.create({ data: { productId: 3, name: 'x' } });
    });
    const missing = await refusal(() => {
      return variants.create({ data: { productId: 999, name: 'x' } });
    });
    const nameless = await refusal(() => {
      // @ts-expect-error `productId` is required; a caller that leaves it out must be refused
      return variants.create({ data: { name: 'x' } });
    });

    const result = await variantNames();
    expect(result).toEqual(['v1', 'v2', 'v3', 'v-new']);
    expect(foreign).toContain('write refused by the access scope');
    expect(missing).toBe(foreign);
    expect(nameless).toBe(foreign);
  });

  test('a batch with one foreign parent writes nothing', async () => {
    const message = await refusal(() => {
      return variants.createAll({
        data: [
          { productId: 1, name: 'a' },
          { productId: 3, name: 'b' },
        ],
      });
    });

    expect(message).toContain('write refused by the access scope');
    const result2 = await variantNames();
    expect(result2).toEqual(['v1', 'v2', 'v3']);
  });

  test('an update and a delete reach only the rows the parent scope allows', async () => {
    await variants.updateBy({
      where: {},
      data: { name: 'renamed' },
      options: { force: true, shouldReturn: false },
    });
    const afterUpdate = await variantNames();

    await client.execute(`DELETE FROM ${OPTION_TABLE}`);
    await variants.deleteBy({ where: {}, options: { shouldReturn: false, force: true } });
    const afterDelete = await variantNames();

    expect(afterUpdate).toEqual(['renamed', 'renamed', 'v3']);
    expect(afterDelete).toEqual(['v3']);
  });

  test('moving a row to a foreign parent is refused', async () => {
    const message = await refusal(() => {
      return variants.updateById({ id: 1, data: { productId: 3 } });
    });

    expect(message).toContain('write refused by the access scope');
  });

  test('SQLite cannot lock a row, so the check asks for no lock', async () => {
    const select = spyOn(variants['queryExecutor'], 'select');

    await variants.create({ data: { productId: 1, name: 'unlocked' } });

    expect(select.mock.calls.length).toBeGreaterThan(0);
    expect(
      select.mock.calls.every(([opts]) => {
        return opts.lock === undefined;
      }),
    ).toBe(true);
    select.mockRestore();
  });
});

describe('upsert on a through model', () => {
  const variantRows = async (): Promise<Array<{ id: number; productId: number; name: string }>> => {
    const { rows } = await client.execute(
      `SELECT id, product_id, name FROM ${VARIANT_TABLE} ORDER BY id`,
    );

    return rows.map((row) => {
      return {
        id: Number(row.id),
        productId: Number(row.product_id),
        name: String(row.name),
      };
    });
  };

  const expectDenied = async (task: () => Promise<unknown>) => {
    const before = await variantRows();
    const error = await RejectionUtility.rejectionOf({ task: task() });
    const after = await variantRows();

    expect(ApplicationError.isApplicationError(error) ? error.statusCode : undefined).toBe(403);
    expect(error instanceof Error ? error.message : String(error)).toContain(
      'write refused by the access scope',
    );
    expect(after).toEqual(before);
  };

  test("a variant of another merchant's product is not overwritten by upserting on its id", async () => {
    await expectDenied(() => {
      return variants.upsert({ data: { id: 3, productId: 1, name: 'stolen' } });
    });
  });

  test("a new variant under another merchant's product is refused, and nothing is written", async () => {
    // The update branch writes no parent key, so only the CREATE guard can refuse the new row.
    await expectDenied(() => {
      return variants.upsert({ data: { id: 99, productId: 3, name: 'new' }, update: ['name'] });
    });
  });

  test("my variant cannot be moved under another merchant's product", async () => {
    await expectDenied(() => {
      return variants.upsert({ data: { id: 1, productId: 3, name: 'moved' } });
    });
  });

  test('a variant of my own product is updated through its id, in one owned transaction', async () => {
    const begin = spyOn(variants, 'beginTransaction');

    const rs = await variants.upsert({ data: { id: 1, productId: 2, name: 'moved' } });

    expect(begin).toHaveBeenCalledTimes(1);
    begin.mockRestore();
    expect(rs.count).toBe(1);
    expect(rs.data).toMatchObject({ id: 1, productId: 2, name: 'moved' });
  });
});
