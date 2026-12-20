---
title: Secrets & Vault
description: Read configuration and credentials from HashiCorp Vault, an encrypted .env.vault, or process.env behind one interface
difficulty: intermediate
---

# Secrets & Vault

The Secrets helper family reads configuration and credentials from a backend behind one `ISecretHelper` interface. Swap the provider and keep your calling code unchanged.

> [!TIP] Prefer `registerSecrets()` in an application
> Override `registerSecrets()` on your `BaseApplication` subclass to build the provider, hydrate static secrets into [Environment](/extensions/helpers/env/), and wire rotation automatically. See the [Secrets & Vault reference](/references/base/secrets) and the [guide](/guides/core-concepts/secrets-vault).

## Quick start

```typescript
import { SecretHelperFactory, SecretProviders } from '@venizia/ignis-helpers';

const secrets = await SecretHelperFactory.create({
  provider: SecretProviders.SYSTEM_ENVS,
});
await secrets.configure();

const value = await secrets.get({ path: 'ignored', key: 'APP_ENV_DB_PASSWORD' });
```

Pass `SecretProviders.HASHICORP_VAULT` (with `config: { endpoint, auth }`) or `SecretProviders.DOTENV_VAULT` to switch backends.

## Providers

| Provider | `SecretProviders` value | Type | Optional peer | Subpath export |
|---|---|---|---|---|
| `SystemEnvHelper` | `'system-envs'` | Static (`process.env`) | none | `@venizia/ignis-helpers` |
| `HashiCorpVaultHelper` | `'hashicorp-vault'` | KV + dynamic leases | `node-vault` | `@venizia/ignis-helpers/hashicorp-vault` |
| `DotenvVaultHelper` | `'dotenv-vault'` | Static (`.env.vault`) | `@dotenvx/dotenvx` | `@venizia/ignis-helpers/dotenv-vault` |

Only `HashiCorpVaultHelper` supports dynamic, lease-bearing credentials. The other two throw an `ApplicationError` on `lease()`.

## How it works

- **Shared base class.** `AbstractSecretHelper` provides TTL caching, lease tracking, renewal scheduling, and rotation dispatch. Concrete providers implement `fetchRaw`, `renewRaw`, and `revokeRaw`.
- **TTL-cached reads.** `get()` and `getBundle()` cache bundles by `path` for `cacheTTL` (an `IDuration`).
- **Lazy eviction.** There is no background cache sweep. Every `get()` or `getBundle()` call removes all expired entries before checking the requested path.
- **Automatic lease and token renewal.** `lease()` and Vault token renewal compute delays through `renewalDelayOf({ ttl })` (`ttl * renewBeforeRatio`, clamped between `1,000 ms` and `2,147,483,647 ms`).
- **Rotation and backoff.** When a lease is non-renewable or `renewRaw()` returns `null`, the helper fetches a fresh lease and dispatches rotation. When `renewRaw()` or `rotate()` throws, it retries with exponential backoff (starting at `1,000 ms`, no jitter).
- **Lazy peer loading.** `node-vault` and `@dotenvx/dotenvx` load through `Modular.load()` at runtime, so importing `@venizia/ignis-helpers` never requires either peer.

## Common tasks

### Read a static value or bundle

Use `get()` for a single key (with optional `defaultValue`) or `getBundle()` for the full key-value map.

```typescript
const password = await secrets.get({ path: 'secret/data/app', key: 'DB_PASSWORD' });
const fallback = await secrets.get({
  path: 'secret/data/app',
  key: 'OPTIONAL_KEY',
  defaultValue: 'default',
});
const bundle = await secrets.getBundle({ path: 'secret/data/app' });
```

`get()` checks own properties only and returns `''` unchanged rather than substituting `defaultValue`.

### Connect to HashiCorp Vault

Install the optional peer first: `bun add node-vault`. Always call `configure()` before reading secrets.

```typescript
import {
  SecretHelperFactory,
  SecretProviders,
  VaultAuthMethods,
} from '@venizia/ignis-helpers';

const vault = await SecretHelperFactory.create({
  provider: SecretProviders.HASHICORP_VAULT,
  config: {
    endpoint: 'https://vault.internal:8200',
    auth: {
      method: VaultAuthMethods.APP_ROLE,
      roleId: 'your-role-id',
      secretId: 'your-secret-id',
    },
  },
});
await vault.configure();
```

`VaultAuthSchema` (from `@venizia/ignis-helpers/hashicorp-vault`) supports three auth shapes:

| `auth.method` | Fields | Default |
|---|---|---|
| `'token'` | `token` | required |
| `'app-role'` | `roleId`, `secretId`, `mountPath?` | `mountPath`: `'approle'` |
| `'kubernetes'` | `role`, `jwtPath?`, `mountPath?` | `mountPath`: `'kubernetes'`; `jwtPath`: `'/var/run/secrets/kubernetes.io/serviceaccount/token'` |

### Open a dynamic, rotating credential

Call `lease()` to track a lease-bearing secret and subscribe with `onRotate()`.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['secrets']);
const lease = await vault.lease({
  path: 'database/creds/app-role',
  key: 'datasources.PostgresDataSource',
});

vault.onRotate(({ key, lease: nextLease }) => {
  logger.info('Rotated | key: %s | ttl: %s %s', key, nextLease.ttl.value, nextLease.ttl.unit);
});
```

### Rebuild a live consumer on rotation

`registerRotatable()` connects an `ISecretRotatable` directly to a lease key without going through `onRotate()`.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers';
import type { ISecretRotatable } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['secrets']);

const target: ISecretRotatable = {
  onSecretRotated: async ({ key, secret }) => {
    logger.info('Rotated secret for %s (%d keys)', key, Object.keys(secret).length);
  },
};

vault.registerRotatable({ key: 'datasources.PostgresDataSource', target });
```

### Read a static `.env.vault`

Install the optional peer first: `bun add @dotenvx/dotenvx`.

```typescript
import { SecretHelperFactory, SecretProviders } from '@venizia/ignis-helpers';

const dotenvSecrets = await SecretHelperFactory.create({
  provider: SecretProviders.DOTENV_VAULT,
  config: {
    path: '.env.vault',
    dotenvKey: process.env.DOTENV_KEY,
  },
});
await dotenvSecrets.configure();
```

### Shut down cleanly

Call `shutdown()` on application stop to clear timers, revoke tracked leases, and empty the cache.

```typescript
await vault.shutdown();
```

## API and options

### `ISecretHelper` interface

| Method | Purpose |
|---|---|
| `configure()` | Authenticates or prepares the backend (default is a no-op) |
| `get({ path, key?, defaultValue? })` | Reads one cached key or the full bundle when `key` is omitted |
| `getBundle({ path })` | Reads the cached key-value bundle at `path` |
| `lease({ path, key })` | Opens a dynamic lease and starts renewal (HashiCorp Vault only) |
| `onRotate(handler)` | Subscribes to `ISecretRotationEvent` (`{ key, lease }`) |
| `registerRotatable({ key, target })` | Connects an `ISecretRotatable` target to a lease key |
| `shutdown()` | Stops timers, revokes tracked leases, and clears cache |

### `SecretHelperFactory.create()` options

| Option | Default | Meaning |
|---|---|---|
| `provider` | required | `'system-envs'`, `'hashicorp-vault'`, or `'dotenv-vault'` |
| `identifier` | `undefined` | Optional logger identifier for the helper instance |
| `cacheTTL` | `{ value: 5, unit: 'minute' }` | Cache TTL for `get()` and `getBundle()` |
| `renewBeforeRatio` | `0.66` | Fraction of lease TTL before renewal |
| `config` | required for Vault | Provider-specific config object (see tables below) |

### `HashiCorpVaultHelper` config

| Option | Default | Meaning |
|---|---|---|
| `endpoint` | required | Vault server base URL |
| `auth` | required | Token, AppRole, or Kubernetes auth config |
| `client` | `undefined` | Optional injected `node-vault`-compatible client |

### `DotenvVaultHelper` config

| Option | Default | Meaning |
|---|---|---|
| `path` | `'.env.vault'` | Path to the encrypted vault file |
| `dotenvKey` | `undefined` | Decryption key passed as `DOTENV_KEY` |
| `decode` | `undefined` | Optional custom decoder replacing `@dotenvx/dotenvx` |

## Limits and errors

> [!WARNING] Compiled binaries cannot auto-load optional peers
> `Modular.load()` keeps module specifiers dynamic so `Bun.build` does not bundle them. In a `bun build --compile` binary, either inject `client`/`decode`, call `Modular.register()` with a static import, or set `compile: { aot: true, aotAllowCodeFromDisk: true }` with `node_modules` beside the binary.

- **Factory options for `system-envs`.** `SecretHelperFactory.create()` passes only `identifier` to `SystemEnvHelper`. Custom `cacheTTL` and `renewBeforeRatio` values are ignored for that provider.
- **Validation errors.** The constructor throws when `renewBeforeRatio` is outside `(0, 1]` or when `cacheTTL` is invalid. `HashiCorpVaultHelper` validates `auth` at construction and throws on invalid shapes.
- **Vault lifecycle.** Calling Vault methods before `configure()` throws `[HashiCorpVaultHelper] configure() must run before use`. Vault connects with `apiVersion: 'v1'`, unwraps KV v2 `data.data` objects, and stringifies non-string values with `JSON.stringify`.
- **Vault renewal errors.** `HashiCorpVaultHelper.renewRaw()` catches errors and returns `null`, so built-in Vault renewal failures rotate immediately rather than backing off.
- **Token renewal.** When a Vault token is renewable, `configure()` schedules self-renewal through `renewalDelayOf({ ttl })` (clamped between `1,000 ms` and `2,147,483,647 ms`) inside `ExecutionFrames.listener` (its own root frame when an execution runner is installed). On failure it re-authenticates, retrying failed re-auth with capped exponential backoff (`1,000 ms` to `60,000 ms`). After `shutdown()`, `isClosed` stops in-flight `configure()` (after module load), renewals, and retries from arming a timer or logging in again.
- **Dotenv overload.** `DotenvVaultHelper` calls `@dotenvx/dotenvx` with `overload: true`, which overwrites matching `process.env` entries when loading the vault file.
- **In-flight calls during `shutdown()`.** An in-flight `lease()` throws `[lease] Provider is shut down`. An in-flight `getBundle()` returns the fetched value without writing it to the cache.
- **Rotation isolation.** `onRotate` handlers and `ISecretRotatable` targets run inside `ExecutionFrames.root()`, and each failure is logged without stopping other handlers. The next renewal timer is armed before dispatch.

## See also

- [Secrets & Vault reference](/references/base/secrets)
- [Secrets & Vault guide](/guides/core-concepts/secrets-vault)
- [Environment](/extensions/helpers/env/)
- [DataSources](/references/base/datasources)
