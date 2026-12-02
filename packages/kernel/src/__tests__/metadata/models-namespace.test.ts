import { AbstractEntity } from '@/base/models';
import { AuthorizeModelFormats, MetadataRegistry } from '@/helpers/inversion';
import { RelationBuilderRegistry } from '@/helpers/inversion/common/relation-builder.registry';
import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';

const { models } = MetadataRegistry.getInstance();

class Account extends AbstractEntity {
  static schema = { table: 'accounts' };

  getSchema<T = unknown>(): T {
    return {} as T;
  }
}

class Invoice extends AbstractEntity {
  static schema = { table: 'invoices' };

  getSchema<T = unknown>(): T {
    return {} as T;
  }
}

class Twin extends AbstractEntity {
  static schema = Account.schema;

  getSchema<T = unknown>(): T {
    return {} as T;
  }
}

describe('MetadataRegistry.models', () => {
  afterEach(() => {
    models.reset();
  });

  test('register stores an entry by name, by schema and as class metadata', () => {
    models.register({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });

    expect(models.get({ name: 'nsAccount' })?.target).toBe(Account);
    expect(models.getBySchema({ schema: Account.schema })?.target).toBe(Account);
    expect(models.metadata({ target: Account })?.name).toBe('nsAccount');
    expect(models.get({ name: 'Account' })).toBeUndefined();
    expect(models.list().get('nsAccount')).toBe(models.get({ name: 'nsAccount' }));
  });

  test('two classes on one schema leave no model for the schema and mark it shared', () => {
    models.register({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });
    models.register({ target: Twin, metadata: { name: 'nsTwin', type: 'entity' } });

    expect(models.getBySchema({ schema: Account.schema })).toBeUndefined();
    expect(models.isShared({ schema: Account.schema })).toBe(true);
    expect(models.isShared({ schema: Invoice.schema })).toBe(false);
  });

  test('a name held by another class is refused with a 500', () => {
    models.register({ target: Account, metadata: { name: 'nsStatus', type: 'entity' } });

    let refused: unknown;

    try {
      models.register({ target: Invoice, metadata: { name: 'nsStatus', type: 'entity' } });
    } catch (error) {
      refused = error;
    }

    expect(Reflect.get(Object(refused), 'statusCode')).toBe(
      HTTP.ResultCodes.RS_5.InternalServerError,
    );
  });

  test('a subclass on the same schema takes the name over and stays the model of the schema', () => {
    class AccountV2 extends Account {}

    models.register({ target: Account, metadata: { name: 'nsOverride', type: 'entity' } });
    models.register({ target: AccountV2, metadata: { name: 'nsOverride', type: 'entity' } });

    expect(models.get({ name: 'nsOverride' })?.target).toBe(AccountV2);
    expect(models.getBySchema({ schema: Account.schema })?.target).toBe(AccountV2);
    expect(models.isShared({ schema: Account.schema })).toBe(false);
  });

  test('a subclass on another schema does not take the name over', () => {
    class Other extends Account {
      static override schema = { table: 'other' };
    }

    models.register({ target: Account, metadata: { name: 'nsKept', type: 'entity' } });

    expect(() =>
      models.register({ target: Other, metadata: { name: 'nsKept', type: 'entity' } }),
    ).toThrow("The name 'nsKept' is held by");
    expect(models.get({ name: 'nsKept' })?.target).toBe(Account);
  });

  test('metadata is read along the prototype chain', () => {
    class Child extends Account {}

    models.register({ target: Account, metadata: { name: 'nsParent', type: 'entity' } });

    expect(models.metadata({ target: Child })).toBe(models.metadata({ target: Account }));
  });

  test('a third class on a shared schema cannot take the claim back', () => {
    class Third extends AbstractEntity {
      static schema = Account.schema;

      getSchema<T = unknown>(): T {
        return {} as T;
      }
    }

    models.register({ target: Account, metadata: { name: 'nsOne', type: 'entity' } });
    models.register({ target: Twin, metadata: { name: 'nsTwo', type: 'entity' } });
    models.register({ target: Third, metadata: { name: 'nsThree', type: 'entity' } });

    expect(models.getBySchema({ schema: Account.schema })).toBeUndefined();
    expect(models.isShared({ schema: Account.schema })).toBe(true);
  });

  test('relations are built once from the resolver and cached on the entry', () => {
    const previous = RelationBuilderRegistry.resolve();
    let built = 0;

    RelationBuilderRegistry.set({
      builder: (opts) => {
        built += 1;

        return { relations: { source: opts.source, relations: opts.relations } };
      },
    });

    try {
      const entry = { schema: { table: 'rel' }, relationsResolver: () => ['one'] };

      expect(models.relations({ entry })).toEqual({ source: entry.schema, relations: ['one'] });
      expect(models.relations({ entry })).toBe(models.relations({ entry }));
      expect(built).toBe(1);
      expect(models.relations({ entry: { schema: entry.schema } })).toBeUndefined();
    } finally {
      if (previous) {
        RelationBuilderRegistry.set({ builder: previous });
      }
    }
  });

  test('relations refuse to drop declared relations when no builder is installed', () => {
    const previous = RelationBuilderRegistry.resolve();
    const slot = Reflect.get(
      globalThis,
      Symbol.for(`@venizia/ignis-kernel:${RelationBuilderRegistry.SINGLETON_REAL_KEY}`),
    );
    Reflect.set(slot, 'builder', undefined);

    try {
      expect(() =>
        models.relations({ entry: { schema: {}, relationsResolver: () => ['one'] } }),
      ).toThrow('no relation builder is registered');
    } finally {
      Reflect.set(slot, 'builder', previous);
    }
  });

  test('an invalid authorize format is refused, by the registry and by the flat members', () => {
    const registry = MetadataRegistry.getInstance();
    const invalid = { format: 'arr' };

    expect(() => Reflect.apply(models.authorize.principals, models.authorize, [invalid])).toThrow(
      'Invalid format',
    );
    expect(() => Reflect.apply(models.authorize.settings, models.authorize, [invalid])).toThrow(
      'Invalid format',
    );
    expect(() => Reflect.apply(registry.getAuthorizeModelPrincipals, registry, [invalid])).toThrow(
      'Invalid format',
    );
    expect(() => Reflect.apply(registry.getAuthorizeModelSettings, registry, [invalid])).toThrow(
      'Invalid format',
    );
  });

  test('the flat authorize members return what the registry returns', () => {
    const registry = MetadataRegistry.getInstance();
    models.register({
      target: Account,
      metadata: { name: 'nsFlat', type: 'entity', settings: { authorize: { principal: 'flat' } } },
    });

    expect(registry.getAuthorizeModelPrincipals({ format: 'record' })).toEqual({ nsFlat: 'flat' });
    expect(registry.getAuthorizeModelSettings({ format: 'array' })).toEqual(
      models.authorize.settings({ format: AuthorizeModelFormats.ARRAY }),
    );
    expect(registry.getAuthorizeModelSettings({ format: 'record' })).toEqual(
      models.authorize.settings({ format: AuthorizeModelFormats.RECORD }),
    );
    expect(registry.getModelAuthorizeSettings({ name: 'nsFlat' })).toEqual({ principal: 'flat' });
    expect(registry.getModelAuthorizeSettings({ name: 'missing' })).toBeUndefined();
  });

  test('a target that is not a class is refused', () => {
    const notAClass = () => undefined;

    expect(() =>
      models.register({ target: notAClass, metadata: { name: 'nsNotClass', type: 'entity' } }),
    ).toThrow('is not a class');
    expect(models.get({ name: 'nsNotClass' })).toBeUndefined();
  });

  test('keyOf is the registered name, else the class name', () => {
    models.register({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });

    expect(models.keyOf({ modelClass: Account })).toBe('nsAccount');
    expect(models.keyOf({ modelClass: Invoice })).toBe('Invoice');
  });

  test('authorize lists the principals and settings of the models that declare one', () => {
    models.register({
      target: Account,
      metadata: {
        name: 'nsAccount',
        type: 'entity',
        settings: { authorize: { principal: 'acct' } },
      },
    });
    models.register({ target: Invoice, metadata: { name: 'nsInvoice', type: 'entity' } });

    expect(models.authorize.principals({ format: AuthorizeModelFormats.ARRAY })).toEqual(['acct']);
    expect(models.authorize.principals({ format: AuthorizeModelFormats.RECORD })).toEqual({
      nsAccount: 'acct',
    });
    expect(
      models.authorize.settings({ format: AuthorizeModelFormats.ARRAY }).map((item) => item.name),
    ).toEqual(['nsAccount']);
    expect(
      Object.keys(models.authorize.settings({ format: AuthorizeModelFormats.RECORD })),
    ).toEqual(['nsAccount']);
  });

  test('remove drops one name and reset drops all of them, with the schema claims', () => {
    models.register({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });
    models.register({ target: Invoice, metadata: { name: 'nsInvoice', type: 'entity' } });
    models.remove({ name: 'nsAccount' });

    expect([...models.list().keys()]).toEqual(['nsInvoice']);

    models.reset();

    expect(models.list().size).toBe(0);
    expect(models.getBySchema({ schema: Invoice.schema })).toBeUndefined();
  });

  test('the flat members answer from the same store until they are removed', () => {
    const registry = MetadataRegistry.getInstance();
    registry.registerModel({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });

    expect(registry.getModelEntry({ name: 'nsAccount' })).toBe(models.get({ name: 'nsAccount' }));
    expect(registry.getModelEntryBySchema({ schema: Account.schema })).toBe(
      models.getBySchema({ schema: Account.schema }),
    );
    expect(registry.getAllModels()).toBe(models.list());
    expect(registry.getModelMetadata({ target: Account })).toBe(
      models.metadata({ target: Account }),
    );
    expect(registry.resolveModelKey({ modelClass: Account })).toBe('nsAccount');
    expect(registry.getAuthorizeModelPrincipals({ format: 'array' })).toEqual([]);
  });

  test('clearAll empties the models', () => {
    models.register({ target: Account, metadata: { name: 'nsAccount', type: 'entity' } });
    MetadataRegistry.getInstance().clearAll();

    expect(models.list().size).toBe(0);
  });
});
