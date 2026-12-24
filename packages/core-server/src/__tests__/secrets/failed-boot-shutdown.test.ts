import { BaseApplication } from '#src/applications/base';
import { Rejection } from '@venizia/dev-configs/testing';
import {
  DurationUnits,
  LogFormat,
  LoggerFactory,
  SecretProviders,
  SystemEnvHelper,
  type TSecretRegistration,
} from '@venizia/ignis-helpers';
import { Logger } from '@venizia/ignis-helpers/winston';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';

/** A boot that `hydrateSecrets()` stops must not leave a provider behind: its renewal timers keep the process alive. */
const MISSING_SOURCE = '__IGNIS_MISSING_SECRET_SOURCE__';

class SecretsApp extends BaseApplication {
  static registration: TSecretRegistration = { provider: SecretProviders.SYSTEM_ENVS };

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
    return SecretsApp.registration;
  }
}

const originalNodeEnv = process.env.NODE_ENV;

beforeEach(() => {
  LoggerFactory.use({ provider: Logger });
});

afterEach(() => {
  LoggerFactory.reset();

  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;

    return;
  }

  process.env.NODE_ENV = originalNodeEnv;
});

const build = () => {
  return new SecretsApp({ scope: 'probe', config: { path: { base: '', isStrict: false } } });
};

const environments = [
  { name: 'unset', value: undefined, text: 'NODE_ENV is unset' },
  { name: 'empty', value: '', text: 'NODE_ENV is unset' },
  { name: 'production', value: 'production', text: 'production' },
];

const setNodeEnv = (value: string | undefined) => {
  if (value === undefined) {
    delete process.env.NODE_ENV;

    return;
  }

  process.env.NODE_ENV = value;
};

describe('hydrateSecrets shuts the provider down before it stops the boot', () => {
  for (const environment of environments) {
    test(`a failure after a good lease, NODE_ENV ${environment.name}`, async () => {
      setNodeEnv(environment.value);
      SecretsApp.registration = {
        provider: SecretProviders.SYSTEM_ENVS,
        lease: [
          { path: 'db/first', key: 'first' },
          { path: 'db/second', key: 'second' },
        ],
      };
      let leases = 0;
      const lease = spyOn(SystemEnvHelper.prototype, 'lease').mockImplementation(async () => {
        leases += 1;

        if (leases > 1) {
          throw new Error('permission denied');
        }

        return {
          value: {},
          leaseId: 'lease-first',
          ttl: { value: 1, unit: DurationUnits.HOUR },
          renewable: false,
        };
      });
      const shutdown = spyOn(SystemEnvHelper.prototype, 'shutdown');
      const error = spyOn(Logger.prototype, 'error');

      try {
        await Rejection.expect({
          task: build().hydrateSecrets(),
          message: new RegExp(`Secret provider failed.*env: ${environment.text}`),
        });

        expect(shutdown).toHaveBeenCalledTimes(1);
        const lines = error.mock.calls.map(([message, ...args]) => {
          return LogFormat.message({ message: String(message), args });
        });
        expect(lines).toContainEqual(expect.stringContaining('permission denied'));
      } finally {
        lease.mockRestore();
        shutdown.mockRestore();
        error.mockRestore();
      }
    });

    test(`an expected bundle that is empty, NODE_ENV ${environment.name}`, async () => {
      setNodeEnv(environment.value);
      SecretsApp.registration = {
        provider: SecretProviders.SYSTEM_ENVS,
        hydrate: [{ path: 'secret/app', keys: { [MISSING_SOURCE]: 'APP_ENV_MISSING_TARGET' } }],
      };
      const shutdown = spyOn(SystemEnvHelper.prototype, 'shutdown').mockImplementation(async () => {
        throw new Error('shutdown failed');
      });

      try {
        // A failed shutdown never replaces the boot error.
        await Rejection.expect({
          task: build().hydrateSecrets(),
          message: new RegExp(`empty secret bundle.*env: ${environment.text}`),
        });

        expect(shutdown).toHaveBeenCalledTimes(1);
      } finally {
        shutdown.mockRestore();
      }
    });
  }
});
