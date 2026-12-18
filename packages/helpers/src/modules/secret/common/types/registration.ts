import type { IDuration } from '#src/common/constants/duration';
import type { IDotenvVaultHelperOptions } from '../../dotenv/dotenv.helper.ts';
import type { IHashiCorpVaultHelperOptions } from '../../hashicorp/hashicorp.helper.ts';
import type { SecretProviders } from '../constants.ts';

/** A bundle at `path` to copy into environment variables; keys map by `prefix` or by explicit `keys`. */
export interface ISecretHydrateEntry {
  path: string;
  prefix?: string;
  /** Explicit vaultKey -> envKey overrides. Takes precedence over `prefix`. */
  keys?: Record<string, string>;
}

/** A leased secret at `path`, registered under the consumer binding `key`. */
export interface ISecretLeaseEntry {
  /** Logical/binding key of the consuming datasource, e.g. 'datasources.postgres'. */
  key: string;
  path: string;
}

/** What every registration carries, whatever its provider. */
interface IBaseSecretRegistration {
  hydrate?: Array<ISecretHydrateEntry>;
  lease?: Array<ISecretLeaseEntry>;
  /**
   * Renew a lease at ttl * ratio.
   *
   * @default 0.66
   */
  renewBeforeRatio?: number;
  /**
   * TTL for the static get/getBundle cache.
   *
   * @default { value: 5, unit: DurationUnits.MINUTE }
   */
  cacheTTL?: IDuration;
  /** Renamed `cacheTTL`: the old key is refused at compile time only. */
  cacheTTLSeconds?: never;
  /** Renamed `cacheTTL` (was `cacheTtlSeconds`): refused at compile time only. */
  cacheTtlSeconds?: never;
}

/** The helper options a registration's `config` fills; the registration owns the identifier, the cache TTL and the renewal ratio. */
type TRegistrationConfig<Options> = Omit<
  Options,
  'identifier' | 'cacheTTL' | 'cacheTTLSeconds' | 'cacheTtlSeconds' | 'renewBeforeRatio'
>;

/** Registers the process environment as the provider; it takes no `config`. */
export interface ISystemEnvSecretRegistration extends IBaseSecretRegistration {
  provider: typeof SecretProviders.SYSTEM_ENVS;
  config?: undefined;
}

/** Registers HashiCorp Vault; `config` carries the endpoint and the auth. */
export interface IHashiCorpSecretRegistration extends IBaseSecretRegistration {
  provider: typeof SecretProviders.HASHICORP_VAULT;
  config: TRegistrationConfig<IHashiCorpVaultHelperOptions>;
}

/** Registers a dotenv vault file; `config` is optional. */
export interface IDotenvSecretRegistration extends IBaseSecretRegistration {
  provider: typeof SecretProviders.DOTENV_VAULT;
  config?: TRegistrationConfig<IDotenvVaultHelperOptions>;
}

/** Declares a secrets provider with the bundles to hydrate and the secrets to lease: the `provider` selects the shape of `config`. */
export type TSecretRegistration =
  | ISystemEnvSecretRegistration
  | IHashiCorpSecretRegistration
  | IDotenvSecretRegistration;
