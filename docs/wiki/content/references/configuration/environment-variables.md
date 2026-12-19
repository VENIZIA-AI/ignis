---
title: Environment Variables Reference
description: "Complete reference of environment variables read by IGNIS and common application conventions."
difficulty: beginner
---

# Environment Variables Reference

Complete reference of environment variables read by IGNIS, plus common application conventions, grouped by category with defaults and required status.

## Overview

IGNIS uses the `APP_ENV_` prefix for framework environment variables to avoid conflicts with system variables such as `PATH` or `HOME`.

```bash
# IGNIS variable
APP_ENV_POSTGRES_HOST=localhost

# Unprefixed system variable (might conflict)
POSTGRES_HOST=localhost
```

### Accessing Environment Variables

Read prefixed values through `AppEnvs`. See the [Environment helper](/extensions/helpers/env/) for `get`, `getRequired`, `merge`, and transform options.

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

const host = AppEnvs.get('APP_ENV_POSTGRES_HOST');
const sameHost = AppEnvs.get(EnvironmentKeys.APP_ENV_POSTGRES_HOST);
```

## Quick Start Template

Copy the starter template in [Complete `.env.example`](#complete-env-example) to `.env` in your project root.

> [!IMPORTANT]
> Add `.env` to your `.gitignore` to avoid committing secrets.

## Application Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_APPLICATION_NAME` | No | `APP` (banner: `PNT`) | App name for logger prefix and banner |
| `APP_ENV_APPLICATION_TIMEZONE` | No | `UTC` | Printed in the startup banner only |
| `APP_ENV_APPLICATION_ROLES` | No | _(unset)_ | Convention for comma-separated roles |

`APP_ENV_APPLICATION_NAME` defaults to `'APP'` in `Defaults.APPLICATION_NAME` (used for the logger prefix and Pino log filenames), while the startup banner prints `'PNT'` when unset.

`APP_ENV_APPLICATION_TIMEZONE` is not read by date operations. Pass `tz` to [`TemporalHelper`](/extensions/helpers/temporal/) to control time zones.

### Example

```bash
APP_ENV_APPLICATION_NAME=ignis-backend
APP_ENV_APPLICATION_TIMEZONE=UTC
APP_ENV_APPLICATION_ROLES=api,worker
```

## Server Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_SERVER_HOST` | No | `localhost` | Server bind address |
| `APP_ENV_SERVER_PORT` | No | `3000` | Server port (`0` to `65535`; `0` is ephemeral) |
| `APP_ENV_SERVER_BASE_PATH` | No | _(unset)_ | Convention only (not read by IGNIS) |
| `HOST` | No | _(unset)_ | Overrides `APP_ENV_SERVER_HOST` |
| `PORT` | No | _(unset)_ | Overrides `APP_ENV_SERVER_PORT` |

### Example

```bash
# Development
APP_ENV_SERVER_HOST=localhost
APP_ENV_SERVER_PORT=3000
APP_ENV_SERVER_BASE_PATH=/api

# Production
APP_ENV_SERVER_HOST=0.0.0.0
APP_ENV_SERVER_PORT=8080
APP_ENV_SERVER_BASE_PATH=/v1/api
```

### Priority Order

Host and port resolution checks candidates in this order:

1. Explicit `host` or `port` passed to the application constructor.
2. `HOST` or `PORT` from `process.env` (cloud platform convention).
3. `APP_ENV_SERVER_HOST` or `APP_ENV_SERVER_PORT` from `process.env`.
4. Defaults (`localhost` and `3000`).

For `port`, IGNIS skips blank and invalid candidates and picks the first integer from `0` to `65535`. Because `0` is valid, it requests an ephemeral OS port. Neither `HOST` nor `PORT` uses the `APP_ENV` prefix, so `AppEnvs` does not store them.

## Database Variables (PostgreSQL)

These are `EnvironmentKeys` conventions for your own application code. IGNIS does not read them directly.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_POSTGRES_HOST` | Yes* | `localhost` | Database host |
| `APP_ENV_POSTGRES_PORT` | No | `5432` | Database port |
| `APP_ENV_POSTGRES_USERNAME` | Yes* | `postgres` | Database username |
| `APP_ENV_POSTGRES_PASSWORD` | Yes* | _(unset)_ | Database password |
| `APP_ENV_POSTGRES_DATABASE` | Yes* | _(unset)_ | Database name |

\*Required by convention when wiring a PostgreSQL DataSource.

### Example

```bash
# Local development
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=password
APP_ENV_POSTGRES_DATABASE=my_app_dev
```

### DataSource Configuration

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
        database: AppEnvs.get('APP_ENV_POSTGRES_DATABASE', { defaultValue: 'mydb' }),
        user: AppEnvs.get('APP_ENV_POSTGRES_USERNAME', { defaultValue: 'postgres' }),
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
    });
  }

  override configure(): TValueOrPromise<void> {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): TValueOrPromise<string> {
    const { host, port, user, password, database } = this.settings;

    return `postgresql://${user}:${password}@${host}:${port}/${database}`;
  }
}
```

> [!NOTE]
> `BaseDataSource` from `@venizia/ignis-connectors/postgres` is an alias for `BasePostgresDataSource`. Both names refer to the same class on that subpath.

## Authentication Variables

These are `EnvironmentKeys` conventions for your own application code. `AuthenticateComponent` receives its options programmatically and never reads these variables directly.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_APPLICATION_SECRET` | Yes* | _(unset)_ | AES passphrase for JWT payload encryption |
| `APP_ENV_JWT_SECRET` | Yes* | _(unset)_ | HMAC secret for signing JWT tokens |
| `APP_ENV_JWT_EXPIRES_IN` | No | _(unset)_ | Token expiration in seconds (e.g. `86400`) |

\*Required by convention when configuring JWS authentication.

### Security Requirements

- **Not read directly.** Pass secrets through the `jwtOptions` binding (`jwtSecret`, `applicationSecret`, `getTokenExpiresFn`).
- **Missing, placeholder, or short `jwtSecret` stops boot.** `AuthenticateComponent` throws if `jwtSecret` is missing, equals `'unknown_secret'`, or is shorter than 32 UTF-8 bytes.
- **`APP_ENV_APPLICATION_SECRET` is optional and has no minimum length.** When provided, it enables AES payload encryption (default cipher: `aes-256-cbc`).

### Generate Strong Secrets

```bash
openssl rand -base64 32  # 44 UTF-8 bytes (satisfies >= 32-byte minimum)
openssl rand -base64 48  # Matches the JWSTokenService error hint
```

### Example

```bash
APP_ENV_APPLICATION_SECRET=K8sX2mP9qR4tV7wZ1aD3fG6hJ9kL2nO5
APP_ENV_JWT_SECRET=M3nB6vC9xZ2aS5dF8gH1jK4lP7oI0uYq
APP_ENV_JWT_EXPIRES_IN=86400
```

### Common Expiration Values

| Value | Duration |
| --- | --- |
| `3600` | 1 hour |
| `86400` | 24 hours (1 day) |
| `604800` | 7 days |
| `2592000` | 30 days |

## Logging Variables

For full logger behavior, transports, redaction rules, and formatting, see the [Logger reference](/extensions/helpers/logger/reference).

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_LOGGER_FOLDER_PATH` | No | _(unset)_ | File log directory; file logging is OFF if unset |
| `APP_ENV_LOGGER_FORMAT` | No | `text` (Winston) / `json` (Pino) | Log output format (`text` or `json`) |
| `APP_ENV_LOGGER_LEVEL` | No | `debug` | Logger floor (`emerg`, `error`, `warn`, `info`, `debug`) |
| `APP_ENV_LOGGER_INSPECT_DEPTH` | No | `5` | Object inspect depth for `%s` (non-negative int) |
| `APP_ENV_LOGGER_DO_REDACT` | No | `true` | Secret redaction; only literal `false` disables it |
| `APP_ENV_LOGGER_MAX_STRING_LENGTH` | No | `2048` | Max string length in log args (`0` disables cap) |
| `APP_ENV_LOGGER_COLOR` | No | _(unset)_ | ANSI color boolean word; unrecognized = unset |
| `NO_COLOR` | No | _(unset)_ | Any non-empty value disables console color |
| `APP_ENV_LOGGER_FILE_FREQUENCY` | No | `1h` | Log file rotation frequency |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | No | `100m` | Max size per log file before rotation |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | No | `5d` | Log retention (`<n>d` or count for Pino) |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | No | `YYYYMMDD_HH` | Rotated file date pattern (Winston only) |
| `APP_ENV_LOGGER_DGRAM_HOST` | No | _(unset)_ | UDP log transport host (Winston only) |
| `APP_ENV_LOGGER_DGRAM_PORT` | No | _(unset)_ | UDP port (`1` to `65535`; invalid throws) |
| `APP_ENV_LOGGER_DGRAM_LABEL` | No | _(unset)_ | Label for UDP logs (Winston only) |
| `APP_ENV_LOGGER_DGRAM_LEVELS` | No | _(unset)_ | Comma-separated UDP levels (Winston only) |
| `APP_ENV_EXTRA_LOG_ENVS` | No | _(unset)_ | Extra `NODE_ENV` names allowed to log `debug` |

Key details:

- **`APP_ENV_LOGGER_FOLDER_PATH`:** When unset, the startup banner prints `LogPath: ./` and the server startup log prints the current working directory, even though file logging stays OFF.
- **`APP_ENV_LOGGER_FORMAT`:** Winston defaults to `'text'`. Pino defaults to `'json'` (NDJSON to stdout) and only uses `pino-pretty` when set to `'text'`.
- **`APP_ENV_LOGGER_LEVEL`:** Trimmed and lowercased. Unrecognized values warn to `console.warn` and fall back to `'debug'`.
- **`APP_ENV_LOGGER_INSPECT_DEPTH`:** Unset, blank, invalid, or negative values fall back to `5`.
- **`APP_ENV_LOGGER_DO_REDACT`:** Read per call. Only the exact literal `'false'` turns off key and string masking; other false words keep redaction ON. Structural projection and string capping stay active. Never disable it in production.
- **`APP_ENV_LOGGER_MAX_STRING_LENGTH`:** Truncates long strings in log arguments while preserving total length. `stack`, `stacktrace`, and `stack_trace` are exempt. A blank value (`''` or whitespace) coerces to `0` and disables capping; unset, non-numeric, non-finite, or negative values fall back to `2048`.
- **`APP_ENV_LOGGER_COLOR` and `NO_COLOR`:** Resolution checks `APP_ENV_LOGGER_COLOR` first, then `NO_COLOR`, then `Environment.current`. Unrecognized color values are ignored instead of throwing. When `NODE_ENV` is unset, `Environment.current` falls back to `'development'` and leaves color undecided (Winston defaults to `true`; `pino-pretty` detects TTY). Matching against `DEVELOPMENT_ENVS` is case-sensitive, so uppercase values such as `DEV` or `DEVELOPMENT` return `false`.
- **`APP_ENV_LOGGER_FILE_FREQUENCY` and `APP_ENV_LOGGER_FILE_MAX_FILES`:** Pino maps `'1h'` to `'hourly'` and `'1d'`/`'24h'` to `'daily'` (other values warn and fall back to `'hourly'`), and converts `'<n>d'` to a file count based on frequency. Pino ignores `APP_ENV_LOGGER_FILE_DATE_PATTERN`.
- **`APP_ENV_LOGGER_DGRAM_*`:** Winston enables UDP logging only when `host`, `port`, `label`, and non-empty `levels` are all present.
- **`APP_ENV_EXTRA_LOG_ENVS`:** Comma-separated, trimmed environment names added to the default set allowed to emit `debug` logs when `DEBUG` is open. Matching against `NODE_ENV` is case-sensitive.

### Example

```bash
# File logging
APP_ENV_LOGGER_FOLDER_PATH=./app_data/logs

# UDP logging (Winston)
APP_ENV_LOGGER_DGRAM_HOST=127.0.0.1
APP_ENV_LOGGER_DGRAM_PORT=5000
APP_ENV_LOGGER_DGRAM_LABEL=my-app
APP_ENV_LOGGER_DGRAM_LEVELS=error,warn,info
```

## Storage Variables (MinIO/S3)

> [!NOTE]
> These are application-level conventions, not variables read by IGNIS. `BunS3Helper` and the StaticAsset component receive their configuration programmatically.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_MINIO_HOST` | Yes* | _(unset)_ | MinIO/S3 endpoint |
| `APP_ENV_MINIO_API_PORT` | No | `9000` | MinIO API port |
| `APP_ENV_MINIO_ACCESS_KEY` | Yes* | _(unset)_ | Access key |
| `APP_ENV_MINIO_SECRET_KEY` | Yes* | _(unset)_ | Secret key |
| `APP_ENV_MINIO_USE_SSL` | No | `false` | Enable SSL |

\*Required by application convention when wiring MinIO-backed storage.

### Example

```bash
# Local MinIO
APP_ENV_MINIO_HOST=localhost
APP_ENV_MINIO_API_PORT=9000
APP_ENV_MINIO_ACCESS_KEY=minioadmin
APP_ENV_MINIO_SECRET_KEY=minioadmin
APP_ENV_MINIO_USE_SSL=false
```

## Mail Variables

> [!NOTE]
> These are application-level conventions, not variables read by IGNIS. The Mail component transporter receives its SMTP/OAuth2 configuration programmatically.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_MAIL_HOST` | Yes* | _(unset)_ | SMTP host (e.g. `smtp.gmail.com`) |
| `APP_ENV_MAIL_PORT` | No | _(unset)_ | SMTP port (e.g. `465`) |
| `APP_ENV_MAIL_SECURE` | No | _(unset)_ | Use TLS |
| `APP_ENV_MAIL_USER` | Yes* | _(unset)_ | SMTP username or email |
| `APP_ENV_MAIL_CLIENT_ID` | Yes* | _(unset)_ | OAuth2 client ID |
| `APP_ENV_MAIL_CLIENT_SECRET` | Yes* | _(unset)_ | OAuth2 client secret |
| `APP_ENV_MAIL_REFRESH_TOKEN` | Yes* | _(unset)_ | OAuth2 refresh token |

\*Required by application convention when wiring the Mail component with OAuth2.

### Example (Gmail with OAuth2)

```bash
APP_ENV_MAIL_HOST=smtp.gmail.com
APP_ENV_MAIL_PORT=465
APP_ENV_MAIL_SECURE=true
APP_ENV_MAIL_USER=your-email@gmail.com
APP_ENV_MAIL_CLIENT_ID=your-oauth2-client-id
APP_ENV_MAIL_CLIENT_SECRET=your-oauth2-client-secret
APP_ENV_MAIL_REFRESH_TOKEN=your-oauth2-refresh-token
```

## DataSource Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `APP_ENV_AUTO_PROVISION_COLLECTION` | No | `false` | Creates missing search collections on first use |

`APP_ENV_AUTO_PROVISION_COLLECTION` is parsed with [`Parser.toBoolean`](/references/utilities/parse). A non-boolean value stops boot. Passing `autoProvision` to the search datasource constructor overrides it.

## Debug Variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DEBUG` | No | _(unset)_ | Enables `debug` log lines (namespace or truthy value) |
| `NODE_ENV` | No | `development` (fallback) | Deployment environment name |
| `ALLOW_EMPTY_ENV_VALUE` | No | _(unset, allows empty)_ | Set a false word to reject empty `APP_ENV_*` values |
| `RUN_MODE` | No | _(unset)_ | Printed in startup banner only |

- **`DEBUG`:** Accepts namespace patterns shared with other libraries (such as `app:*`). Only a blank value or a false word (`false`, `0`, `no`, `off`, `n`, `disabled`) keeps `debug` lines off. Debug logging also requires `NODE_ENV` to be unset, in the recognized set, or listed in `APP_ENV_EXTRA_LOG_ENVS`. The first evaluation is cached for the process; later env changes have no effect unless `LoggerFactory.use({ level })` overrides it.
- **`NODE_ENV`:** Recognized names (`COMMON_ENVS`), development names (`DEVELOPMENT_ENVS`), and `Environment.current` vs `Environment.ambient` are documented in the [Environment helper](/extensions/helpers/env/).
- **Fail-closed security behavior.** Error sanitization (`AppErrorMiddleware`) and request body logging (`RequestSpyMiddleware`) read `Environment.ambient` and fail closed: unset, unrecognized, and non-development names stay sanitized.
- **`ALLOW_EMPTY_ENV_VALUE`:** Parsed with [`Parser.toBoolean`](/references/utilities/parse). A non-boolean value stops boot. See [Validation](#validation).
- **`RUN_MODE`:** Read it in your own code if you want to distinguish a migration run from a server run.

### Example

```bash
# Development (`dev` behaves the same as `development`)
NODE_ENV=dev
DEBUG=true

# Production
NODE_ENV=production
```

## Secrets & Vault

IGNIS can load `APP_ENV_*` variables from a vault (HashiCorp Vault, an encrypted `.env.vault`, or plain `process.env`) and hydrate them at boot.

- **Hydration is transparent.** Code reading `AppEnvs.get` or `process.env` works unchanged.
- **Timing.** Hydration runs after `preConfigure()` and before `registerDataSources()`, so hydrated values such as `APP_ENV_POSTGRES_PASSWORD` are ready before datasources configure.
- **Precedence.** Hydrated keys overwrite existing `process.env` entries and merge into `AppEnvs`.

> [!NOTE]
> Failure policy: if the provider fails, or if a hydrate entry declaring explicit `keys` or a non-empty `prefix` resolves to an empty bundle, development environments (`local`, `debug`, `development`, `dev`, `sit`) log a warning and continue (falling back to `system-envs` on provider failure). Every other environment stops boot.

See the [Secrets helper](/extensions/helpers/secrets/) for provider APIs, the [Secrets & Vault guide](/guides/core-concepts/secrets-vault) for setup (`registerSecrets()` examples), and the [Secrets & Vault reference](/references/base/secrets) for boot hydration and lease rotation.

## Environment-Specific Files

Create environment-specific `.env` files:

```text
project/
├── .env                 # Default (development)
├── .env.local           # Local overrides (gitignored)
├── .env.production      # Production values
├── .env.test            # Test environment
└── .env.example         # Template for team (committed)
```

### Loading Priority

1. `.env.local` (highest priority, gitignored)
2. `.env.{NODE_ENV}` (for example `.env.production`)
3. `.env` (default)

## Custom Environment Prefix

Customize the prefix from `APP_ENV` via `APPLICATION_ENV_PREFIX`. It is read once when `@venizia/ignis-helpers` loads, so set it in the shell before any framework import:

```bash
APPLICATION_ENV_PREFIX=MY_APP
MY_APP_POSTGRES_HOST=localhost
```

## Validation

Empty values are **allowed by default**. At startup, `validateEnvs` reads `ALLOW_EMPTY_ENV_VALUE` from `process.env`. When it is unset, blank, or a true word, the check is skipped and the startup log prints `Empty values: ALLOWED (default)`.

### Turn the check on

```bash
ALLOW_EMPTY_ENV_VALUE=false
```

`ALLOW_EMPTY_ENV_VALUE` is parsed with [`Parser.toBoolean`](/references/utilities/parse):

- False words (`false`, `0`, `no`, `off`, `n`, `disabled`) enable the check.
- True words (`true`, `1`, `yes`, `on`, `y`, `enabled`), blank, or unset keep empty values allowed.
- Any other value throws and stops boot.

With the check on, IGNIS iterates every prefixed key stored in `AppEnvs` and throws on the first empty value (`''` or `undefined`). Whitespace-only values are not treated as empty by `Value.isEmpty`. Absent variables are never rejected here; component-level checks validate required values such as `jwtSecret`.

> [!WARNING]
> Setting `ALLOW_EMPTY_ENV_VALUE=true` keeps the default permissive behavior. To reject empty values, set `false` or another false word.

`APPLICATION_ENV_PREFIX` and `ALLOW_EMPTY_ENV_VALUE` carry no `APP_ENV` prefix, so they are read straight from `process.env` and never appear in `AppEnvs` or `EnvironmentKeys`.

## Security Best Practices

1. **Never commit `.env` files.** Add them to `.gitignore`.
2. **Use strong secrets.** Generate keys with `openssl rand -base64 48`.
3. **Rotate secrets regularly.** Prioritize `APP_ENV_JWT_SECRET` and database passwords.
4. **Use separate values per environment.** Do not reuse development secrets in production.
5. **Use a secret manager in production.** Prefer HashiCorp Vault or an encrypted vault backend.

## Complete .env.example

```bash
# IGNIS ENVIRONMENT VARIABLES
# Copy this file to .env and fill in values

# APPLICATION
APP_ENV_APPLICATION_NAME=my-app
APP_ENV_APPLICATION_TIMEZONE=UTC

# SERVER
APP_ENV_SERVER_HOST=0.0.0.0
APP_ENV_SERVER_PORT=3000
APP_ENV_SERVER_BASE_PATH=/api

# DATABASE
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=
APP_ENV_POSTGRES_DATABASE=

# AUTHENTICATION (convention for auth component)
APP_ENV_APPLICATION_SECRET=
APP_ENV_JWT_SECRET=
APP_ENV_JWT_EXPIRES_IN=86400

# LOGGING
APP_ENV_LOGGER_FOLDER_PATH=./logs

# STORAGE (optional convention: MinIO/S3)
# APP_ENV_MINIO_HOST=localhost
# APP_ENV_MINIO_API_PORT=9000
# APP_ENV_MINIO_ACCESS_KEY=
# APP_ENV_MINIO_SECRET_KEY=
# APP_ENV_MINIO_USE_SSL=false

# MAIL (optional convention)
# APP_ENV_MAIL_HOST=smtp.gmail.com
# APP_ENV_MAIL_PORT=465
# APP_ENV_MAIL_USER=
# APP_ENV_MAIL_CLIENT_ID=
# APP_ENV_MAIL_CLIENT_SECRET=
# APP_ENV_MAIL_REFRESH_TOKEN=
```

## See also

- [Configuration Reference](./): `EnvironmentKeys` constants and overview
- [Environment Helper](/extensions/helpers/env/): `AppEnvs` and `Environment` API reference
- [Secrets Helper](/extensions/helpers/secrets/): `ISecretHelper` and provider APIs
- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault): setup walkthrough for vault-backed secrets
- [Secrets & Vault Reference](/references/base/secrets): boot hydration and lease rotation API
- [DataSources Guide](/guides/core-concepts/persistent/datasources): wiring `APP_ENV_POSTGRES_*` into a DataSource
- [Logger Reference](/extensions/helpers/logger/reference): `APP_ENV_LOGGER_*` behavior, transports, and redaction
