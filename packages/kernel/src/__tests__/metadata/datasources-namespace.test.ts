import { AbstractDataSource } from '#src/datasources/index';
import { AbstractEntity } from '#src/models/index';
import { MetadataRegistry } from '#src/helpers/inversion/index';
import { RelationBuilderRegistry } from '#src/helpers/inversion/common/relation-builder.registry';
import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, test } from 'bun:test';

const { datasources, models } = MetadataRegistry.getInstance();

class AlphaSource extends AbstractDataSource {
  async configure(): Promise<void> {}
}

class BetaSource extends AbstractDataSource {
  async configure(): Promise<void> {}
}

class ChildSource extends AlphaSource {}

class Widget extends AbstractEntity {
  static schema = { table: 'widgets' };
  static relations = () => {
    return ['widget-relation'];
  };

  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

class Gadget extends AbstractEntity {
  static schema = { table: 'gadgets' };

  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

class Titled extends AbstractEntity {
  static schema = { table: 'titled' };
  static relations = () => {
    return ['titled-relation'];
  };

  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

class SchemaLess extends AbstractEntity {
  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

/** Installs a relation builder on the realm slot and returns what puts the previous one back, so no builder outlives the test. */
const installBuilder = () => {
  const previous = RelationBuilderRegistry.resolve();
  RelationBuilderRegistry.set({
    builder: (opts) => {
      return { relations: { built: opts.relations } };
    },
  });
  const slot = Reflect.get(
    globalThis,
    Symbol.for(`@venizia/ignis-kernel:${RelationBuilderRegistry.SINGLETON_REAL_KEY}`),
  );

  return () => {
    Reflect.set(slot, 'builder', previous);
  };
};

describe('MetadataRegistry.datasources', () => {
  afterEach(() => {
    datasources.reset();
    models.reset();
  });

  test('a class finds the models attached under it and under a string equal to its name', () => {
    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });
    datasources.attach({ dataSource: 'AlphaSource', modelClass: Gadget });

    expect(datasources.modelClasses({ dataSource: AlphaSource })).toEqual([Widget, Gadget]);
    expect(datasources.modelClasses({ dataSource: 'AlphaSource' })).toEqual([Gadget]);
    expect(datasources.modelClasses({ dataSource: BetaSource })).toEqual([]);
  });

  test('a model attached twice to one datasource is listed once', () => {
    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });
    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });
    datasources.attach({ dataSource: 'AlphaSource', modelClass: Widget });

    expect(datasources.modelClasses({ dataSource: AlphaSource })).toEqual([Widget]);
  });

  test('a subclass of a datasource does not own the models of its parent', () => {
    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });

    expect(datasources.modelClasses({ dataSource: ChildSource })).toEqual([]);
    expect(datasources.has({ dataSource: ChildSource })).toBe(false);
  });

  test('has says whether any model is attached', () => {
    expect(datasources.has({ dataSource: AlphaSource })).toBe(false);

    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });

    expect(datasources.has({ dataSource: AlphaSource })).toBe(true);
    expect(datasources.has({ dataSource: 'AlphaSource' })).toBe(false);
    expect(datasources.has({ dataSource: BetaSource })).toBe(false);
  });

  test('models lists name, schema and relations of each model, and skips one with no schema', () => {
    const restore = installBuilder();

    try {
      models.setMetadata({ target: Titled, metadata: { name: 'titledTable', type: 'entity' } });
      datasources.attach({ dataSource: AlphaSource, modelClass: Titled });
      datasources.attach({ dataSource: AlphaSource, modelClass: SchemaLess });

      expect(datasources.models({ dataSource: AlphaSource })).toEqual([
        {
          name: 'titledTable',
          schema: Titled.schema,
          relations: { built: ['titled-relation'] },
        },
      ]);
      expect(datasources.models({ dataSource: BetaSource })).toEqual([]);
    } finally {
      restore();
    }
  });

  test('schema keys the tables by model name and the relations by name plus Relations', () => {
    const restore = installBuilder();

    try {
      datasources.attach({ dataSource: AlphaSource, modelClass: Widget });
      datasources.attach({ dataSource: AlphaSource, modelClass: Gadget });

      expect(datasources.schema({ dataSource: AlphaSource })).toEqual({
        schema: { Widget: Widget.schema, Gadget: Gadget.schema },
        relations: { WidgetRelations: { built: ['widget-relation'] } },
      });
      expect(datasources.schema({ dataSource: BetaSource })).toEqual({ schema: {}, relations: {} });
    } finally {
      restore();
    }
  });

  test('schema refuses a name two different tables would share, with a 500', () => {
    class First extends Gadget {}
    class Second extends Gadget {
      static override schema = { table: 'second' };
    }
    models.setMetadata({ target: First, metadata: { name: 'Shared', type: 'entity' } });
    models.setMetadata({ target: Second, metadata: { name: 'Shared', type: 'entity' } });
    datasources.attach({ dataSource: AlphaSource, modelClass: First });
    datasources.attach({ dataSource: AlphaSource, modelClass: Second });

    let refused: unknown;

    try {
      datasources.schema({ dataSource: AlphaSource });
    } catch (error) {
      refused = error;
    }

    expect(String(refused)).toContain("The model name 'Shared' is held by two different tables");
    expect(Reflect.get(Object(refused), 'statusCode')).toBe(
      HTTP.ResultCodes.RS_5.InternalServerError,
    );
  });

  test('schema accepts one table under one name twice', () => {
    class Same extends Gadget {}
    class Again extends Gadget {}
    models.setMetadata({ target: Same, metadata: { name: 'Twice', type: 'entity' } });
    models.setMetadata({ target: Again, metadata: { name: 'Twice', type: 'entity' } });
    datasources.attach({ dataSource: AlphaSource, modelClass: Same });
    datasources.attach({ dataSource: AlphaSource, modelClass: Again });

    expect(datasources.schema({ dataSource: AlphaSource }).schema).toEqual({
      Twice: Gadget.schema,
    });
  });

  test('metadata defaults autoDiscovery to true and is read along the prototype chain', () => {
    datasources.setMetadata({ target: AlphaSource, metadata: { open: { on: 'start' } } });
    datasources.setMetadata({ target: BetaSource, metadata: { autoDiscovery: false } });

    expect(datasources.metadata({ target: AlphaSource })).toEqual({
      autoDiscovery: true,
      open: { on: 'start' },
    });
    expect(datasources.metadata({ target: BetaSource })?.autoDiscovery).toBe(false);
    expect(datasources.metadata({ target: ChildSource })).toBe(
      datasources.metadata({ target: AlphaSource }),
    );
    expect(datasources.metadata({ target: class Bare {} })).toBeUndefined();
  });

  test('reset drops every attachment', () => {
    datasources.attach({ dataSource: AlphaSource, modelClass: Widget });
    datasources.reset();

    expect(datasources.has({ dataSource: AlphaSource })).toBe(false);
  });
});
