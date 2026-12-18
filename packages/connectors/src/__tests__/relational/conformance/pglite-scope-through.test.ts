import type { PGlite } from '@electric-sql/pglite';
import { isSQLWrapper } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { TNullable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  datasource,
  model,
  ScopeFilters,
  ScopeThrough,
  type TScopeOperation,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { Rejection } from '@venizia/dev-configs/testing';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { integer, pgTable, serial, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { RelationsFactory } from '#src/relational/core/models/relation-factory';
import {
  many,
  ModelFactory,
  one,
  RelationDeclaration,
} from '#src/relational/postgres/models/index';
import { PGliteDefaultRepository } from './pglite-repositories.ts';
import { relatedOf } from './related-rows.ts';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';

/**
 * `access.through`: a child with only a foreign key is scoped by the parent's own `access`. Option goes
 * through Variant, Variant through Product (two hops); only Product knows the merchant. Run against a
 * real Postgres engine (PGlite).
 */
const PRODUCT_TABLE = 'through_product';

const VARIANT_TABLE = 'through_variant';

const OPTION_TABLE = 'through_option';

const productTable = pgTable(PRODUCT_TABLE, {
  id: serial('id').primaryKey(),
  merchantId: text('merchant_id').notNull(),
  name: text('name').notNull(),
});

const variantTable = pgTable(VARIANT_TABLE, {
  id: serial('id').primaryKey(),
  productId: integer('product_id')
    .notNull()
    .references((): AnyPgColumn => {
      return productTable.id;
    }),
  /** A stale copy of the tenant, deliberately wrong: the scope must never read it. */
  merchantId: text('merchant_id'),
  name: text('name').notNull(),
});

const optionTable = pgTable(OPTION_TABLE, {
  id: serial('id').primaryKey(),
  variantId: integer('variant_id')
    .notNull()
    .references((): AnyPgColumn => {
      return variantTable.id;
    }),
  name: text('name').notNull(),
});

/** What Product's resolver answers now; the children never see it directly. */
let merchant: TNullable<string> | typeof ScopeFilters.UNRESTRICTED = 'm1';

let operations: TScopeOperation[] = [];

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
      resolve: ({ operation }) => {
        operations.push(operation);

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
  type: 'entity',
  settings: {
    access: { through: ScopeThrough.of({ entity: OptionBase, relation: 'variant' }) },
    query: { filter: { where: { name: { neq: 'o-hidden' } } } },
  },
})
class Option extends OptionBase {}

/** drizzle runs the relational query API on the relations it is given with the tables. */
const relationsOf = (opts: {
  source: typeof productTable | typeof variantTable | typeof optionTable;
  entity: {
    relationDefinitions:
      | Parameters<typeof RelationDeclaration.toConfigs>[0]['relations']
      | undefined;
  };
}) => {
  return RelationsFactory.create({
    source: opts.source,
    relations: RelationDeclaration.toConfigs({
      relations: opts.entity.relationDefinitions ?? {},
    }),
  }).relations;
};

@datasource({ driver: PGliteDriver })
class ThroughDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite }) {
    super({
      name: ThroughDataSource.name,
      config: {},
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

  override getConnectionString(): TValueOrPromise<string> {
    return 'pglite://memory';
  }

  endDriver(): Promise<void> {
    return this.resolveDriver().end();
  }
}

let client: PGlite;

let dataSource: ThroughDataSource;

let products: PGliteDefaultRepository<typeof productTable>;

let variants: PGliteDefaultRepository<typeof variantTable>;

let options: PGliteDefaultRepository<typeof optionTable>;

beforeAll(async () => {
  client = EmptyPGlite.create();
  await client.waitReady;
  await client.exec(`
    CREATE TABLE through_product (id serial primary key, merchant_id text not null, name text not null);
    CREATE TABLE through_variant (id serial primary key, product_id integer not null references through_product(id), merchant_id text, name text not null);
    CREATE TABLE through_option (id serial primary key, variant_id integer not null references through_variant(id), name text not null);
  `);

  dataSource = new ThroughDataSource({ client });
  products = new PGliteDefaultRepository<typeof productTable>(dataSource, {
    entityClass: Product,
  });
  variants = new PGliteDefaultRepository<typeof variantTable>(dataSource, {
    entityClass: Variant,
  });
  options = new PGliteDefaultRepository<typeof optionTable>(dataSource, {
    entityClass: Option,
  });
});

afterAll(async () => {
  await dataSource.endDriver();
});

/** Products 1 and 2 belong to m1, product 3 to m2. Each product has a variant, each variant an option. */
beforeEach(async () => {
  merchant = 'm1';
  operations = [];
  await client.exec(`
    TRUNCATE through_option, through_variant, through_product RESTART IDENTITY;
    INSERT INTO through_product (merchant_id, name) VALUES ('m1', 'p1'), ('m1', 'p2'), ('m2', 'p3');
    INSERT INTO through_variant (product_id, merchant_id, name) VALUES (1, 'm2', 'v1'), (2, 'm2', 'v2'), (3, 'm1', 'v3');
    INSERT INTO through_option (variant_id, name) VALUES (1, 'o1'), (2, 'o2'), (3, 'o3'), (1, 'o-hidden');
  `);
});

/** The `inSql` subquery a `through` scope puts on the foreign key column `productId`. */
const scopeSubquery = (scope: unknown) => {
  const productId: unknown =
    typeof scope === 'object' && scope !== null ? Reflect.get(scope, 'productId') : undefined;
  const inSql: unknown =
    typeof productId === 'object' && productId !== null
      ? Reflect.get(productId, 'inSql')
      : undefined;

  if (!isSQLWrapper(inSql)) {
    throw new Error('expected the scope to hold a subquery on productId');
  }

  return inSql.getSQL();
};

const names = (rows: Array<{ name: string }>): string[] => {
  return rows
    .map((row) => {
      return row.name;
    })
    .sort();
};

describe('a child is scoped by its parent', () => {
  test('find, findOne, findById and count see only the caller merchant', async () => {
    const listed = await variants.find({ filter: {} });
    const foreignByName = await variants.findOne({ filter: { where: { name: 'v3' } } });
    const foreignById = await variants.findById({ id: 3 });
    const ownById = await variants.findById({ id: 1 });
    const counted = await variants.count({ where: {} });

    expect(names(listed)).toEqual(['v1', 'v2']);
    expect(foreignByName ?? null).toBeNull();
    expect(foreignById ?? null).toBeNull();
    expect(ownById?.name).toBe('v1');
    expect(counted.count).toBe(2);
  });

  test('two hops: an option is scoped through its variant and that variant through its product', async () => {
    const ofFirstMerchant = await options.find({ filter: {} });
    expect(names(ofFirstMerchant)).toEqual(['o1', 'o2']);

    merchant = 'm2';
    const ofSecondMerchant = await options.find({ filter: {} });
    expect(names(ofSecondMerchant)).toEqual(['o3']);
  });

  test('the caller where is ANDed with the scope', async () => {
    const matching = await variants.find({ filter: { where: { name: 'v1' } } });
    expect(names(matching)).toEqual(['v1']);
    const outOfScope = await variants.find({ filter: { where: { name: 'v3' } } });
    expect(outOfScope).toEqual([]);
  });

  test('the parent resolver receives READ for a read, at every hop', async () => {
    await options.find({ filter: {} });

    expect(operations).toEqual(['read']);
  });

  test('UNRESTRICTED from the parent leaves the child unrestricted', async () => {
    merchant = ScopeFilters.UNRESTRICTED;

    const allVariants = await variants.find({ filter: {} });
    expect(names(allVariants)).toEqual(['v1', 'v2', 'v3']);
    const allOptions = await options.find({ filter: {} });
    expect(names(allOptions)).toEqual(['o1', 'o2', 'o3']);
  });

  test('a parent that cannot resolve a scope matches nothing under the default onMissing', async () => {
    merchant = null;

    const noVariants = await variants.find({ filter: {} });
    expect(noVariants).toEqual([]);
    const noOptions = await options.find({ filter: {} });
    expect(noOptions).toEqual([]);
  });

  test('a child whose foreign key is null is invisible', async () => {
    await client.exec('ALTER TABLE through_variant ALTER COLUMN product_id DROP NOT NULL');
    await client.exec(`INSERT INTO through_variant (product_id, name) VALUES (NULL, 'orphan')`);

    try {
      const visible = await variants.find({ filter: {} });
      expect(names(visible)).toEqual(['v1', 'v2']);
    } finally {
      await client.exec(`DELETE FROM through_variant WHERE name = 'orphan'`);
      await client.exec('ALTER TABLE through_variant ALTER COLUMN product_id SET NOT NULL');
    }
  });

  test('an included relation applies its own through scope', async () => {
    merchant = ScopeFilters.UNRESTRICTED;
    const all = await variants.find({ filter: { include: [{ relation: 'options' }] } });
    expect(all).toHaveLength(3);

    merchant = 'm1';
    const scoped = await variants.find({
      filter: { include: [{ relation: 'options' }], order: ['id asc'] },
    });

    expect(
      scoped.map((row) => {
        return relatedOf({ row, relation: 'options' }).map((option) => {
          return option.name;
        });
      }),
    ).toEqual([['o1'], ['o2']]);
  });
});

describe('what the scope is built from', () => {
  test('the SQL is qualified by table and parameterized, so the child columns cannot capture it', async () => {
    const settings = variants.getAccessSettings();

    if (!settings) {
      throw new Error('expected the Variant model to declare access');
    }

    const scope = variants['queryDialect'].resolveAccessScope({
      settings,
      schema: variantTable,
      operation: 'read',
    });
    const subquery = scopeSubquery(scope);
    const { sql, params } = new PgDialect().sqlToQuery(subquery);

    expect(sql).toBe(
      'select "through_product"."id" from "through_product" where "through_product"."merchant_id" = $1',
    );
    expect(params).toEqual(['m1']);
  });

  test('a child column named like the parent scope column does not change the scope', async () => {
    const listed = await variants.find({ filter: {} });

    expect(names(listed)).toEqual(['v1', 'v2']);
  });

  test('a skipped default filter never lifts the scope', async () => {
    const skipped = await options.find({ filter: {}, options: { shouldSkipDefaultFilter: true } });

    expect(names(skipped)).toEqual(['o-hidden', 'o1', 'o2']);
  });

  test('an include skips the default filter of its relation and keeps the scope', async () => {
    const [first] = await variants.find({
      filter: {
        where: { name: 'v1' },
        include: [{ relation: 'options', shouldSkipDefaultFilter: true }],
      },
    });

    expect(names(relatedOf({ row: first, relation: 'options' }))).toEqual(['o-hidden', 'o1']);
  });

  test('children included from the parent are scoped through it', async () => {
    const listed = await products.find({
      filter: { include: [{ relation: 'variants' }], order: ['id asc'] },
    });

    expect(
      listed.map((row) => {
        return names(relatedOf({ row, relation: 'variants' }));
      }),
    ).toEqual([['v1'], ['v2']]);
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
  const { rows } = await client.query<{ name: string }>(
    'SELECT name FROM through_variant ORDER BY id',
  );

  return rows.map((row) => {
    return row.name;
  });
};

describe('a write to a through model must name a parent the caller may reach', () => {
  test('a create under an in-scope parent is written', async () => {
    await variants.create({ data: { productId: 1, name: 'v-new' } });

    const afterCreate = await variantNames();
    expect(afterCreate).toContain('v-new');
  });

  test('a foreign parent and a missing parent are refused with the same message', async () => {
    const foreign = await refusal(() => {
      return variants.create({ data: { productId: 3, name: 'x' } });
    });
    const missing = await refusal(() => {
      return variants.create({ data: { productId: 999, name: 'x' } });
    });

    expect(foreign).toContain('write refused by the access scope');
    expect(missing).toBe(foreign);
    const afterForeignCreate = await variantNames();
    expect(afterForeignCreate).toEqual(['v1', 'v2', 'v3']);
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
    const afterBatch = await variantNames();
    expect(afterBatch).toEqual(['v1', 'v2', 'v3']);
  });

  test('a null or absent foreign key is refused like a foreign parent', async () => {
    const foreign = await refusal(() => {
      return variants.create({ data: { productId: 3, name: 'x' } });
    });
    const absent = await refusal(() => {
      // @ts-expect-error `productId` is required; a caller that leaves it out must be refused
      return variants.create({ data: { name: 'x' } });
    });
    const empty = await refusal(() => {
      // @ts-expect-error `productId` is not nullable; a caller that sends null must be refused
      return variants.create({ data: { productId: null, name: 'x' } });
    });

    expect(absent).toBe(foreign);
    expect(empty).toBe(foreign);
  });

  test('an update reaches only the rows the parent scope allows', async () => {
    await variants.updateBy({
      where: {},
      data: { name: 'renamed' },
      options: { force: true, shouldReturn: false },
    });

    const afterUpdate = await variantNames();
    expect(afterUpdate).toEqual(['renamed', 'renamed', 'v3']);
  });

  test('an update that moves a row to a foreign parent is refused; to an in-scope parent it works', async () => {
    const toForeign = await refusal(() => {
      return variants.updateById({ id: 1, data: { productId: 3 } });
    });
    const toNull = await refusal(() => {
      // @ts-expect-error `productId` is not nullable; a caller that sends null must be refused
      return variants.updateById({ id: 1, data: { productId: null } });
    });

    expect(toForeign).toContain('write refused by the access scope');
    expect(toNull).toBe(toForeign);

    await variants.updateById({ id: 1, data: { productId: 2 } });
    const { rows } = await client.query<{ productId: number }>(
      'SELECT product_id AS "productId" FROM through_variant WHERE id = 1',
    );

    expect(rows[0].productId).toBe(2);
  });

  test('a delete reaches only the rows the parent scope allows', async () => {
    await client.exec('DELETE FROM through_option');
    await variants.deleteBy({ where: {}, options: { shouldReturn: false, force: true } });

    const afterDelete = await variantNames();
    expect(afterDelete).toEqual(['v3']);
  });

  test('two hops: an option is created under a variant of the caller, not of another merchant', async () => {
    await options.create({ data: { variantId: 1, name: 'o-new' } });
    const foreign = await refusal(() => {
      return options.create({ data: { variantId: 3, name: 'x' } });
    });

    expect(foreign).toContain('write refused by the access scope');
  });

  test('the parent resolver receives the operation of each write', async () => {
    await client.exec('DELETE FROM through_option');
    await variants.create({ data: { productId: 1, name: 'a' } });
    await variants.updateById({ id: 1, data: { productId: 2 } });
    await variants.deleteBy({ where: {}, options: { shouldReturn: false, force: true } });

    // The update names a new parent, so its operation reaches the parent twice: for the new parent and for the rows to change.
    expect(operations).toEqual(['create', 'update', 'update', 'delete']);
  });

  test('an UNRESTRICTED parent still refuses a parent that does not exist', async () => {
    merchant = ScopeFilters.UNRESTRICTED;
    await variants.create({ data: { productId: 3, name: 'admin' } });
    const missing = await refusal(() => {
      return variants.create({ data: { productId: 999, name: 'x' } });
    });

    const afterAdminCreate = await variantNames();
    expect(afterAdminCreate).toContain('admin');
    expect(missing).toContain('write refused by the access scope');
  });

  test('a parent that resolves no scope refuses the write', async () => {
    merchant = null;

    const message = await refusal(() => {
      return variants.create({ data: { productId: 1, name: 'x' } });
    });

    expect(message).toContain('write refused by the access scope');
  });

  test('the check joins the caller transaction: a rollback leaves nothing', async () => {
    const transaction = await variants.beginTransaction();

    await variants.create({ data: { productId: 1, name: 'in-tx' }, options: { transaction } });
    await transaction.rollback();

    const afterRollback = await variantNames();
    expect(afterRollback).toEqual(['v1', 'v2', 'v3']);
  });

  test('a write opens one transaction for the check and the write, unless the caller brings one', async () => {
    const begin = spyOn(variants, 'beginTransaction');

    await variants.create({ data: { productId: 1, name: 'owned' } });
    expect(begin).toHaveBeenCalledTimes(1);

    const transaction = await variants.beginTransaction();
    begin.mockClear();
    await variants.updateById({ id: 1, data: { productId: 2 }, options: { transaction } });
    await transaction.commit();

    expect(begin).not.toHaveBeenCalled();
    begin.mockRestore();
  });

  test('on Postgres the checked parents are read with FOR SHARE', async () => {
    const select = spyOn(variants['queryExecutor'], 'select');

    await variants.create({ data: { productId: 1, name: 'locked' } });

    expect(
      select.mock.calls.some(([opts]) => {
        return opts.lock?.strength === 'share';
      }),
    ).toBe(true);
    select.mockRestore();
  });
});

describe('products still scope themselves', () => {
  test('the parent model works as before', async () => {
    const visible = await products.find({ filter: {} });
    expect(names(visible)).toEqual(['p1', 'p2']);
  });
});

describe('upsert on a through model', () => {
  const variantRows = async (): Promise<Array<{ id: number; productId: number; name: string }>> => {
    const { rows } = await client.query<{ id: number; productId: number; name: string }>(
      'SELECT id, product_id AS "productId", name FROM through_variant ORDER BY id',
    );

    return rows;
  };

  const expectDenied = async (task: () => Promise<unknown>) => {
    const before = await variantRows();
    const error = await Rejection.of({ task: task() });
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
