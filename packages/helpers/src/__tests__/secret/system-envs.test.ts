import { describe, expect, test } from 'bun:test';
import { SystemEnvHelper } from '#src/modules/secret/system-env/index';

describe('SystemEnvHelper', () => {
  test('get reads from process.env', async () => {
    process.env.APP_ENV_SECRETS_PROBE = 'from-env';
    const provider = new SystemEnvHelper({});
    const result = await provider.get({ path: 'ignored', key: 'APP_ENV_SECRETS_PROBE' });
    expect(result).toBe('from-env');
  });

  test('lease throws NotSupported', async () => {
    const provider = new SystemEnvHelper({});

    return expect(provider.lease({ path: 'db', key: 'k' })).rejects.toThrow(/not supported/i);
  });
});

describe('SystemEnvHelper - an inherited property name is not a secret', () => {
  test.each(['constructor', 'toString', '__proto__'])(
    '%s falls back to the default',
    async (key) => {
      const provider = new SystemEnvHelper({});

      const result = await provider.get({ path: 'ignored', key, defaultValue: 'fallback' });
      expect(result).toBe('fallback');
    },
  );
});
