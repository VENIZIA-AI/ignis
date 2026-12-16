import { AbstractEntity, MetadataRegistry, model } from '@venizia/ignis-kernel';
import { afterEach, describe, expect, test, beforeEach, afterAll } from 'bun:test';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import { ScopeFilterUtility } from '@/common';
import { BaseRelationalEntity } from '@/relational/core/models';
import { ScopeThroughLink } from '@/relational/core/scope/through';
import { useExecutionRunner } from '../testing/execution-runner';

/**
 * Two `@model` classes on one table, each under its own name: a lookup by schema answers for neither, so a relation to the
 * table cannot be told to one model. The boot refuses it, and an include through it is refused.
 */
const sharedTable = pgTable('shared_table_items', {
  id: serial('id').primaryKey(),
  name: text('name'),
});
const registry = MetadataRegistry.getInstance();

const scoped = {
  access: {
    resolve: () => {
      return { name: 'x' };
    },
  },
};

afterEach(() => {
  registry.clearAll();
});

beforeEach(() => {
  return useExecutionRunner({ isInstalled: true });
});
afterAll(() => {
  return useExecutionRunner({ isInstalled: false });
});

describe('two model classes on one table', () => {
  test('are marked, and the lookup by schema answers for neither', () => {
    @model({ type: 'entity', settings: scoped })
    class First extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    @model({ type: 'entity' })
    class Second extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    expect(registry.models.get({ name: 'First' })?.target).toBe(First);
    expect(registry.models.get({ name: 'Second' })?.target).toBe(Second);
    expect(registry.models.getBySchema({ schema: sharedTable })).toBeUndefined();
    expect(registry.models.isShared({ schema: sharedTable })).toBe(true);
    expect(() => {
      return ScopeThroughLink.entryOf({ schema: sharedTable });
    }).toThrow(/An include through table 'shared_table_items' is refused/);
  });

  test('a third class cannot take the claim back', () => {
    for (const label of ['A', 'B', 'C']) {
      @model({ name: `shared_${label}`, type: 'entity' })
      class Entry extends BaseRelationalEntity<typeof sharedTable> {
        static override schema = sharedTable;
      }

      expect(Entry.name).toBe('Entry');
    }

    expect(registry.models.getBySchema({ schema: sharedTable })).toBeUndefined();
  });

  test('the boot check refuses the table when one of its classes has an access', () => {
    @model({ type: 'entity', settings: scoped })
    class Owner extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    @model({ type: 'entity' })
    class Twin extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    expect(Owner.name).toBe('Owner');
    expect(Twin.name).toBe('Twin');
    expect(() => {
      return ScopeFilterUtility.assertScopeFilterSupported({});
    }).toThrow(/two model classes share a table.*shared_table_items/s);
  });

  test('two classes with no access between them are fine, and so is one class', () => {
    @model({ type: 'entity' })
    class Plain1 extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    @model({ type: 'entity' })
    class Plain2 extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    expect(Plain1.name).toBe('Plain1');
    expect(Plain2.name).toBe('Plain2');
    expect(() => {
      return ScopeFilterUtility.assertScopeFilterSupported({});
    }).not.toThrow();

    registry.clearAll();

    @model({ type: 'entity', settings: scoped })
    class Alone extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    expect(ScopeThroughLink.entryOf({ schema: sharedTable })?.target).toBe(Alone);
    expect(() => {
      return ScopeFilterUtility.assertScopeFilterSupported({});
    }).not.toThrow();
  });

  describe('two classes on one table under different registry names', () => {
    const product = pgTable('Product', { id: serial('id').primaryKey(), name: text('name') });

    const declarePlain = () => {
      @model({ name: 'Product', type: 'entity' })
      class Product extends BaseRelationalEntity<typeof product> {
        static override schema = product;
      }

      return Product;
    };

    const declareScoped = () => {
      @model({ type: 'entity', name: 'MerchantProduct', settings: scoped })
      class MerchantProduct extends BaseRelationalEntity<typeof product> {
        static override schema = product;
      }

      return MerchantProduct;
    };

    test.each([
      ['the plain class first', [declarePlain, declareScoped]],
      ['the scoped class first', [declareScoped, declarePlain]],
    ])('the boot refuses it, %s', (_label, order) => {
      for (const declare of order) {
        expect(declare().name.length).toBeGreaterThan(0);
      }

      expect(() => {
        return ScopeFilterUtility.assertScopeFilterSupported({});
      }).toThrow(/two model classes share a table.*MerchantProduct/s);
    });

    test('the scoped class alone, under another registry name than its table, is fine', () => {
      declareScoped();

      expect(() => {
        return ScopeFilterUtility.assertScopeFilterSupported({});
      }).not.toThrow();
    });
  });

  test('the same name on two classes is refused at registration, not at boot', () => {
    @model({ name: 'twin_name', type: 'entity' })
    class Held extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    const declare = () => {
      @model({ name: 'twin_name', type: 'entity' })
      class Taker extends BaseRelationalEntity<typeof sharedTable> {
        static override schema = sharedTable;
      }

      return Taker;
    };

    expect(declare).toThrow(
      "The name 'twin_name' is held by Held and cannot also be given to Taker",
    );
    expect(registry.models.get({ name: 'twin_name' })?.target).toBe(Held);
  });

  test('a model whose access names its table, and a class of another name on it, must not boot', () => {
    const posts = pgTable('shared_posts', { id: serial('id').primaryKey() });

    @model({ name: 'posts', type: 'entity', settings: scoped })
    class Scoped extends BaseRelationalEntity<typeof posts> {
      static override schema = posts;
    }

    @model({ type: 'entity' })
    class PostAdmin extends BaseRelationalEntity<typeof posts> {
      static override schema = posts;
    }

    expect(Scoped.name).toBe('Scoped');
    expect(PostAdmin.name).toBe('PostAdmin');
    expect(() => {
      return ScopeFilterUtility.assertScopeFilterSupported({});
    }).toThrow(
      'two model classes share a table, and one has settings.access | tables: posts (table shared_posts)',
    );
  });

  test('a table that no model claims has no entry, and a table named like a model does not borrow its entry', () => {
    const lonely = pgTable('lonely_table', { id: serial('id').primaryKey() });
    const named = pgTable('named_like', { id: serial('id').primaryKey() });

    @model({ name: 'named_like', type: 'entity', settings: scoped })
    class Elsewhere extends BaseRelationalEntity<typeof sharedTable> {
      static override schema = sharedTable;
    }

    expect(Elsewhere.name).toBe('Elsewhere');
    expect(ScopeThroughLink.entryOf({ schema: lonely })).toBeUndefined();
    expect(ScopeThroughLink.entryOf({ schema: named })).toBeUndefined();
  });

  test('a model class registered by hand, with no schema, is unaffected', () => {
    registry.models.register({
      target: class Manual extends AbstractEntity {
        getSchema<T = unknown>(): T {
          return {} as T;
        }
      },
      metadata: { type: 'entity' },
    });

    expect(() => {
      return ScopeFilterUtility.assertScopeFilterSupported({});
    }).not.toThrow();
  });
});
