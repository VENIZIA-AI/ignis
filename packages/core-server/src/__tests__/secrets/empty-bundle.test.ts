import { BaseApplication } from '#src/applications/base';
import { Rejection } from '@venizia/dev-configs/testing';
import { SecretProviders, type TSecretRegistration } from '@venizia/ignis-helpers';
import { afterEach, describe, expect, test } from 'bun:test';

/**
 * The system-envs provider always returns a non-empty bundle, but a `keys` mapping onto absent
 * env names resolves to nothing - the same empty result a misconfigured vault path produces.
 */
const MISSING_SOURCE = '__IGNIS_MISSING_SECRET_SOURCE__';

class EmptyHydrateApp extends BaseApplication {
  override getProjectRoot() {
    return process.cwd();
  }

  override getAppInfo() {
    return { name: 'probe', version: '0', description: '' };
  }

  override staticConfigure() {}
  override preConfigure() {}
  override postConfigure() {}
  override setupMiddlewares() {}
  override registerSecrets(): TSecretRegistration {
    return {
      provider: SecretProviders.SYSTEM_ENVS,
      hydrate: [{ path: 'secret/data/app', keys: { [MISSING_SOURCE]: 'APP_ENV_MISSING_TARGET' } }],
    };
  }
}

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  delete process.env[MISSING_SOURCE];

  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;

    return;
  }

  process.env.NODE_ENV = originalNodeEnv;
});

describe('hydrateSecrets empty-bundle handling', () => {
  test('production: an empty bundle for a keyed hydrate entry fails closed', async () => {
    process.env.NODE_ENV = 'production';
    const app = new EmptyHydrateApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    await Rejection.expect({
      task: app.hydrateSecrets(),
      message: /empty secret bundle/i,
    });
  });

  test('unset NODE_ENV: an empty bundle fails closed and says so', async () => {
    delete process.env.NODE_ENV;
    const app = new EmptyHydrateApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    await Rejection.expect({
      task: app.hydrateSecrets(),
      message: /empty secret bundle.*NODE_ENV is unset/i,
    });
  });

  test('development: an empty bundle warns and boot continues', async () => {
    process.env.NODE_ENV = 'development';
    const app = new EmptyHydrateApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    const result = await app.hydrateSecrets();
    expect(result).toBeUndefined();
  });
});
