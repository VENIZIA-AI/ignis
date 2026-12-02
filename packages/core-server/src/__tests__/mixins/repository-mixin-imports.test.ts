import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// `helpers/inversion` moved to the kernel package - the invariant this guards (no connectors
// import, relation building only through the registry) still belongs to core's suite since it is
// what keeps the mixin severable from drizzle-orm.
const REGISTRIES_PATH = '../../../../kernel/src/helpers/inversion/registries';
const MIXIN_PATH = join(
  __dirname,
  '../../../../kernel/src/helpers/inversion/mixins/repository.mixin.ts',
);

const MODEL_REGISTRY_PATH = join(__dirname, REGISTRIES_PATH, 'model.registry.ts');

describe('repository mixin', () => {
  test('imports nothing from the connectors tree', async () => {
    for (const path of [MIXIN_PATH, MODEL_REGISTRY_PATH]) {
      const source = await Bun.file(path).text();

      expect(source).not.toMatch(/from '@\/connectors\//);
    }
  });

  test('the model registry resolves the relation builder through the registry', async () => {
    const source = await Bun.file(MODEL_REGISTRY_PATH).text();

    expect(source).toMatch(/RelationBuilderRegistry\.resolve\(\)/);
  });
});
