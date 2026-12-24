import { BaseApplication } from '#src/applications/base';
import { Rejection } from '@venizia/dev-configs/testing';
import { SecretProviders, type TSecretRegistration } from '@venizia/ignis-helpers';
import { afterEach, describe, expect, test } from 'bun:test';

class FailingSecretsApp extends BaseApplication {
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
    // system-envs cannot fail; force a failure by pointing at a provider whose configure throws.
    return {
      provider: SecretProviders.HASHICORP_VAULT,
      config: { endpoint: 'http://127.0.0.1:1', auth: { method: 'token', token: 'x' } },
    };
  }
}

const originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;

    return;
  }

  process.env.NODE_ENV = originalNodeEnv;
});

describe('hydrateSecrets failure mode', () => {
  test('development env falls back without throwing', async () => {
    process.env.NODE_ENV = 'development';
    const app = new FailingSecretsApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    const result = await app.hydrateSecrets();
    expect(result).toBeUndefined();
  });

  test('production env throws ApplicationError', async () => {
    process.env.NODE_ENV = 'production';
    const app = new FailingSecretsApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    await Rejection.expect({
      task: app.hydrateSecrets(),
      message: /non-development environment/,
    });
  });

  test('an unset NODE_ENV is not development: the boot stops and says so', async () => {
    delete process.env.NODE_ENV;
    const app = new FailingSecretsApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    await Rejection.expect({
      task: app.hydrateSecrets(),
      message: /non-development environment.*NODE_ENV is unset/,
    });
  });

  test('the default system-envs registration boots with NODE_ENV unset', async () => {
    delete process.env.NODE_ENV;
    class DefaultSecretsApp extends FailingSecretsApp {
      override registerSecrets(): TSecretRegistration {
        return { provider: SecretProviders.SYSTEM_ENVS };
      }
    }
    const app = new DefaultSecretsApp({
      scope: 'probe',
      config: { path: { base: '', isStrict: false } },
    });

    const result = await app.hydrateSecrets();
    expect(result).toBeUndefined();
  });
});
