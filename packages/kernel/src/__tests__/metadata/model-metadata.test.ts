import { model } from '#src/decorators/index';
import { MetadataRegistry } from '#src/helpers/inversion/index';
import type { IModelMetadata } from '#src/helpers/inversion/index';
import { AbstractEntity, ModelTypes } from '#src/models/index';
import { afterEach, describe, expect, test } from 'bun:test';

const registry = MetadataRegistry.getInstance();

afterEach(() => {
  registry.models.reset();
});

let sequence = 0;

/** A fresh class each call, with its own table name: the registry keys models by it. */
const declare = (metadata?: IModelMetadata) => {
  sequence += 1;

  @model({ ...metadata, name: `probe_${sequence}` })
  class Probe extends AbstractEntity {
    getSchema<T>(): T {
      return {} as T;
    }
  }

  return Probe;
};

/** What the registry holds for a model declared with `metadata`: the decorator normalises it. */
const normalize = (metadata: IModelMetadata): IModelMetadata => {
  return registry.models.metadata({ target: declare(metadata) }) ?? {};
};

describe('ModelTypes', () => {
  test('is shaped like RepositoryTypes: a value, a set and isValid', () => {
    expect(ModelTypes.ENTITY).toBe('entity');
    expect(ModelTypes.isValid('entity')).toBe(true);
    expect(ModelTypes.isValid('entity')).toBe(true);
    expect(ModelTypes.isValid('view')).toBe(false);
    expect(ModelTypes.isValid('')).toBe(false);
  });
});

describe('@model - type', () => {
  test('may be left out, and @model() takes no argument at all', () => {
    expect(() => {
      return declare({});
    }).not.toThrow();
    expect(() => {
      @model()
      class Bare extends AbstractEntity {
        getSchema<T>(): T {
          return {} as T;
        }
      }

      return Bare;
    }).not.toThrow();
  });

  test('accepts ModelTypes.ENTITY', () => {
    expect(() => {
      return declare({ type: ModelTypes.ENTITY });
    }).not.toThrow();
  });

  test.each(['view', 'table', ''])('refuses %p at decoration, listing the valid values', (type) => {
    expect(() => {
      return declare({ type: type as never });
    }).toThrow(/Invalid 'type'.*entity/);
  });
});

describe('@model - normalised migration', () => {
  test('neither set: the metadata carries no migration', () => {
    const entry = normalize({ type: ModelTypes.ENTITY });

    expect(entry.type).toBe(ModelTypes.ENTITY);
    expect(entry.migration).toBeUndefined();
    expect('skipMigrate' in entry).toBe(false);
  });

  test('migration alone: use defaults to true and no other field is added', () => {
    const empty = normalize({ migration: {} });
    const off = normalize({ migration: { use: false } });
    const on = normalize({ migration: { use: true } });

    expect(empty.migration).toEqual({ use: true });
    expect(off.migration).toEqual({ use: false });
    expect(on.migration).toEqual({ use: true });
    expect('skipMigrate' in empty).toBe(false);
    expect('skipMigrate' in off).toBe(false);
  });

  test('a use that is not a boolean is refused when the model is declared', () => {
    for (const written of ['{"use":"false"}', '{"use":"true"}', '{"use":0}', '{"use":null}']) {
      expect(() => {
        return declare({ migration: JSON.parse(written) });
      }).toThrow('A toggle must be');
    }
  });

  test('a migration that is not a plain object is refused when the model is declared', () => {
    for (const written of ['false', 'null', 'true', '"off"', '[]']) {
      expect(() => {
        return declare({ migration: JSON.parse(written) });
      }).toThrow(/\[model\]\[Probe\] migration must be a plain object/);
    }

    expect(() => {
      return declare({ migration: Object.create({ use: true }) });
    }).toThrow('migration must be a plain object');
  });

  test('a refused use names the model and the option', () => {
    expect(() => {
      return declare({ migration: JSON.parse('{"use":"false"}') });
    }).toThrow('option: [model][Probe] migration |');
  });

  test('the other metadata is carried through', () => {
    const result = normalize({
      migration: { use: false },
      name: 'Item',
      settings: { properties: { hidden: ['a'] } },
    });

    expect(result.name).toMatch(/^probe_/);
    expect(result.settings).toEqual({ properties: { hidden: ['a'] } });
  });
});

describe('@model - what the public registry holds', () => {
  test('a migration model: the entry carries migration and no skipMigrate', () => {
    const New = declare({ migration: { use: false } });
    const entry = registry.models.metadata({ target: New });

    expect(entry?.migration?.use).toBe(false);
    expect(entry && 'skipMigrate' in entry).toBe(false);
  });

  test('a model that says nothing: no migration field', () => {
    const Plain = declare({ type: ModelTypes.ENTITY });
    const entry = registry.models.metadata({ target: Plain });

    expect(entry?.migration).toBeUndefined();
  });

  test('a consumer can build its migration list from the registry', () => {
    declare({ migration: { use: false } });
    declare({});
    declare({ migration: { use: true } });

    const migrated = [...registry.models.list().values()].filter((entry) => {
      return entry.metadata?.migration?.use !== false;
    });

    expect(migrated).toHaveLength(2);
  });
});
