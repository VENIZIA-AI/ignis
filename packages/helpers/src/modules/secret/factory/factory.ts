import { getError } from '#src/modules/error/index';
import { Modular } from '#src/modules/modular/index';
import { SecretProviders, type ISecretHelper, type TSecretRegistration } from '../common/index.ts';
import { DotenvVaultHelper } from '../dotenv/index.ts';
import { HashiCorpVaultHelper } from '../hashicorp/index.ts';
import { SystemEnvHelper } from '../system-env/index.ts';

// node-vault / @dotenvx/dotenvx are optional peers reached only via `Modular.load`: never eagerly loaded, invisible to bundlers. Compiled apps that use a provider must ship the peer in node_modules, inject the client via options, or register it with `Modular.register`.
// The providers are imported statically on purpose: a dynamic `import('../x')` of our own module makes bun wrap every module it reaches in a lazy initializer, and the root barrel then exports `undefined` for them.
/** Builds the `ISecretHelper` for a registration by its `provider`. Throws when the provider is unknown, or when the provider package is neither installed, registered, nor injected through the config. */
export class SecretHelperFactory {
  static async create(opts: TSecretRegistration & { identifier?: string }): Promise<ISecretHelper> {
    const shared = {
      identifier: opts.identifier,
      cacheTTLSeconds: opts.cacheTTLSeconds,
      renewBeforeRatio: opts.renewBeforeRatio,
    };

    // Named before the switch: in `default` the union is exhausted and `opts` is `never`, yet an untyped JS caller can still land there.
    const provider: string = opts.provider;

    switch (opts.provider) {
      case SecretProviders.SYSTEM_ENVS: {
        return new SystemEnvHelper({ identifier: opts.identifier });
      }
      case SecretProviders.HASHICORP_VAULT: {
        // `client` is the injected escape: the helper never reaches for the peer, so demanding it here would defeat the escape.
        if (!opts.config?.client) {
          Modular.assertInstalled({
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
          Modular.assertInstalled({
            scope: 'DotenvVaultHelper',
            modules: ['@dotenvx/dotenvx'],
            allowRegistered: true,
          });
        }

        return new DotenvVaultHelper({ ...opts.config, ...shared });
      }
      default: {
        throw getError({
          message: `[SecretHelperFactory.create] Unsupported secret provider: ${provider}`,
        });
      }
    }
  }
}
