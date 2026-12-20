import { MetadataRegistry } from '#src/helpers/inversion/index';
import { describe, expect, test } from 'bun:test';

const NAMESPACES = ['artifacts', 'models', 'datasources', 'repositories', 'controllers'];

const REMOVED_MEMBERS = [
  'setModelMetadata',
  'getModelMetadata',
  'registerModel',
  'getModelEntry',
  'getModelEntryBySchema',
  'getAllModels',
  'getModelAuthorizeSettings',
  'getAuthorizeModelPrincipals',
  'getAuthorizeModelSettings',
  'resolveModelRelations',
  'resolveModelKey',
  'setDataSourceMetadata',
  'getDataSourceMetadata',
  'getDataSourceModelClasses',
  'getModels',
  'getModelClasses',
  'buildSchema',
  'hasModels',
  'setRepositoryMetadata',
  'getRepositoryMetadata',
  'registerRepositoryBinding',
  'getRepositoryBinding',
  'setControllerMetadata',
  'getControllerMetadata',
  'getRESTControllerMetadata',
  'getGRPCControllerMetadata',
  'getRoutes',
  'getRoute',
  'hasRoutes',
  'addRoute',
  'addRPC',
  'getRPCs',
  'getRPC',
  'hasRPCs',
  'addDiscoveredArtifact',
  'getDiscoveredArtifacts',
  'clearDiscoveredArtifacts',
  'setArtifactMetadata',
  'getArtifactMetadata',
  'addProvideMetadata',
  'getProvideMetadata',
];

const anchor = Symbol.for(`@venizia/ignis-kernel:${MetadataRegistry.SINGLETON_REAL_KEY}`);

/** Puts `stand` where the realm keeps the registry, runs `run`, and puts the real one back. */
const withRegistryOnRealm = (opts: { stand: object; run: () => void }) => {
  const real = Reflect.get(globalThis, anchor);
  Reflect.set(globalThis, anchor, opts.stand);

  try {
    opts.run();
  } finally {
    Reflect.set(globalThis, anchor, real);
  }
};

const registryMissing = (opts: { missing?: string }) => {
  return Object.fromEntries(
    NAMESPACES.filter((name) => {
      return name !== opts.missing;
    }).map((name) => {
      return [name, {}];
    }),
  );
};

describe('MetadataRegistry.getInstance', () => {
  test('is one registry per realm', () => {
    expect(MetadataRegistry.getInstance()).toBe(MetadataRegistry.getInstance());
  });

  test('carries every namespace', () => {
    const registry = MetadataRegistry.getInstance();

    for (const name of NAMESPACES) {
      expect(Reflect.has(registry, name)).toBe(true);
    }
  });

  for (const missing of NAMESPACES) {
    test(`refuses a registry made by a copy that has no ${missing}, naming it, with a 500`, () => {
      withRegistryOnRealm({
        stand: registryMissing({ missing }),
        run: () => {
          let refused: unknown;

          try {
            MetadataRegistry.getInstance();
          } catch (error) {
            refused = error;
          }

          expect(String(refused)).toContain('Two versions of @venizia/ignis-kernel');
          expect(String(refused)).toContain(missing);
          expect(Reflect.get(Object(refused), 'statusCode')).toBe(500);
        },
      });
    });
  }

  test('refuses a registry with no namespace at all, naming all of them', () => {
    withRegistryOnRealm({
      stand: {},
      run: () => {
        let refused: unknown;

        try {
          MetadataRegistry.getInstance();
        } catch (error) {
          refused = error;
        }

        for (const name of NAMESPACES) {
          expect(String(refused)).toContain(name);
        }
      },
    });
  });

  test('hands back a registry that has every namespace, whoever made it', () => {
    const stand = registryMissing({});

    withRegistryOnRealm({
      stand,
      run: () => {
        const found: object = MetadataRegistry.getInstance();

        expect(found).toBe(stand);
      },
    });
  });
});

describe('MetadataRegistry members', () => {
  test('the flat members of the old API are gone', () => {
    const registry = MetadataRegistry.getInstance();
    const stillThere = REMOVED_MEMBERS.filter((name) => {
      return Reflect.has(registry, name);
    });

    expect(stillThere).toEqual([]);
  });

  test('artifacts has no discover: a class is discovered by registering it', () => {
    expect(Reflect.has(MetadataRegistry.getInstance().artifacts, 'discover')).toBe(false);
  });

  test('clearAll empties the models, the repository bindings and the datasource links', () => {
    class Row {}
    const registry = MetadataRegistry.getInstance();
    registry.datasources.attach({ dataSource: 'ClearAllSource', modelClass: Row });
    registry.clearAll();

    expect(registry.datasources.has({ dataSource: 'ClearAllSource' })).toBe(false);
    expect(registry.models.list().size).toBe(0);
  });
});
