import { model } from '#src/decorators/index';
import { MetadataRegistry } from '#src/helpers/inversion/index';
import { AbstractEntity } from '#src/models/index';
import { afterEach, describe, expect, test } from 'bun:test';

/**
 * The old `@model` keys are not read any more, and nothing throws for them at runtime. The types are what stops one:
 * a typed `@model({ ... })` that still writes a removed key is an excess property, so it fails the typecheck. Each
 * `@ts-expect-error` below is itself a check: it turns into an error of its own the day the type accepts the key again.
 */
const registry = MetadataRegistry.getInstance();

afterEach(() => {
  registry.models.reset();
});

describe('@model - the removed keys are type errors', () => {
  test('settings.defaultFilter', () => {
    // @ts-expect-error defaultFilter is not a key of IModelSettings: use settings.query.filter
    @model({ settings: { defaultFilter: { where: {} } } })
    class A extends AbstractEntity {
      getSchema<T>(): T {
        return {} as T;
      }
    }

    expect(A).toBeDefined();
  });

  test('settings.defaultLimit', () => {
    // @ts-expect-error defaultLimit is not a key of IModelSettings: use settings.query.limit.default
    @model({ settings: { defaultLimit: 20 } })
    class B extends AbstractEntity {
      getSchema<T>(): T {
        return {} as T;
      }
    }

    expect(B).toBeDefined();
  });

  test('settings.maxLimit', () => {
    // @ts-expect-error maxLimit is not a key of IModelSettings: use settings.query.limit.max
    @model({ settings: { maxLimit: 100 } })
    class C extends AbstractEntity {
      getSchema<T>(): T {
        return {} as T;
      }
    }

    expect(C).toBeDefined();
  });

  test('settings.scopeFilter', () => {
    @model({
      settings: {
        // @ts-expect-error scopeFilter is not a key of IModelSettings: use settings.access
        scopeFilter: {
          resolve: () => {
            return null;
          },
        },
      },
    })
    class D extends AbstractEntity {
      getSchema<T>(): T {
        return {} as T;
      }
    }

    expect(D).toBeDefined();
  });

  test('settings.hiddenProperties', () => {
    const declare = () => {
      // @ts-expect-error hiddenProperties is not a key of IModelSettings: use settings.properties.hidden
      @model({ settings: { hiddenProperties: ['secret'] } })
      class H extends AbstractEntity {
        getSchema<T>(): T {
          return {} as T;
        }
      }

      return H;
    };

    expect(declare).toThrow('hiddenProperties was replaced by properties.hidden');
  });

  test('skipMigrate', () => {
    // @ts-expect-error skipMigrate is not a key of IModelMetadata: use migration: { use: false }
    @model({ skipMigrate: true })
    class E extends AbstractEntity {
      getSchema<T>(): T {
        return {} as T;
      }
    }

    expect(E).toBeDefined();
  });
});

describe('@model - an untyped caller loses the runtime error', () => {
  test('settings read from a variable still throw for hiddenProperties, which would otherwise stop hiding', () => {
    const settings: Record<string, unknown> = { hiddenProperties: ['secret'] };

    expect(() => {
      @model({ settings })
      class Untyped extends AbstractEntity {
        getSchema<T>(): T {
          return {} as T;
        }
      }

      return Untyped;
    }).toThrow('hiddenProperties was replaced by properties.hidden');
  });

  test.each([
    ['defaultFilter', { settings: { defaultFilter: { where: {} } } }],
    ['defaultLimit', { settings: { defaultLimit: 20 } }],
    ['maxLimit', { settings: { maxLimit: 100 } }],
    [
      'scopeFilter',
      {
        settings: {
          scopeFilter: {
            resolve: () => {
              return null;
            },
          },
        },
      },
    ],
    ['skipMigrate', { skipMigrate: true }],
  ])('%s is ignored: the decorator neither throws nor applies it', (_key, metadata) => {
    const declare = () => {
      // An `any`-typed or plain-JavaScript caller reaches the decorator without the type error.
      @model(metadata as never)
      class Untyped extends AbstractEntity {
        getSchema<T>(): T {
          return {} as T;
        }
      }

      return Untyped;
    };

    const target = declare();
    const entry = registry.models.metadata({ target });

    registry.models.remove({ name: 'Untyped' });

    expect(entry?.migration).toBeUndefined();
    expect(entry?.settings?.query).toBeUndefined();
    expect(entry?.settings?.access).toBeUndefined();
  });
});
