---
title: Secrets & Vault Reference
description: Technical reference for ISecretHelper, TSecretRegistration, HashiCorpVaultHelper, DotenvVaultHelper, boot lifecycle, and pool rotation.
difficulty: advanced
---

# Secrets & Vault Reference

API and lifecycle reference for IGNIS's secrets subsystem. For setup examples and usage walkthroughs, see the [Secrets & Vault guide](/guides/core-concepts/secrets-vault).

## Core exports

Import common types, constants, `AbstractSecretHelper`, `SystemEnvHelper`, and `SecretHelperFactory` from `@venizia/ignis-helpers`. Import `HashiCorpVaultHelper` from `@venizia/ignis-helpers/hashicorp-vault` and `DotenvVaultHelper` from `@venizia/ignis-helpers/dotenv-vault` (subpath-only because they load optional peers via `Modular.load`).

| Export | Kind | Purpose |
|---|---|---|
| `ISecretHelper` | Interface | Provider contract: `configure()`, `get()`, `getBundle()`, `lease()`, `onRotate()`, `registerRotatable()`, `shutdown()` |
| `AbstractSecretHelper` | Abstract class | Shared TTL cache, lease registry, renewal scheduler, backoff retry, `onRotate` dispatch; subclasses implement `fetchRaw`, `renewRaw`, `revokeRaw` |
| `SystemEnvHelper` | Class | Default static provider reading `process.env`; `lease()` throws |
| `HashiCorpVaultHelper` | Class | KV v2 reads + dynamic leases + token self-renewal; optional peer `node-vault` |
| `DotenvVaultHelper` | Class | Decrypts `.env.vault` via optional peer `@dotenvx/dotenvx`; static only (`lease()` throws) |
| `SecretHelperFactory` | Class | `SecretHelperFactory.create(registration)` builds the provider and checks optional peer availability |
| `SecretProviders` | `ConstClass` | `SYSTEM_ENVS` (`'system-envs'`), `HASHICORP_VAULT` (`'hashicorp-vault'`), `DOTENV_VAULT` (`'dotenv-vault'`) |
| `VaultAuthMethods` | `ConstClass` | `TOKEN` (`'token'`), `APP_ROLE` (`'app-role'`), `KUBERNETES` (`'kubernetes'`) |
| `ISecretRotatable` | Interface | Consumer hook: `onSecretRotated(opts: { key: string; secret: Record<string, string> }): Promise<void>` |

## `ISecretHelper` contract

```typescript
interface ISecretHelper extends IConfigurable {
  get(opts: { path: string; key: string; defaultValue?: undefined }): Promise<string | undefined>;
  get<TDefault>(opts: { path: string; key: string; defaultValue: TDefault }): Promise<string | TDefault>;
  get(opts: { path: string; key?: undefined }): Promise<Record<string, string>>;
  get(opts: IGetSecretOptions): Promise<unknown>;
  getBundle(opts: { path: string }): Promise<Record<string, string>>;
  lease(opts: { path: string; key: string }): Promise<ISecretLease>;
  onRotate(handler: (event: ISecretRotationEvent) => TValueOrPromise<void>): void;
  registerRotatable(opts: { key: string; target: ISecretRotatable }): void;
  shutdown(): Promise<void>;
}

interface ISecretLease {
  value: Record<string, string>;
  leaseId: string;
  ttl: IDuration;
  renewable: boolean;
}

interface ISecretRotationEvent {
  key: string;
  lease: ISecretLease;
}
```

`get()` and `getBundle()` read static values with TTL caching. `lease()` opens a dynamic lease and is supported only by `HashiCorpVaultHelper` (`SystemEnvHelper` and `DotenvVaultHelper` throw).

## Registration options (`TSecretRegistration`)

Returned from `BaseApplication.registerSecrets()` (default: `{ provider: SecretProviders.SYSTEM_ENVS }`).

| Option | Type | Default | Description |
|---|---|---|---|
| `provider` | `TSecretProvider` | required | `'system-envs'`, `'hashicorp-vault'`, or `'dotenv-vault'` |
| `config` | Provider-specific | required for `'hashicorp-vault'`; optional for `'dotenv-vault'`; `undefined` for `'system-envs'` | Provider options (see tables below) |
| `hydrate` | `Array<ISecretHydrateEntry>` | `[]` | Static paths fetched at boot and merged into `process.env` and `AppEnvs` (`{ path, prefix?, keys? }`; `keys` wins over `prefix`) |
| `lease` | `Array<ISecretLeaseEntry>` | `[]` | Dynamic lease entries (`{ key, path }`), wired to matching `ISecretRotatable` bindings |
| `renewBeforeRatio` | `number` | `0.66` | Renews leases at `ttl * ratio`; must be in `(0, 1]` or constructor throws. Ignored by `system-envs` and `dotenv-vault` |
| `cacheTTL` | `IDuration` | `{ value: 5, unit: DurationUnits.MINUTE }` | Cache TTL for `get()` / `getBundle()`. Ignored by `system-envs` |

Legacy keys `cacheTTLSeconds` and `cacheTtlSeconds` are typed `never` and rejected at compile time.

### HashiCorp Vault `config` (`IHashiCorpVaultHelperOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `endpoint` | `string` | required | Vault base URL. Use `https://`; `http://` sends tokens and secrets in cleartext |
| `auth` | `TVaultAuth` | required | Validated by `VaultAuthSchema` on construction (see below) |
| `client` | `IVaultClient` | `undefined` | Optional pre-built client (bypasses `node-vault` peer check, useful for tests or compiled binaries) |

`VaultAuthSchema` discriminated union on `method`:

| `method` | Required fields | Optional fields (with defaults) |
|---|---|---|
| `'token'` (`VaultAuthMethods.TOKEN`) | `token: string` | None |
| `'app-role'` (`VaultAuthMethods.APP_ROLE`) | `roleId: string`, `secretId: string` | `mountPath?: string` (default `'approle'`) |
| `'kubernetes'` (`VaultAuthMethods.KUBERNETES`) | `role: string` | `jwtPath?: string` (default `'/var/run/secrets/kubernetes.io/serviceaccount/token'`), `mountPath?: string` (default `'kubernetes'`) |

### Dotenv Vault `config` (`IDotenvVaultHelperOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `path` | `string` | `'.env.vault'` | Path to the encrypted vault file |
| `dotenvKey` | `string` | `undefined` | Decryption key passed as `DOTENV_KEY` to `@dotenvx/dotenvx` |
| `decode` | `function` | `undefined` | Custom decoder hook (bypasses `@dotenvx/dotenvx` peer check) |

`DotenvVaultHelper` invokes `dotenvx.config({ path, DOTENV_KEY?, overload: true })`, which also mutates `process.env` when loading.

## Boot lifecycle

`BaseApplication` inserts two boot steps into the sequence:

1. **`HYDRATE_SECRETS` (immediately after `preConfigure`, before `registerDataSources`):**
   - Calls `registerSecrets()` and constructs the provider with `SecretHelperFactory.create({ ...registration, identifier: 'app' })`.
   - Runs `provider.configure()`, merges each `hydrate` entry into `process.env` and `AppEnvs`, and opens each `lease` entry.
   - Binds the provider as a singleton at `CoreBindings.APPLICATION_CONFIG` (`@app/config`).
   - Registers a `secrets.shutdown` post-stop hook that runs `provider.shutdown()` when `application.stop()` executes.
2. **`WIRE_SECRET_ROTATABLES` (immediately after `registerContributedDataSources`, before `registerControllers`):**
   - Resolves each `lease` entry's `key` from the container and calls `provider.registerRotatable({ key, target })` if the instance exposes `onSecretRotated`. Waiting until after contributed datasources ensures component-contributed datasources are wired too.

### Failure policy

| Condition | `Environment.DEVELOPMENT_ENVS` (`local`, `debug`, `development`, `dev`, `sit`) | Other named environments |
|---|---|---|
| Provider auth, fetch, or lease throws | Logs warning, shuts down partial provider, falls back to `SystemEnvHelper` | Throws `ApplicationError`, aborts boot |
| Empty hydrate bundle with `keys` or non-empty `prefix` | Logs warning, continues | Throws `ApplicationError`, aborts boot |
| Empty hydrate bundle with neither `keys` nor `prefix` | Logs warning, continues | Logs warning, continues |

> [!WARNING] Unset NODE_ENV currently triggers the development fallback
> `hydrateSecrets()` checks `Environment.current`, which defaults to `'development'` when `NODE_ENV` is unset. Always set `NODE_ENV` explicitly outside development so Vault errors and empty bundles fail closed.

## Renewal, backoff, and rotation machinery

- **Renewal scheduling (`AbstractSecretHelper`):** Delays are computed as `ttl * renewBeforeRatio` and clamped to `[1_000 ms, 2_147_483_647 ms]` so tiny TTLs never busy-loop and huge TTLs never overflow `setTimeout`.
- **Lease renewal vs rotation:** When a lease timer fires, `renewRaw()` extends the lease. If the lease is non-renewable or `renewRaw()` returns `null` (rejected or max TTL reached), `fetchRaw()` mints fresh credentials, arms the next timer first, and dispatches rotation. Transient renewal errors retry with exponential backoff starting at `1_000 ms` (no jitter, capped at `2_147_483_647 ms`).
- **Vault token self-renewal (`HashiCorpVaultHelper`):** Renewable auth tokens renew on the same `renewBeforeRatio` schedule. On renewal failure or expiry, the helper re-runs `login()`; failed re-authentication retries with exponential backoff starting at `1_000 ms` and capped at `60_000 ms`.
- **Rotation dispatch:** Runs `onRotate` handlers first, then registered `ISecretRotatable` targets for that key in series (each inside `ExecutionFrames.root`). A throwing handler is logged and does not block subsequent handlers.
- **Shutdown:** `shutdown()` sets the closed flag, clears all timers, revokes every tracked lease via `revokeRaw()`, and clears lease and cache maps. Calling `lease()` after shutdown throws.

## Relational datasource soft-evict (`onSecretRotated`)

`AbstractRelationalDataSource` implements `ISecretRotatable`:

1. If the datasource uses deferred open and has not opened yet, it updates `this.settings` (`{ username, password }` -> `{ user, password }`) and returns.
2. Otherwise, it snapshots `this.client` and `this.settings`, merges the new credentials into `this.settings`, and runs `configure()` to build a new client while the old client stays live.
3. Wires a new driver and Drizzle connector from the new client. If step 2 or 3 fails, it restores `this.settings` and `this.client`, drains any half-built client, and rethrows.
4. Atomically swaps `this.client`, `this.driver`, and `this.connector`.
5. Drains the old client via `end()` (or `close()` if `end()` is absent) so in-flight transactions finish cleanly.

> [!WARNING] configure() must read from this.settings
> `onSecretRotated()` throws `configure() assigned no new client` if `configure()` does not assign a fresh `this.client`, and silently reconnects with old credentials if `configure()` ignores `this.settings`.

## See also

- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault) - Provider setup and usage examples
- [DataSources](./datasources) - Relational datasource lifecycle
- [Environment Variables](/references/configuration/environment-variables) - `AppEnvs` hydration target
