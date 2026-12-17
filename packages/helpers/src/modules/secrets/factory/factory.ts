import { getError } from '@/modules/error';
import { ModuleUtility } from '@/utilities/module.utility';
import { SecretProviders, type ISecretsHelper, type TSecretsRegistration } from '../common';
import { DotenvVaultHelper } from '../dotenv';
import { HashiCorpVaultHelper } from '../hashicorp';
import { SystemEnvsHelper } from '../system-envs';

// node-vault / @dotenvx/dotenvx are optional peers reached only via `ModuleUtility.load`: never eagerly loaded, invisible to bundlers. Compiled apps that use a provider must ship the peer in node_modules, inject the client via options, or register it with `ModuleUtility.register`.
// The providers are imported statically on purpose: a dynamic `import('../x')` of our own module makes bun wrap every module it reaches in a lazy initializer, and the root barrel then exports `undefined` for them.
/** Builds the `ISecretsHelper` for a registration by its `provider`. Throws when the provider is unknown, or when the provider package is neither installed, registered, nor injected through the config. */
export class SecretsHelperFactory {
  // eslint-disable-next-line @venizia/no-useless-async -- an unknown provider fails as a rejection, not a throw
  static async create(
    opts: TSecretsRegistration & { identifier?: string },
  ): Promise<ISecretsHelper> {
    const shared = {
      identifier: opts.identifier,
      cacheTtlSeconds: opts.cacheTtlSeconds,
      renewBeforeRatio: opts.renewBeforeRatio,
    };

    // Named before the switch: in `default` the union is exhausted and `opts` is `never`, yet an untyped JS caller can still land there.
    const provider: string = opts.provider;

    switch (opts.provider) {
      case SecretProviders.SYSTEM_ENVS: {
        return new SystemEnvsHelper({ identifier: opts.identifier });
      }
      case SecretProviders.HASHICORP_VAULT: {
        // `client` is the injected escape: the helper never reaches for the peer, so demanding it here would defeat the escape.
        if (!opts.config?.client) {
          ModuleUtility.assertInstalled({
            scope: 'HashiCorpVaultHelper',
            modules: ['node-vault'],
            allowRegistered: true,
          });
        }

        return new HashiCorpVaultHelper({ ...opts.config, ...shared });
      }
      case SecretProviders.DOTENV_VAULT: {
        // `decode` is the injected escape - same reasoning as `client` above.
        if (!opts.config?.decode) {
          ModuleUtility.assertInstalled({
            scope: 'DotenvVaultHelper',
            modules: ['@dotenvx/dotenvx'],
            allowRegistered: true,
          });
        }

        return new DotenvVaultHelper({ ...opts.config, ...shared });
      }
      default: {
        throw getError({
          message: `[createSecretsHelper] Unsupported secret provider: ${provider}`,
        });
      }
    }
  }
}
