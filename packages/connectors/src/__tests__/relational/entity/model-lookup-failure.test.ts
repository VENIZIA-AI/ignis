import { many, ModelFactory, one } from '#src/relational/sqlite/models/index';
import { SqliteFilterBuilder } from '#src/relational/sqlite/query/index';
import { MetadataRegistry, model } from '@venizia/ignis-kernel';
import { describe, expect, spyOn, test } from 'bun:test';
import { integer, sqliteTable } from 'drizzle-orm/sqlite-core';

/** A failed lookup is an error of the query, never a model with fewer settings or no relations. */
const shops = sqliteTable('lookup_shops', { id: integer('id').primaryKey() });

const items = sqliteTable('lookup_items', {
  id: integer('id').primaryKey(),
  shopId: integer('shop_id')
    .notNull()
    .references(() => {
      return shops.id;
    }),
});

const ShopBase = ModelFactory.defineEntity({
  table: shops,
  relations: () => {
    return { items: many(items, { relationName: 'shop' }) };
  },
});

const ItemBase = ModelFactory.defineEntity({
  table: items,
  relations: () => {
    return { shop: one(shops) };
  },
});

@model({ type: 'entity' })
class Shop extends ShopBase {}

@model({ type: 'entity' })
class Item extends ItemBase {}

let calls = 0;

const parents = sqliteTable('lookup_parents', { id: integer('id').primaryKey() });

const children = sqliteTable('lookup_children', { id: integer('id').primaryKey() });

@model({ type: 'entity' })
class LazyParent extends ModelFactory.defineEntity({
  table: parents,
  relations: () => {
    calls += 1;

    if (calls === 1) {
      throw new Error('not ready yet');
    }

    return { children: many(children) };
  },
}) {}

describe('a failed model lookup', () => {
  test('reaches the caller', () => {
    expect([Shop.name, Item.name]).toHaveLength(2);
    const spy = spyOn(MetadataRegistry.getInstance().models, 'getBySchema').mockImplementation(
      () => {
        throw new Error('lookup failed');
      },
    );

    try {
      expect(() => {
        return new SqliteFilterBuilder().resolveHiddenProperties({ schema: items });
      }).toThrow('lookup failed');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('a relations resolver that fails once', () => {
  test('is asked again on the next call', () => {
    const builder = new SqliteFilterBuilder();
    expect(LazyParent.name).toBe('LazyParent');

    expect(() => {
      return builder.resolveRelations({ schema: parents });
    }).toThrow('not ready yet');
    expect(Object.keys(builder.resolveRelations({ schema: parents }))).toEqual(['children']);
  });
});
