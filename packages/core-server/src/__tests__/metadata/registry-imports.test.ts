import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// `helpers/inversion` moved to the kernel package - the invariant this guards (no connectors
// import, relation building only through the registry) still belongs to core's suite since it is
// what keeps the registries severable from drizzle-orm.
const REGISTRIES_PATH = '../../../../kernel/src/helpers/inversion/registries';

const MODEL_REGISTRY_PATH = join(__dirname, REGISTRIES_PATH, 'model.registry.ts');

const REGISTRY_PATHS = ['model', 'datasource', 'repository', 'controller', 'artifact'].map(
  (name) => {
    return join(__dirname, REGISTRIES_PATH, `${name}.registry.ts`);
  },
);

describe('metadata registries', () => {
  test('imports nothing from the connectors tree', async () => {
    for (const path of REGISTRY_PATHS) {
      const source = await Bun.file(path).text();

      expect(source).not.toMatch(/from '#src\/connectors\//);
    }
  });

  test('the model registry resolves the relation builder through the registry', async () => {
    const source = await Bun.file(MODEL_REGISTRY_PATH).text();

    expect(source).toMatch(/RelationBuilderRegistry\.resolve\(\)/);
  });
});
