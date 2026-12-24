---
title: Secrets & Vault
description: Load secrets from HashiCorp Vault or an encrypted dotenv vault at boot, use SecretHelperFactory directly, and rotate dynamic database credentials without restarting.
difficulty: intermediate
---

# Secrets & Vault

Hard-coding credentials in `.env` files means rotating a leaked database password forces a redeploy across every server. IGNIS loads static secrets from a vault into `AppEnvs` at boot and rotates dynamic database credentials into live connection pools without a restart.

Everything here is opt-in: until you override `registerSecrets()`, IGNIS uses `SecretProviders.SYSTEM_ENVS`, which reads `process.env`.

## Two ways secrets reach your app

- **Hydrate at boot** - fetches configured secret paths before datasources start and merges them into `process.env` and `AppEnvs` (vault values win).
- **Inject the provider** - binds the live `ISecretHelper` singleton at `CoreBindings.APPLICATION_CONFIG` (`@app/config`) for on-demand reads, dynamic leases, and rotation hooks.

## Providers at a glance

| Provider | `SecretProviders` value | Optional peer | Subpath export | Dynamic leases |
| --- | --- | --- | --- | --- |
| `SystemEnvHelper` | `'system-envs'` | none | `@venizia/ignis-helpers` | No (`lease()` throws) |
| `HashiCorpVaultHelper` | `'hashicorp-vault'` | `node-vault` | `@venizia/ignis-helpers/hashicorp-vault` | Yes |
| `DotenvVaultHelper` | `'dotenv-vault'` | `@dotenvx/dotenvx` | `@venizia/ignis-helpers/dotenv-vault` | No (`lease()` throws) |

For full option tables (`TSecretRegistration`, `IHashiCorpVaultHelperOptions`, `VaultAuthSchema`, `IDotenvVaultHelperOptions`), see the [Secrets & Vault Reference](/references/base/secrets).

## Configure a provider in your application

Override `registerSecrets()` on your `BaseApplication` subclass.

### HashiCorp Vault

Install the optional peer first (`bun add node-vault`):

```typescript
import type { TValueOrPromise } from '@venizia/ignis';
import { BaseApplication } from '@venizia/ignis';
import type { TSecretRegistration } from '@venizia/ignis-helpers';
import { AppEnvs, SecretProviders, VaultAuthMethods } from '@venizia/ignis-helpers';

export class Application extends BaseApplication {
  override registerSecrets(): TValueOrPromise<TSecretRegistration> {
    return {
      provider: SecretProviders.HASHICORP_VAULT,
      config: {
        // Always use https:// outside local dev; http:// sends tokens and secrets in cleartext.
        endpoint: AppEnvs.getRequired('APP_ENV_VAULT_ENDPOINT'),
        auth: {
          method: VaultAuthMethods.APP_ROLE,
          roleId: AppEnvs.getRequired('APP_ENV_VAULT_ROLE_ID'),
          secretId: AppEnvs.getRequired('APP_ENV_VAULT_SECRET_ID'),
        },
      },
      hydrate: [
        { path: 'secret/data/myapp/config' },
        { path: 'secret/data/myapp/db', prefix: 'APP_ENV_DB_' },
      ],
      lease: [{ key: 'datasources.PostgresDataSource', path: 'database/creds/app-role' }],
    };
  }
}
```

Other `auth` modes are `VaultAuthMethods.TOKEN` (`{ method, token }`) for local dev and `VaultAuthMethods.KUBERNETES` (`{ method, role }`).

### Dotenv Vault

Install the optional peer first (`bun add @dotenvx/dotenvx`):

```typescript
import type { TValueOrPromise } from '@venizia/ignis';
import { BaseApplication } from '@venizia/ignis';
import type { TSecretRegistration } from '@venizia/ignis-helpers';
import { AppEnvs, SecretProviders } from '@venizia/ignis-helpers';

export class Application extends BaseApplication {
  override registerSecrets(): TValueOrPromise<TSecretRegistration> {
    return {
      provider: SecretProviders.DOTENV_VAULT,
      config: {
        path: '.env.vault',
        dotenvKey: AppEnvs.getRequired('APP_ENV_DOTENV_KEY'),
      },
      hydrate: [{ path: '.env.vault' }],
    };
  }
}
```

### Mapping hydrated keys

Each `hydrate` entry maps a secret bundle into environment variables:

- **No mapping** - store keys already named `APP_ENV_*` to merge them as-is.
- **`prefix`** - prepends the prefix to every key in the bundle.
- **`keys`** - explicit `{ vaultKey: 'APP_ENV_TARGET' }` map; wins over `prefix` and skips unlisted keys.

## Use `SecretHelperFactory` directly (outside boot)

Use `SecretHelperFactory.create()` in scripts, workers, or standalone tools. Always call `configure()` before reading secrets, and call `await provider.shutdown()` on stop to clear timers, revoke tracked leases, and empty the cache.

```typescript
import type { ISecretRotatable } from '@venizia/ignis-helpers';
import {
  AppEnvs,
  LoggerFactory,
  SecretHelperFactory,
  SecretProviders,
  VaultAuthMethods,
} from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['secrets']);
const vault = await SecretHelperFactory.create({
  provider: SecretProviders.HASHICORP_VAULT,
  config: {
    endpoint: AppEnvs.getRequired('APP_ENV_VAULT_ENDPOINT'),
    auth: {
      method: VaultAuthMethods.APP_ROLE,
      roleId: AppEnvs.getRequired('APP_ENV_VAULT_ROLE_ID'),
      secretId: AppEnvs.getRequired('APP_ENV_VAULT_SECRET_ID'),
    },
  },
});
await vault.configure();

const password = await vault.get({ path: 'secret/data/app', key: 'DB_PASSWORD' });
const bundle = await vault.getBundle({ path: 'secret/data/app' });
logger.info('Loaded | hasPassword: %s | keys: %d', Boolean(password), Object.keys(bundle).length);

vault.onRotate(({ key, lease: nextLease }) => {
  logger.info('Rotated | key: %s | ttl: %s %s', key, nextLease.ttl.value, nextLease.ttl.unit);
});

const target: ISecretRotatable = {
  onSecretRotated: async ({ key, secret }) => {
    logger.info('Rotated secret | key: %s | keys: %d', key, Object.keys(secret).length);
  },
};
vault.registerRotatable({ key: 'datasources.PostgresDataSource', target });

await vault.lease({
  path: 'database/creds/app-role',
  key: 'datasources.PostgresDataSource',
});

await vault.shutdown();
```

In a `BaseApplication`, inject `CoreBindings.APPLICATION_CONFIG` to reach the live `ISecretHelper` singleton. Static hydrated values are read with `AppEnvs.get()` or `AppEnvs.getRequired()`.

```typescript
import { BaseService, CoreBindings, inject, service } from '@venizia/ignis';
import type { ISecretHelper } from '@venizia/ignis-helpers';

@service()
export class BillingService extends BaseService {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_CONFIG })
    private secrets: ISecretHelper,
  ) {
    super({ scope: BillingService.name });
  }

  fetchProviderKey(): Promise<string | undefined> {
    return this.secrets.get({ path: 'secret/data/myapp/stripe', key: 'apiKey' });
  }
}
```

## Rotate PostgreSQL credentials without a restart

`AbstractRelationalDataSource` already implements `onSecretRotated()`:

1. Configure a dynamic database role in Vault (such as `database/creds/app-role`).
2. Add a `lease` entry in `registerSecrets()` whose `key` matches your datasource binding key (`datasources.<ClassName>`).
3. Build your pool from `this.settings` inside `configure()`:

```typescript
override configure(): void {
  this.client = new Pool(this.settings);
}
```

> [!WARNING] Never hard-code connection URLs inside configure
> Rotation writes `{ username, password }` onto `this.settings` (mapped to `{ user, password }`), re-runs `configure()`, swaps the pool, and drains the old pool so in-flight transactions finish. Reading `AppEnvs` directly or hard-coding a URL silently rebuilds the pool with stale credentials.

Each replica opens, renews, and revokes its own lease independently. `BaseApplication` registers a `secrets.shutdown` post-stop hook that runs `provider.shutdown()` when `application.stop()` executes.

## Behavior when the vault is unreachable

- **Development environments** (`local`, `debug`, `development`, `dev`, `sit`) - logs a warning, shuts down the partial provider, falls back to `system-envs`, and continues booting.
- **Other environments** (`staging`, `uat`, `production`, or any other named value) - shuts down the partial/failed provider first (so timers and leases do not keep the process alive), throws `ApplicationError`, and aborts boot.

> [!WARNING] An unset NODE_ENV is not development
> `hydrateSecrets()` reads `Environment.ambient`. When `NODE_ENV` is unset, a provider failure or an empty bundle for an entry declaring `keys` or a non-empty `prefix` shuts down the provider and aborts boot with a message noting that `NODE_ENV` is unset. Set `NODE_ENV=development` locally to enable fallback. An empty bundle for an entry with neither `keys` nor `prefix` only logs a warning.

## Limits and surprising behaviors

> [!WARNING] Compiled binaries cannot auto-load optional peers
> `Modular.load()` keeps module specifiers dynamic so `Bun.build` does not bundle optional peers. In a `bun build --compile` binary, inject `client` or `decode`, call `Modular.register({ modules: { 'node-vault': nodeVault } })` with a static import, or ship `node_modules` beside the binary with `compile: { aot: true, aotAllowCodeFromDisk: true }`.

- **`get()` semantics.** Checks own properties only (`Object.hasOwn`) and returns `''` unchanged instead of substituting `defaultValue` (`raw ?? opts.defaultValue`). Cache entries expire lazily on the next `get()` or `getBundle()` call with no background sweep.
- **`system-envs` ignores cache and ratio.** `SecretHelperFactory.create()` passes only `identifier` to `SystemEnvHelper`; custom `cacheTTL` and `renewBeforeRatio` are silently ignored.
- **Validation.** `renewBeforeRatio` outside `(0, 1]` or invalid `cacheTTL` throws in the constructor. `HashiCorpVaultHelper` validates `auth` at construction.
- **Vault quirks.** Calling Vault methods before `configure()` throws `[HashiCorpVaultHelper] configure() must run before use`. Vault connects with `apiVersion: 'v1'`, unwraps KV v2 `data.data`, and converts non-string values with `JSON.stringify`.
- **Vault renewal errors rotate immediately.** `HashiCorpVaultHelper.renewRaw()` catches errors and returns `null`, triggering an immediate fresh fetch rather than backing off. Token renewal runs inside `ExecutionFrames.listener`.
- **Dotenv mutation.** `DotenvVaultHelper` invokes `@dotenvx/dotenvx` with `overload: true`, overwriting matching `process.env` entries.
- **Shutdown races.** An in-flight `lease()` throws `[lease] Provider is shut down`. An in-flight `getBundle()` returns the fetched value without caching it. After `shutdown()`, `isClosed` stops in-flight `configure()` (after module load), token renewals, and retries from logging in or arming timers.

## See also

- [Secrets & Vault Reference](/references/base/secrets) - Full interfaces, option tables, lifecycle, and rotation machinery
- [DataSources](/guides/core-concepts/persistent/datasources) - Pool configuration and lifecycle
- [Environment Variables](/references/configuration/environment-variables) - Reading hydrated values with `AppEnvs`
