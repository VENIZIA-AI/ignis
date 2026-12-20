import { SecretProviders } from '#src/modules/secret/common/index';
import { SecretHelperFactory } from '#src/modules/secret/factory/index';
import { SystemEnvHelper } from '#src/modules/secret/system-env/index';
import { describe, expect, test } from 'bun:test';

describe('SecretHelperFactory.create', () => {
  test('builds SystemEnvHelper for system-envs', async () => {
    const provider = await SecretHelperFactory.create({ provider: SecretProviders.SYSTEM_ENVS });
    expect(provider).toBeInstanceOf(SystemEnvHelper);
  });

  test('throws on unsupported provider', () => {
    return expect(
      SecretHelperFactory.create({
        // @ts-expect-error - 'aws' is not one of the supported providers
        provider: 'aws',
      }),
    ).rejects.toThrow(/Unsupported secret provider/);
  });
});
