import { describe, expect, test } from 'bun:test';
import { SecretHelperFactory } from '@/modules/secret/factory';
import { SecretProviders } from '@/modules/secret/common';
import { SystemEnvHelper } from '@/modules/secret/system-env';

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
