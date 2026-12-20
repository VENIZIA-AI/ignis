import {
  AbstractEntity,
  Container,
  type IDataSource,
  MetadataRegistry,
} from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

/** The registry is a PROCESS-WIDE singleton shared with every other test file, so nothing here calls clearAll() and every fixture carries a name no other suite uses. */
const registry = MetadataRegistry.getInstance();

/** Only its class is registered (never built): `getSchema` hands back the static `schema` the registry also reads. */
class RegistryTestEntity extends AbstractEntity {
  constructor() {
    super({ name: new.target.name });
  }

  getSchema<T = unknown>(): T {
    return Reflect.get(this.constructor, 'schema');
  }
}

class RegistryTestAlphaEntity extends RegistryTestEntity {
  static schema = { name: 'registry_test_alpha' };
}

class RegistryTestBetaEntity extends RegistryTestEntity {
  static schema = { name: 'registry_test_beta' };
}

class RegistryTestAlphaRepository {}

class RegistryTestBetaRepository {}

/** Only its class is registered (never built), so it carries just enough to satisfy `IDataSource`. */
class RegistryTestDataSource implements IDataSource {
  name = 'RegistryTestDataSource';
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

class RegistryTestAlphaDataSource extends RegistryTestDataSource {}

class RegistryTestBetaDataSource extends RegistryTestDataSource {}

describe('core Container - metadata registry', () => {
  test('getMetadataRegistry() hands back the one core singleton, per container', () => {
    const first = new Container({ scope: 'RegistryTestFirst' });
    const second = new Container({ scope: 'RegistryTestSecond' });

    expect(first.getMetadataRegistry()).toBe(MetadataRegistry.getInstance());
    expect(first.getMetadataRegistry()).toBe(second.getMetadataRegistry());
  });

  test('the core registry carries the namespaces, not just inversion primitives', () => {
    const instance = MetadataRegistry.getInstance();

    expect(typeof instance.models.register).toBe('function');
    expect(typeof instance.repositories.bind).toBe('function');
    expect(typeof instance.datasources.schema).toBe('function');
    expect(typeof instance.getInjectMetadata).toBe('function');
  });
});

describe('MetadataRegistry.models', () => {
  test('an explicit name wins over the class name', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: { type: 'entity', name: 'registry_test_alpha' },
    });

    const entry = registry.models.get({ name: 'registry_test_alpha' });

    expect(entry).toBeDefined();
    expect(entry?.schema).toBe(RegistryTestAlphaEntity.schema);
    expect(registry.models.metadata({ target: RegistryTestAlphaEntity })?.type).toBe('entity');
  });

  test('the class name is the key when no name is given', () => {
    registry.models.register({
      target: RegistryTestBetaEntity,
      metadata: { type: 'entity' },
    });

    expect(registry.models.get({ name: 'RegistryTestBetaEntity' })).toBeDefined();
  });

  test('authorize principals are only reported for models that declare one', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: {
        type: 'entity',
        name: 'registry_test_alpha',
        settings: { authorize: { principal: 'RegistryTestAlpha' } },
      },
    });

    const principals = registry.models.authorize.principals({ format: 'array' });
    const record = registry.models.authorize.principals({ format: 'record' });

    expect(principals).toContain('RegistryTestAlpha');
    expect(record['registry_test_alpha']).toBe('RegistryTestAlpha');
  });
});

describe('MetadataRegistry.repositories and datasources', () => {
  test('a binding registered with plain classes is discoverable', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: { type: 'entity', name: 'registry_test_alpha' },
    });

    registry.repositories.bind({
      repository: RegistryTestAlphaRepository,
      model: RegistryTestAlphaEntity,
      dataSource: RegistryTestAlphaDataSource,
    });

    expect(registry.repositories.binding({ name: 'RegistryTestAlphaRepository' })).toBeDefined();
    expect(
      registry.datasources.models({ dataSource: RegistryTestAlphaDataSource }).map((model) => {
        return model.name;
      }),
    ).toEqual(['registry_test_alpha']);
    expect(registry.datasources.has({ dataSource: RegistryTestAlphaDataSource })).toBe(true);
  });

  test('a binding registered with LAZY resolvers is discoverable too', () => {
    registry.models.register({
      target: RegistryTestBetaEntity,
      metadata: { type: 'entity' },
    });

    // IRepositoryBinding declares every member as TValueOrResolver - a resolver is the documented way out of a circular import, and it must key the datasource by the RESOLVED class name.
    registry.repositories.bind({
      repository: () => {
        return RegistryTestBetaRepository;
      },
      model: () => {
        return RegistryTestBetaEntity;
      },
      dataSource: () => {
        return RegistryTestBetaDataSource;
      },
    });

    expect(registry.repositories.binding({ name: 'RegistryTestBetaRepository' })).toBeDefined();
    expect(
      registry.datasources.models({ dataSource: RegistryTestBetaDataSource }).map((model) => {
        return model.name;
      }),
    ).toEqual(['RegistryTestBetaEntity']);
    expect(registry.datasources.has({ dataSource: RegistryTestBetaDataSource })).toBe(true);
  });

  test('a string datasource key is passed through untouched', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: { type: 'entity', name: 'registry_test_alpha' },
    });

    registry.repositories.bind({
      repository: RegistryTestAlphaRepository,
      model: RegistryTestAlphaEntity,
      dataSource: 'RegistryTestStringDataSource',
    });

    expect(registry.datasources.has({ dataSource: 'RegistryTestStringDataSource' })).toBe(true);
  });

  test('datasources.schema keys the schema by model name and stays empty for an unknown datasource', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: { type: 'entity', name: 'registry_test_alpha' },
    });

    registry.repositories.bind({
      repository: RegistryTestAlphaRepository,
      model: RegistryTestAlphaEntity,
      dataSource: RegistryTestAlphaDataSource,
    });

    const built = registry.datasources.schema({ dataSource: RegistryTestAlphaDataSource });
    expect(built.schema['registry_test_alpha']).toBe(RegistryTestAlphaEntity.schema);
    expect(built.relations).toEqual({});

    class RegistryTestUnknownDataSource extends RegistryTestDataSource {}
    expect(registry.datasources.models({ dataSource: RegistryTestUnknownDataSource })).toEqual([]);
    expect(registry.datasources.has({ dataSource: RegistryTestUnknownDataSource })).toBe(false);
    expect(registry.datasources.schema({ dataSource: RegistryTestUnknownDataSource })).toEqual({
      schema: {},
      relations: {},
    });
  });

  test('datasources.modelClasses resolves the model targets for a datasource', () => {
    registry.models.register({
      target: RegistryTestAlphaEntity,
      metadata: { type: 'entity', name: 'registry_test_alpha' },
    });

    registry.repositories.bind({
      repository: RegistryTestAlphaRepository,
      model: () => {
        return RegistryTestAlphaEntity;
      },
      dataSource: RegistryTestAlphaDataSource,
    });

    expect(registry.datasources.modelClasses({ dataSource: RegistryTestAlphaDataSource })).toEqual([
      RegistryTestAlphaEntity,
    ]);
  });
});
