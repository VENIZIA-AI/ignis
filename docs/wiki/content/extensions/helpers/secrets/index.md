---
title: Secrets & Vault
description: Read configuration and credentials from HashiCorp Vault, an encrypted .env.vault, or process.env behind one interface
difficulty: intermediate
---

# Secrets & Vault

The Secrets helper family reads configuration and credentials from a backend behind one `ISecretHelper` interface. Swap the provider and keep your calling code unchanged.

> [!TIP] Prefer registerSecrets() in an application
> Override `registerSecrets()` on your `BaseApplication` subclass to build the provider, hydrate static secrets into [Environment](/extensions/helpers/env/), and wire rotation automatically. See the [Secrets & Vault guide](/guides/core-concepts/secrets-vault) and [reference](/references/base/secrets).

## Quick start

```typescript
import { SecretHelperFactory, SecretProviders } from '@venizia/ignis-helpers';

const secrets = await SecretHelperFactory.create({
  provider: SecretProviders.SYSTEM_ENVS,
});
await secrets.configure();

const value = await secrets.get({ path: 'ignored', key: 'APP_ENV_DB_PASSWORD' });
```

## Providers

| Provider | `SecretProviders` value | Type | Optional peer | Subpath export |
|---|---|---|---|---|
| `SystemEnvHelper` | `'system-envs'` | Static (`process.env`) | none | `@venizia/ignis-helpers` |
| `HashiCorpVaultHelper` | `'hashicorp-vault'` | KV + dynamic leases | `node-vault` | `@venizia/ignis-helpers/hashicorp-vault` |
| `DotenvVaultHelper` | `'dotenv-vault'` | Static (`.env.vault`) | `@dotenvx/dotenvx` | `@venizia/ignis-helpers/dotenv-vault` |

Only `HashiCorpVaultHelper` supports dynamic leases; the other two throw `ApplicationError` on `lease()`. Both optional peers load lazily through `Modular.load()`.

## Common tasks

### Read a static value or bundle

```typescript
const password = await secrets.get({ path: 'secret/data/app', key: 'DB_PASSWORD' });
const fallback = await secrets.get({
  path: 'secret/data/app',
  key: 'OPTIONAL_KEY',
  defaultValue: 'default',
});
const bundle = await secrets.getBundle({ path: 'secret/data/app' });
```

`get()` checks own properties only and returns `''` unchanged rather than substituting `defaultValue`. Cache entries expire lazily on the next `get()` or `getBundle()` call (there is no background sweep).

### Connect to HashiCorp Vault

Install `node-vault` first (`bun add node-vault`). Always call `configure()` before reading secrets, and call `await vault.shutdown()` on stop to clear timers, revoke tracked leases, and empty the cache.

```typescript
import {
  AppEnvs,
  SecretHelperFactory,
  SecretProviders,
  VaultAuthMethods,
} from '@venizia/ignis-helpers';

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
```

Use `https://` for `endpoint`; `http://` sends tokens and secrets in cleartext. For all `VaultAuthSchema` modes (`token`, `app-role`, `kubernetes`) and `ISecretHelper` / provider config tables, see [Secrets & Vault reference](/references/base/secrets).

### Open a dynamic, rotating credential

Call `lease()` to track a lease-bearing secret and subscribe with `onRotate()` or `registerRotatable()`:

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';
import type { ISecretRotatable } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['secrets']);
const lease = await vault.lease({
  path: 'database/creds/app-role',
  key: 'datasources.PostgresDataSource',
});

vault.onRotate(({ key, lease: nextLease }) => {
  logger.info('Rotated | key: %s | ttl: %s %s', key, nextLease.ttl.value, nextLease.ttl.unit);
});

const target: ISecretRotatable = {
  onSecretRotated: async ({ key, secret }) => {
    logger.info('Rotated secret for %s (%d keys)', key, Object.keys(secret).length);
  },
};

vault.registerRotatable({ key: 'datasources.PostgresDataSource', target });
```

### Read a static `.env.vault`

Install `@dotenvx/dotenvx` first (`bun add @dotenvx/dotenvx`):

```typescript
import { AppEnvs, SecretHelperFactory, SecretProviders } from '@venizia/ignis-helpers';

const dotenvSecrets = await SecretHelperFactory.create({
  provider: SecretProviders.DOTENV_VAULT,
  config: {
    path: '.env.vault',
    dotenvKey: AppEnvs.getRequired('APP_ENV_DOTENV_KEY'),
  },
});
await dotenvSecrets.configure();
```

## Limits and errors

> [!WARNING] Compiled binaries cannot auto-load optional peers
> `Modular.load()` keeps module specifiers dynamic so `Bun.build` does not bundle them. In a `bun build --compile` binary, either inject `client`/`decode`, call `Modular.register()` with a static import, or set `compile: { aot: true, aotAllowCodeFromDisk: true }` with `node_modules` beside the binary.

- **Factory options for `system-envs`.** `SecretHelperFactory.create()` passes only `identifier` to `SystemEnvHelper`. Custom `cacheTTL` and `renewBeforeRatio` values are silently ignored for that provider.
- **Validation errors.** The constructor throws when `renewBeforeRatio` is outside `(0, 1]` or when `cacheTTL` is invalid. `HashiCorpVaultHelper` validates `auth` at construction and throws on invalid shapes.
- **Vault lifecycle.** Calling Vault methods before `configure()` throws `[HashiCorpVaultHelper] configure() must run before use`. Vault connects with `apiVersion: 'v1'`, unwraps KV v2 `data.data` objects, and stringifies non-string values with `JSON.stringify`.
- **Vault renewal errors.** `HashiCorpVaultHelper.renewRaw()` catches errors and returns `null`, so built-in Vault renewal failures rotate immediately rather than backing off.
- **Token renewal.** Renewable Vault tokens self-renew via `renewalDelayOf({ ttl })` (clamped between `1,000 ms` and `2,147,483,647 ms`) inside `ExecutionFrames.listener`. On failure it re-authenticates with capped exponential backoff (`1,000 ms` to `60,000 ms`). After `shutdown()`, `isClosed` stops in-flight `configure()` (after module load), renewals, and retries from arming timers or logging in again.
- **Dotenv overload.** `DotenvVaultHelper` calls `@dotenvx/dotenvx` with `overload: true`, overwriting matching `process.env` entries when loading the vault file.
- **In-flight calls during `shutdown()`.** An in-flight `lease()` throws `[lease] Provider is shut down`. An in-flight `getBundle()` returns the fetched value without writing it to the cache.
- **Rotation isolation.** `onRotate` handlers and `ISecretRotatable` targets run inside `ExecutionFrames.root()`, and each failure is logged without stopping other handlers. The next renewal timer is armed before dispatch.

## See also

- [Secrets & Vault guide](/guides/core-concepts/secrets-vault)
- [Secrets & Vault reference](/references/base/secrets)
- [Environment](/extensions/helpers/env/)
