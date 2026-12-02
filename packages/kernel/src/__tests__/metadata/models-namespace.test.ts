import { AbstractEntity } from '@/base/models';
import { AuthorizeModelFormats, MetadataRegistry } from '@/helpers/inversion';
import { afterEach, describe, expect, test } from 'bun:test';

const { models } = MetadataRegistry.getInstance();

class Account extends AbstractEntity {
  static schema = { kind: 'accounts' };

  getSchema<T = unknown>(): T {
    return {} as T;
  }
}

class Invoice extends AbstractEntity {
  static schema = { kind: 'invoices' };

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
    models.register({ target: Account, metadata: { name: 'nsHeld', type: 'entity' } });

    expect(() =>
      models.register({ target: Invoice, metadata: { name: 'nsHeld', type: 'entity' } }),
    ).toThrow("The name 'nsHeld' is held by");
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
