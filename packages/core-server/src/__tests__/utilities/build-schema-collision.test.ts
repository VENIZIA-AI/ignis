import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { AbstractEntity, type IDataSource, MetadataRegistry } from '@venizia/ignis-kernel';

/** Only its class is registered (never built), so it carries just enough to satisfy `IDataSource`. */
class SchemaTestDataSource implements IDataSource {
  name = 'SchemaTestDataSource';
  settings = {};
  schema = {};

  getSettings() {
    return this.settings;
  }

  getSchema() {
    return this.schema;
  }

  configure() {}
}

/** `datasources.models()` reads straight off the class, never through the NAME-keyed `models` registry: a name is one model, so a datasource can only get the schema its own class declares. */
const buildModelClass = (opts: { name: string; schema: unknown }) => {
  const { name, schema } = opts;

  const modelClass = class extends AbstractEntity {
    static schema = schema;

    constructor() {
      super({ name });
    }

    getSchema<T = unknown>(): T {
      return Reflect.get(this.constructor, 'schema');
    }
  };

  Object.defineProperty(modelClass, 'name', { value: name });

  MetadataRegistry.getInstance().models.register({
    target: modelClass,
    metadata: { settings: {} },
  });

  return modelClass;
};

describe('datasources.schema - two datasources own models of the same class name only under different names', () => {
  let registry: MetadataRegistry;

  beforeEach(() => {
    registry = MetadataRegistry.getInstance();
  });

  afterAll(() => {
    for (const key of ['Shared', 'OrderAlpha', 'OrderBeta', 'Invoice', 'Moved']) {
      MetadataRegistry.getInstance().models.remove({ name: key });
    }
  });

  test("a second class under a name that is held is refused, even for another datasource's models", () => {
    class HeldAlphaDataSource extends SchemaTestDataSource {}
    class HeldBetaDataSource extends SchemaTestDataSource {}

    const alpha = buildModelClass({ name: 'Shared', schema: { marker: 'FIRST' } });

    registry.repositories.bind({
      repository: class HeldAlphaRepository {},
      model: alpha,
      dataSource: HeldAlphaDataSource,
    });

    const take = () => {
      return buildModelClass({ name: 'Shared', schema: { marker: 'SECOND' } });
    };

    expect(take).toThrow("The name 'Shared' is held by Shared");
    expect(registry.datasources.models({ dataSource: HeldBetaDataSource })).toHaveLength(0);
    expect(registry.datasources.models({ dataSource: HeldAlphaDataSource })[0].schema).toEqual({
      marker: 'FIRST',
    });
  });

  test('datasources.models reads the schema off the class, not off the registry entry of its name', () => {
    class MovedDataSource extends SchemaTestDataSource {}

    const moved = buildModelClass({ name: 'Moved', schema: { marker: 'AT_REGISTRATION' } });
    registry.repositories.bind({
      repository: class MovedRepository {},
      model: moved,
      dataSource: MovedDataSource,
    });
    Reflect.set(moved, 'schema', { marker: 'ON_THE_CLASS' });

    expect(registry.models.get({ name: 'Moved' })?.schema).toEqual({
      marker: 'AT_REGISTRATION',
    });
    expect(registry.datasources.models({ dataSource: MovedDataSource })[0].schema).toEqual({
      marker: 'ON_THE_CLASS',
    });
  });

  test('each datasource gets ITS OWN schema when the two classes are named apart', () => {
    class SchemaAlphaDataSource extends SchemaTestDataSource {}
    class SchemaBetaDataSource extends SchemaTestDataSource {}

    // Two modules that would both call it `Order`: each gives its own @model({ name }).
    const alphaOrder = buildModelClass({ name: 'OrderAlpha', schema: { marker: 'ALPHA' } });
    const betaOrder = buildModelClass({ name: 'OrderBeta', schema: { marker: 'BETA' } });

    registry.repositories.bind({
      repository: class SchemaAlphaOrderRepository {},
      model: alphaOrder,
      dataSource: SchemaAlphaDataSource,
    });
    registry.repositories.bind({
      repository: class SchemaBetaOrderRepository {},
      model: betaOrder,
      dataSource: SchemaBetaDataSource,
    });

    const alphaModels = registry.datasources.models({ dataSource: SchemaAlphaDataSource });
    const betaModels = registry.datasources.models({ dataSource: SchemaBetaDataSource });

    expect(alphaModels).toHaveLength(1);
    expect(betaModels).toHaveLength(1);

    // The whole point: the schema that comes back must be the one the class actually declared.
    expect(alphaModels[0].schema).toEqual({ marker: 'ALPHA' });
    expect(betaModels[0].schema).toEqual({ marker: 'BETA' });
  });

  test('datasources.schema assembles each datasource from its own classes', () => {
    class OnlySchemaAlphaDataSource extends SchemaTestDataSource {}

    const alphaOnly = buildModelClass({ name: 'Invoice', schema: { marker: 'ONLY_ALPHA' } });

    registry.repositories.bind({
      repository: class SchemaInvoiceRepository {},
      model: alphaOnly,
      dataSource: OnlySchemaAlphaDataSource,
    });

    const { schema } = registry.datasources.schema({ dataSource: OnlySchemaAlphaDataSource });

    expect(schema.Invoice).toEqual({ marker: 'ONLY_ALPHA' });
  });
});
