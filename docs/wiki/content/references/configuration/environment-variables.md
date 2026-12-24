---
title: Environment Variables Reference
description: "Environment variables IGNIS actually reads, surprising defaults, read timing, validation quirks, and security warnings."
difficulty: beginner
---

# Environment Variables Reference

IGNIS prefixes framework variables with `APP_ENV_` to avoid collisions with system variables such as `PATH` or `HOME`. Read them through `AppEnvs` from `@venizia/ignis-helpers` rather than `process.env`, so values stay in sync after vault hydration.

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

const host = AppEnvs.get('APP_ENV_POSTGRES_HOST');
const sameHost = AppEnvs.get(EnvironmentKeys.APP_ENV_POSTGRES_HOST);
```

See the [Environment helper](/extensions/helpers/env/) for `get`, `getRequired`, `merge`, and transform options.

## Variables IGNIS reads directly

Everything not listed here (`APP_ENV_POSTGRES_*`, `APP_ENV_JWT_*`, `APP_ENV_APPLICATION_SECRET`, `APP_ENV_APPLICATION_ROLES`, `APP_ENV_SERVER_BASE_PATH`, `APP_ENV_MINIO_*`, `APP_ENV_MAIL_*`) is a **naming convention only**. Setting those variables changes nothing in IGNIS unless your own code reads them.

| Variable | Default | Read timing and surprises |
| --- | --- | --- |
| `APP_ENV_APPLICATION_NAME` | `'APP'` | Read once at module load for logger prefix and Pino log filenames. The startup banner prints `'PNT'` when unset. |
| `APP_ENV_APPLICATION_TIMEZONE` | `'UTC'` | Printed in the startup banner only. Date operations ignore it; pass `tz` to `TemporalHelper`. |
| `APP_ENV_SERVER_HOST` | `'localhost'` | Fallback host (see priority order below). |
| `APP_ENV_SERVER_PORT` | `3000` | Fallback port (`0` to `65535`; `0` requests an ephemeral OS port). |
| `HOST` | _(unset)_ | Unprefixed; overrides `APP_ENV_SERVER_HOST`. Not stored in `AppEnvs`. |
| `PORT` | _(unset)_ | Unprefixed; overrides `APP_ENV_SERVER_PORT`. Not stored in `AppEnvs`. |
| `APP_ENV_AUTO_PROVISION_COLLECTION` | `false` | Creates missing search collections on first use. Parsed with [`Parser.toBoolean`](/references/utilities/parse); non-boolean values stop boot. Constructor `autoProvision` overrides it. |
| `DEBUG` | _(unset)_ | Namespace pattern or any non-false-word value. First evaluation is cached for the process; later env changes do nothing unless `LoggerFactory.use({ level })` overrides it. |
| `NODE_ENV` | _(unset)_ | Security-sensitive code reads `Environment.ambient` and fails closed when unset (see [Debug and security behavior](#debug-and-security-behavior)). |
| `RUN_MODE` | _(unset)_ | Printed in the startup banner only. |
| `APPLICATION_ENV_PREFIX` | `'APP_ENV'` | Unprefixed bootstrap var. Read once when `@venizia/ignis-helpers` loads; blank falls back to `'APP_ENV'`. Not in `AppEnvs`. |
| `ALLOW_EMPTY_ENV_VALUE` | _(unset, allows empty)_ | Unprefixed bootstrap var. Set a false word to reject empty `APP_ENV_*` values at boot (see [Validation](#validation)). Not in `AppEnvs`. |

### Host and port priority

Host and port resolution checks candidates in this order:

1. Explicit `host` or `port` in the application constructor `config`.
2. `HOST` or `PORT` from `process.env`.
3. `APP_ENV_SERVER_HOST` or `APP_ENV_SERVER_PORT` from `process.env`.
4. Defaults (`'localhost'` and `3000`).

For `port`, IGNIS skips blank and invalid candidates (such as `PORT=abc` or Docker's `PORT=tcp://...`) and picks the first integer from `0` to `65535`. Because `0` is valid, it requests an ephemeral OS port rather than falling through.

## Convention variables with security requirements

### PostgreSQL (`APP_ENV_POSTGRES_*`)

Wire these into your DataSource manually. Percent-encode `user` and `password` whenever building a connection URL:

```typescript
import { datasource } from '@venizia/ignis';
import { BaseDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Pool } from 'pg';

interface IDataSourceConfigs {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

@datasource({ driver: NodePostgresDriver })
export class PostgresDataSource extends BaseDataSource<IDataSourceConfigs> {
  constructor() {
    super({
      name: PostgresDataSource.name,
      config: {
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST', { defaultValue: 'localhost' }),
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: (raw) => {
            return Parser.toNumber({ input: raw });
          },
          defaultValue: 5432,
        }),
        database: AppEnvs.getRequired('APP_ENV_POSTGRES_DATABASE'),
        user: AppEnvs.get('APP_ENV_POSTGRES_USERNAME', { defaultValue: 'postgres' }),
        password: AppEnvs.getRequired('APP_ENV_POSTGRES_PASSWORD'),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;
    const encodedUser = encodeURIComponent(user);
    const encodedPassword = encodeURIComponent(password);

    return `postgresql://${encodedUser}:${encodedPassword}@${host}:${port}/${database}`;
  }
}
```

`BaseDataSource` from `@venizia/ignis-connectors/postgres` is an alias for `BasePostgresDataSource`.

### Authentication (`APP_ENV_JWT_SECRET`, `APP_ENV_APPLICATION_SECRET`)

`AuthenticateComponent` never reads these variables directly. Pass them through the `jwtOptions` binding.

- **Missing, placeholder, or short `jwtSecret` stops boot.** `AuthenticateComponent` throws if `jwtSecret` is missing, equals `'unknown_secret'`, or is shorter than 32 UTF-8 bytes (`openssl rand -base64 48`).
- **`APP_ENV_APPLICATION_SECRET` has no minimum length.** When set, it enables AES payload encryption (default cipher: `aes-256-cbc`).

## Logging variables

| Variable | Default | Surprise |
| --- | --- | --- |
| `APP_ENV_LOGGER_FOLDER_PATH` | _(unset)_ | File logging is off when unset. |
| `APP_ENV_LOGGER_FORMAT` | `'text'` (Winston) / `'json'` (Pino) | Defaults differ by provider. |
| `APP_ENV_LOGGER_LEVEL` | `'debug'` | Floor (`emerg`, `error`, `warn`, `info`, `debug`). `ConsoleLogger` ignores it; Winston and Pino honor it. |
| `APP_ENV_LOGGER_INSPECT_DEPTH` | `5` | Non-negative integer for `%s`. |
| `APP_ENV_LOGGER_DO_REDACT` | `true` | Only literal `false` disables secret redaction. |
| `APP_ENV_LOGGER_MAX_STRING_LENGTH` | `2048` | `0` disables truncation. |
| `APP_ENV_LOGGER_COLOR` | _(unset)_ | Accepts `Parser.toBoolean` words; unrecognized value reads as unset. Non-dev `NODE_ENV` forces color off. |
| `NO_COLOR` | _(unset)_ | Any non-empty value disables console color. |
| `APP_ENV_LOGGER_FILE_FREQUENCY` | `'1h'` | Rotation frequency. |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | `'100m'` | Max size per file before rotation. |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | `'5d'` | `<n>d` retention, or file count for Pino. |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | `'YYYYMMDD_HH'` | Winston only. |
| `APP_ENV_LOGGER_DGRAM_HOST` | _(unset)_ | UDP transport host (Winston only). |
| `APP_ENV_LOGGER_DGRAM_PORT` | _(unset)_ | Must be `1` to `65535`; invalid value throws. |
| `APP_ENV_LOGGER_DGRAM_LABEL` | _(unset)_ | Winston only. |
| `APP_ENV_LOGGER_DGRAM_LEVELS` | _(unset)_ | Comma-separated levels (Winston only). |
| `APP_ENV_EXTRA_LOG_ENVS` | _(unset)_ | Extra `NODE_ENV` names allowed to emit `debug`. |

See [Logger debug and environment variables](/extensions/helpers/logger/reference/debug-and-env) and [Redaction](/extensions/helpers/redaction/) for provider differences and masking rules.

## Debug and security behavior

- **`DEBUG`:** Only blank or a false word (`false`, `0`, `no`, `off`, `n`, `disabled`) keeps `debug` off. `debug` lines also require `NODE_ENV` to be unset, in the recognized set, or listed in `APP_ENV_EXTRA_LOG_ENVS`.
- **Fail-closed sanitization:** `AppErrorMiddleware` and `RequestSpyMiddleware` read `Environment.ambient`. Unset, unrecognized, and non-development `NODE_ENV` values stay sanitized.

## Secrets & Vault

`hydrateSecrets()` runs after `preConfigure()` and before `registerDataSources()`, overwriting `process.env` and merging into `AppEnvs`.

> [!WARNING] An unset NODE_ENV stops boot when secrets fail
> `hydrateSecrets()` checks `Environment.ambient`. Only explicit development names (`local`, `debug`, `development`, `dev`, `sit`) log a warning and fall back to `system-envs` when the provider fails, or continue when an entry with `keys` or a non-empty `prefix` resolves to nothing. When `NODE_ENV` is unset or names any other environment, boot aborts and shuts down the failed provider first so its timers and leases do not keep the process alive.

See the [Secrets & Vault guide](/guides/core-concepts/secrets-vault) for provider setup and helper APIs, and the [Secrets & Vault reference](/references/base/secrets) for boot lifecycle and option tables.

## Environment-specific files

On Bun 1.5.0, Bun loads files from the project root in this order (highest priority first):

1. `.env.local` (ignored when `NODE_ENV=test`).
2. Mode-specific file:
   - `NODE_ENV` unset, `dev`, `development`, or `staging` loads `.env.development`.
   - `NODE_ENV=production` loads `.env.production`.
   - `NODE_ENV=test` loads `.env.test`.
3. `.env`.

Bun never auto-loads `.env.dev` or `.env.staging`. A staging server without `.env.local` silently loads `.env.development`; pass `bun --env-file=<file>` or inject host env vars instead.

## Custom environment prefix

Set `APPLICATION_ENV_PREFIX` in the shell **before any framework import**, because `@venizia/ignis-helpers` reads it once at load time. A blank value falls back to `'APP_ENV'` instead of capturing all of `process.env`.

## Validation

Empty values are **allowed by default**. At boot, `validateEnvs()` reads `ALLOW_EMPTY_ENV_VALUE` from `process.env` and parses it with [`Parser.toBoolean`](/references/utilities/parse):

- False words (`false`, `0`, `no`, `off`, `n`, `disabled`) turn rejection on.
- True words (`true`, `1`, `yes`, `on`, `y`, `enabled`), blank, or unset keep empty values allowed.
- Any other value throws and stops boot.

When rejection is on, IGNIS checks every prefixed key stored in `AppEnvs` and throws on the first `''` or `undefined`. Whitespace-only values are not treated as empty by `Value.isEmpty`. Absent keys are never rejected here.

> [!WARNING] Setting true keeps the default permissive behavior
> Set `ALLOW_EMPTY_ENV_VALUE=false` (or another false word) to reject empty values. Add `.env` to `.gitignore` and use a secret manager in production.

## See also

- [Configuration Reference](./) - `EnvironmentKeys` split (read vs convention)
- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault) - Vault setup and helper usage
- [Secrets & Vault Reference](/references/base/secrets) - Boot hydration and option tables
