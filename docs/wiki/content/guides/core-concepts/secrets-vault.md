---
title: Secrets & Vault
description: Load secrets from HashiCorp Vault or an encrypted dotenv vault at boot, read them in services, and rotate dynamic database credentials without restarting.
difficulty: intermediate
---

# Secrets & Vault

Hard-coding credentials in `.env` files means rotating a leaked database password forces a redeploy across every server. IGNIS's secrets subsystem loads static secrets from a vault into `AppEnvs` at boot and rotates dynamic database credentials into live connection pools without a restart.

Everything here is opt-in: until you override `registerSecrets()`, IGNIS uses `SecretProviders.SYSTEM_ENVS`, which reads `process.env` as usual.

## Two ways secrets reach your app

- **Hydrate at boot** - IGNIS fetches configured secret paths before datasources start and merges them into `AppEnvs` and `process.env` (vault values win over existing env vars).
- **Inject the provider** - The live `ISecretHelper` is bound as a singleton at `CoreBindings.APPLICATION_CONFIG` (`@app/config`) for on-demand reads, dynamic leases, and rotation hooks.

## Configure a provider

Override `registerSecrets()` on your `BaseApplication` subclass.

### HashiCorp Vault

Supports static KV v2 bundles plus dynamic leases with automatic renewal and rotation. Install the optional peer dependency in your application:

```bash
bun add node-vault
```

```typescript
import { BaseApplication, type TValueOrPromise } from '@venizia/ignis';
import {
  AppEnvs,
  SecretProviders,
  type TSecretRegistration,
  VaultAuthMethods,
} from '@venizia/ignis-helpers';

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
      lease: [
        { key: 'datasources.PostgresDataSource', path: 'database/creds/app-role' },
      ],
    };
  }
}
```

Other supported `auth` shapes: `{ method: VaultAuthMethods.TOKEN, token }` for local development, or `{ method: VaultAuthMethods.KUBERNETES, role: 'my-app' }` in Kubernetes. If you compile a standalone binary with `Bun.build`, ship `node-vault` in `node_modules` beside the binary, inject a pre-built `client`, or call `Modular.register({ modules: { 'node-vault': nodeVault } })` at startup.

### Dotenv Vault

Decrypts an encrypted `.env.vault` file at boot (static only; `lease()` throws). Install the optional peer dependency:

```bash
bun add @dotenvx/dotenvx
```

```typescript
import { BaseApplication, type TValueOrPromise } from '@venizia/ignis';
import { AppEnvs, SecretProviders, type TSecretRegistration } from '@venizia/ignis-helpers';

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

- **No mapping** - store keys already named `APP_ENV_*` in the vault to merge them as-is.
- **`prefix`** - prepends the prefix to every key in the bundle.
- **`keys`** - explicit `{ vaultKey: 'APP_ENV_TARGET' }` map; wins over `prefix` and skips keys not listed.

## Read secrets on demand

Code that only needs static hydrated values reads `AppEnvs.get(...)` or `AppEnvs.getRequired(...)` directly. For on-demand cached reads, inject `CoreBindings.APPLICATION_CONFIG`:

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

  async fetchProviderKey(): Promise<string | undefined> {
    return this.secrets.get({ path: 'secret/data/myapp/stripe', key: 'apiKey' });
  }
}
```

## Rotate PostgreSQL credentials without a restart

`AbstractRelationalDataSource` already implements `onSecretRotated()`. To enable live rotation:

1. Configure a dynamic database role in Vault (such as `database/creds/app-role`).
2. Add a `lease` entry in `registerSecrets()` whose `key` matches your datasource binding key (`datasources.<ClassName>`).
3. Ensure your datasource builds its pool from `this.settings` inside `configure()`:

```typescript
override configure(): void {
  this.client = new Pool(this.settings);
}
```

> [!WARNING] Never hard-code connection URLs inside configure
> Rotation writes the new `{ username, password }` onto `this.settings` (mapped to `{ user, password }`) and re-runs `configure()`, swaps the new pool in, and drains the old pool so in-flight transactions finish. If `configure()` reads `AppEnvs` directly or uses a hard-coded URL, rotation rebuilds the pool with stale credentials.

Each running replica opens, renews, and revokes its own Vault lease independently. `BaseApplication` registers a `secrets.shutdown` post-stop hook that clears timers and revokes leases automatically when `application.stop()` runs.

## Behavior when the vault is unreachable

- **Development environments** (`local`, `debug`, `development`, `dev`, `sit`) - logs a warning, shuts down the partially built provider, falls back to `system-envs`, and continues booting.
- **Non-development environments** (`staging`, `uat`, `production`, or any other named environment) - throws an `ApplicationError` and aborts startup.

> [!WARNING] Always set NODE_ENV explicitly in production
> `hydrateSecrets()` currently reads `Environment.current`, which defaults to `'development'` when `NODE_ENV` is unset. Leaving `NODE_ENV` unset causes a Vault failure or empty secret bundle to fall back to `system-envs` instead of failing closed. Also note that an empty hydrate bundle aborts non-development boot only when the entry declares `keys` or a non-empty `prefix`; an entry with neither logs a warning and continues.

## See also

- [Secrets & Vault Reference](/references/base/secrets) - Full interfaces, options tables, lifecycle, and rotation machinery
- [DataSources](/guides/core-concepts/persistent/datasources) - Pool configuration and lifecycle
- [Environment Variables](/references/configuration/environment-variables) - Reading hydrated values with `AppEnvs`
