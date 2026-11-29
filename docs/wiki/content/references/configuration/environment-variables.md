# Environment Variables Reference

Complete reference of all environment variables used by the IGNIS framework, grouped by category with defaults and required/optional status.

**Files:**

- [`packages/core-server/src/common/environments.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/common/environments.ts) - `EnvironmentKeys`
- [`packages/helpers/src/modules/env/app-env.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/env/app-env.ts) - `AppEnvs`, `Environment`
- [`packages/core-server/src/base/applications/base.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/base/applications/base.ts) - `validateEnvs()`, `registerSecrets()`, `hydrateSecrets()`
- [`packages/core-server/src/base/applications/server.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/base/applications/server.ts) - host/port resolution priority
- [`packages/helpers/src/modules/secrets/common/constants.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/secrets/common/constants.ts) - `SecretProviders`, `VaultAuthMethods`
- [`packages/helpers/src/modules/secrets/hashicorp/hashicorp.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/helpers/src/modules/secrets/hashicorp/hashicorp.helper.ts) - HashiCorp Vault helper

## Overview

IGNIS uses the `APP_ENV_` prefix for all framework-specific environment variables. This prevents conflicts with system variables like `PATH`, `HOME`, etc.

```bash
# ✅ IGNIS variables
APP_ENV_POSTGRES_HOST=localhost

# ❌ Might conflict with system
POSTGRES_HOST=localhost
```

### Accessing Environment Variables

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

// 1. By name
const host = AppEnvs.get('APP_ENV_POSTGRES_HOST');

// 2. By a key constant (recommended)
const sameHost = AppEnvs.get(EnvironmentKeys.APP_ENV_POSTGRES_HOST);
```


## Quick Start Template

Create a `.env` file in your project root:

```bash
# .env

# ----------------------
# APPLICATION
# ----------------------
APP_ENV_APPLICATION_NAME=my-app
APP_ENV_APPLICATION_TIMEZONE=UTC

# ----------------------
# SERVER
# ----------------------
APP_ENV_SERVER_HOST=0.0.0.0
APP_ENV_SERVER_PORT=3000
APP_ENV_SERVER_BASE_PATH=/api

# ----------------------
# DATABASE (PostgreSQL)
# ----------------------
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=your_password_here
APP_ENV_POSTGRES_DATABASE=my_database

# ----------------------
# AUTHENTICATION
# ----------------------
APP_ENV_APPLICATION_SECRET=generate-a-strong-random-secret
APP_ENV_JWT_SECRET=generate-another-strong-random-secret
APP_ENV_JWT_EXPIRES_IN=86400

# ----------------------
# LOGGING
# ----------------------
APP_ENV_LOGGER_FOLDER_PATH=./logs
```

> **Important:** Add `.env` to your `.gitignore` to prevent committing secrets.


## Application Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_APPLICATION_NAME` | No | `APP` | Application name, used in logs and identification |
| `APP_ENV_APPLICATION_TIMEZONE` | No | `UTC` | The zone the startup banner prints; no date operation reads it (see below) |
| `APP_ENV_APPLICATION_ROLES` | No | - | Comma-separated list of application roles |

To set the zone of a date operation, pass `tz` to [`TemporalHelper`](/extensions/helpers/temporal/).

### Example

```bash
APP_ENV_APPLICATION_NAME=ignis-backend
APP_ENV_APPLICATION_TIMEZONE=UTC
APP_ENV_APPLICATION_ROLES=api,worker
```


## Server Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_SERVER_HOST` | No | `localhost` | Server bind address |
| `APP_ENV_SERVER_PORT` | No | `3000` | Server port |
| `APP_ENV_SERVER_BASE_PATH` | No | - | Base path convention (`EnvironmentKeys` constant; not read by the framework itself) |
| `HOST` | No | - | Alternative to `APP_ENV_SERVER_HOST` (takes precedence) |
| `PORT` | No | - | Alternative to `APP_ENV_SERVER_PORT` (takes precedence) |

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

The server host/port resolution uses this priority (`packages/core-server/src/base/applications/server.ts`):
1. Explicit config passed to the application constructor
2. `HOST`/`PORT` variables (for cloud platforms)
3. `APP_ENV_SERVER_HOST`/`APP_ENV_SERVER_PORT` variables
4. Default values (`localhost`/`3000`)


## Database Variables (PostgreSQL)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_POSTGRES_HOST` | Yes* | `localhost` | Database host |
| `APP_ENV_POSTGRES_PORT` | No | `5432` | Database port |
| `APP_ENV_POSTGRES_USERNAME` | Yes* | `postgres` | Database username |
| `APP_ENV_POSTGRES_PASSWORD` | Yes* | - | Database password |
| `APP_ENV_POSTGRES_DATABASE` | Yes* | - | Database name |

*Required when using PostgreSQL DataSource.

### Example

```bash
# Local development
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=password
APP_ENV_POSTGRES_DATABASE=my_app_dev

# Production
APP_ENV_POSTGRES_HOST=db.example.com
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=app_user
APP_ENV_POSTGRES_PASSWORD=strong_password_here
APP_ENV_POSTGRES_DATABASE=my_app_prod
```

### DataSource Configuration

```typescript
import { datasource, TValueOrPromise } from '@venizia/ignis';
import { BaseDataSource } from '@venizia/ignis-connectors/postgres';
import { NodePostgresDriver } from '@venizia/ignis-connectors/postgres/node-postgres';
import { Pool } from 'pg';
import { AppEnvs, ParseUtility } from '@venizia/ignis-helpers';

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
        host: AppEnvs.get('APP_ENV_POSTGRES_HOST') ?? 'localhost',
        port: AppEnvs.get('APP_ENV_POSTGRES_PORT', {
          transform: raw => ParseUtility.toNumber({ input: raw }),
          defaultValue: 5432,
        }),
        database: AppEnvs.get('APP_ENV_POSTGRES_DATABASE') ?? 'mydb',
        user: AppEnvs.get('APP_ENV_POSTGRES_USERNAME') ?? 'postgres',
        password: AppEnvs.get('APP_ENV_POSTGRES_PASSWORD', { defaultValue: '' }),
      },
    });
  }

  // Both members are abstract on the base. `configure()` only has to build `this.client`;
  // naming the driver in `@datasource` is what wires the connector.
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
> `BaseDataSource` from `@venizia/ignis-connectors/postgres` is the alias for `BasePostgresDataSource`. Both
> names resolve to the same class on that subpath.


## Authentication Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_APPLICATION_SECRET` | Yes* | - | Secret for encrypting JWT payload |
| `APP_ENV_JWT_SECRET` | Yes* | - | Secret for signing JWT tokens |
| `APP_ENV_JWT_EXPIRES_IN` | No | - | Token expiration in seconds (e.g., `86400` = 24h) |

*Required by convention when using the authentication component - see below.

### Security Requirements

- **Not read directly.** The `AuthenticateComponent` receives its secrets programmatically via the `jwtOptions` binding (`jwtSecret`, `getTokenExpiresFn`) - it never reads these environment variables itself.
- **`EnvironmentKeys` is the convention, not a requirement.** These constants are the conventional way for your application to supply those values into the binding.
- **A missing, placeholder or short secret fails the boot.** The component throws at startup if `jwtSecret` is missing, left at the placeholder value, or shorter than 32 bytes. Wiring it from an unset environment variable fails the same way. The 32 bytes count the UTF-8 bytes of the text, so `openssl rand -base64 32` (44 characters) is enough. `APP_ENV_APPLICATION_SECRET` is an AES passphrase, not an HMAC key, and has no minimum.

### Generate Strong Secrets

```bash
# Generate random secrets
openssl rand -base64 32  # For APP_ENV_APPLICATION_SECRET
openssl rand -base64 32  # For APP_ENV_JWT_SECRET
```

### Example

```bash
APP_ENV_APPLICATION_SECRET=K8sX2mP9qR4tV7wZ1aD3fG6hJ9kL2nO5
APP_ENV_JWT_SECRET=M3nB6vC9xZ2aS5dF8gH1jK4lP7oI0uYq
APP_ENV_JWT_EXPIRES_IN=86400
```

### Common Expiration Values

| Value | Duration |
|-------|----------|
| `3600` | 1 hour |
| `86400` | 24 hours (1 day) |
| `604800` | 7 days |
| `2592000` | 30 days |


## Logging Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_LOGGER_FOLDER_PATH` | No | _(unset)_ | Directory for log files; file logging is OFF when unset |
| `APP_ENV_LOGGER_FORMAT` | No | `text` | Log output format |
| `APP_ENV_LOGGER_LEVEL` | No | `debug` | Logger-level floor; transports without their own level inherit it |
| `APP_ENV_LOGGER_INSPECT_DEPTH` | No | `5` | How deep a `%s` argument is inspected; a non-negative integer, else `5` |
| `APP_ENV_LOGGER_DO_REDACT` | No | `true` | Secret redaction in logged values. ONLY the literal `false` disables it: on purpose it reads no other false word |
| `APP_ENV_LOGGER_COLOR` | No | _(unset)_ | ANSI color on console log lines, a boolean word; unset, or any other value, means auto (see below) |
| `APP_ENV_LOGGER_FILE_FREQUENCY` | No | `1h` | Log file rotation frequency |
| `APP_ENV_LOGGER_FILE_MAX_SIZE` | No | `100m` | Max size per log file |
| `APP_ENV_LOGGER_FILE_MAX_FILES` | No | `5d` | Log file retention |
| `APP_ENV_LOGGER_FILE_DATE_PATTERN` | No | `YYYYMMDD_HH` | Rotated file date pattern |
| `APP_ENV_LOGGER_DGRAM_HOST` | No | - | UDP log transport host |
| `APP_ENV_LOGGER_DGRAM_PORT` | No | - | UDP log transport port |
| `APP_ENV_LOGGER_DGRAM_LABEL` | No | - | Label for UDP logs |
| `APP_ENV_LOGGER_DGRAM_LEVELS` | No | - | Comma-separated log levels for UDP |
| `APP_ENV_EXTRA_LOG_ENVS` | No | - | Extra env vars to include in logs |

- `APP_ENV_LOGGER_INSPECT_DEPTH`: Node hard-codes depth `0` for `%s`, which prints `[Object]` one level in; IGNIS widens it. An absent, invalid or negative value falls back to `5`.
- `APP_ENV_LOGGER_DO_REDACT`: disabling it reveals raw credentials in log lines. Anything other than the literal `false` keeps redaction ON. Never disable it in production.
- `APP_ENV_LOGGER_COLOR`: unset means ON in a development `NODE_ENV`, OFF in `production`, `staging`, `uat` and any unrecognized name. `NO_COLOR` also turns it off.

### Example

```bash
# File logging
APP_ENV_LOGGER_FOLDER_PATH=./app_data/logs

# UDP logging (for log aggregators)
APP_ENV_LOGGER_DGRAM_HOST=127.0.0.1
APP_ENV_LOGGER_DGRAM_PORT=5000
APP_ENV_LOGGER_DGRAM_LABEL=my-app
APP_ENV_LOGGER_DGRAM_LEVELS=error,warn,info
```


## Storage Variables (MinIO/S3)

> [!NOTE]
> These are application-level conventions (used by the `vert` reference application), not variables read by the framework. `BunS3Helper` and the StaticAsset component receive their configuration programmatically - your application wires these values in.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_MINIO_HOST` | Yes* | - | MinIO/S3 endpoint |
| `APP_ENV_MINIO_API_PORT` | No | `9000` | MinIO API port |
| `APP_ENV_MINIO_ACCESS_KEY` | Yes* | - | Access key |
| `APP_ENV_MINIO_SECRET_KEY` | Yes* | - | Secret key |
| `APP_ENV_MINIO_USE_SSL` | No | `false` | Enable SSL |

*Required (by application convention) when wiring MinIO-backed storage.

### Example

```bash
# Local MinIO
APP_ENV_MINIO_HOST=localhost
APP_ENV_MINIO_API_PORT=9000
APP_ENV_MINIO_ACCESS_KEY=minioadmin
APP_ENV_MINIO_SECRET_KEY=minioadmin
APP_ENV_MINIO_USE_SSL=false

# AWS S3
APP_ENV_MINIO_HOST=s3.amazonaws.com
APP_ENV_MINIO_API_PORT=443
APP_ENV_MINIO_ACCESS_KEY=AKIAIOSFODNN7EXAMPLE
APP_ENV_MINIO_SECRET_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY
APP_ENV_MINIO_USE_SSL=true
```


## Mail Variables

> [!NOTE]
> These are application-level conventions, not variables read by the framework. The Mail component's transporter receives its SMTP/OAuth2 configuration programmatically - your application wires these values in.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `APP_ENV_MAIL_HOST` | Yes* | - | SMTP host (e.g., `smtp.gmail.com`) |
| `APP_ENV_MAIL_PORT` | No | - | SMTP port (e.g., `465`) |
| `APP_ENV_MAIL_SECURE` | No | - | Use TLS |
| `APP_ENV_MAIL_USER` | Yes* | - | SMTP username/email |
| `APP_ENV_MAIL_CLIENT_ID` | Yes* | - | OAuth2 client ID |
| `APP_ENV_MAIL_CLIENT_SECRET` | Yes* | - | OAuth2 client secret |
| `APP_ENV_MAIL_REFRESH_TOKEN` | Yes* | - | OAuth2 refresh token |

*Required (by application convention) when wiring the Mail component with OAuth2.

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
|----------|----------|---------|-------------|
| `APP_ENV_AUTO_PROVISION_COLLECTION` | No | `false` | Lets a search datasource create a missing collection on first use |

`APP_ENV_AUTO_PROVISION_COLLECTION` is read with [`ParseUtility.toBoolean`](/references/utilities/parse): a value that is no boolean word stops the boot. The `autoProvision` constructor option overrides it.

> [!CAUTION] Removed on 2026-09-11: the DS name variables
> `APP_ENV_APPLICATION_DS_MIGRATION`, `APP_ENV_APPLICATION_DS_AUTHORIZE` and
> `APP_ENV_APPLICATION_DS_OAUTH2` are gone, together with the `APP_ENV_DS_*` spelling the banner
> read until then. None of them ever selected a datasource - the pair reached one startup log line
> and nowhere else, and the third had no reader at all. Delete them from your `.env` files and
> your manifests. A datasource is chosen by registering it and resolving its binding key, never by
> an environment variable.


## Debug Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DEBUG` | No | - | Turns `debug` log lines on. Not a boolean: it is a namespace pattern other libraries share (`app:*`), so only a blank value or `false`, `0`, `no`, `off`, `n`, `disabled` leaves them off |
| `NODE_ENV` | No | `development` | Environment mode. One of `local`, `debug`, `development`, `dev`, `sit`, `uat`, `alpha`, `beta`, `staging`, `production` |
| `ALLOW_EMPTY_ENV_VALUE` | No | _(unset, which allows empty values)_ | Whether an empty `APP_ENV_*` value is accepted. Unset means allowed. Set it to `false` (or another false word) to turn the rejection ON; a value that is no boolean word stops the boot |
| `RUN_MODE` | No | - | Printed in the startup banner; the framework never branches on it |

Read `RUN_MODE` yourself to split a migrate run from a serve run.

- **Fail-closed by default.** An environment IGNIS does not recognize is treated as production, so error responses are sanitized.
- **Development environments expose error detail.** `local`, `debug`, `development`, `dev`, and `sit` are the development set - only these show internal error detail.
- **Everything else stays sanitized.** `alpha`, `beta`, `staging`, and `production` never expose internal detail, matching production behavior.

### Example

```bash
# Development - `dev` is an alias of `development`, and gets the same error detail
NODE_ENV=dev
DEBUG=true

# Production
NODE_ENV=production
```


## Secrets & Vault

- **A `.env` file is one option, not a requirement.** IGNIS can load these variables from a vault (HashiCorp Vault, an encrypted `.env.vault`, or plain `process.env`). It **hydrates** them into the same `APP_ENV_*` keys at boot.
- **Hydration is transparent to your code.** Code that reads `AppEnvs.get` or `process.env` is unchanged - the values arrive from the vault instead of a file.
- **Hydration runs before datasources are configured** (after `preConfigure()`, before `registerDataSources()`), so a hydrated `APP_ENV_DB_PASSWORD` is available exactly where a file-based one would be.
- **Vault values take precedence over `process.env`** when the provider is live - a hydrated key overwrites whatever was already in `process.env`.

```typescript
// Store the key in the vault already named APP_ENV_... and it merges as-is.
override registerSecrets() {
  return {
    provider: SecretProviders.HASHICORP_VAULT,
    config: { endpoint, auth: { method: VaultAuthMethods.APP_ROLE, roleId, secretId } },
    hydrate: [{ path: 'secret/data/myapp/config' }],
  };
}
```

> [!NOTE] Failure policy
> If the vault is unreachable, development environments (`local`, `debug`, `development`, `dev`, `sit`) fall back to `process.env`. Every other environment fails the boot rather than starting with missing secrets.

See the [Secrets & Vault guide](/guides/core-concepts/secrets-vault) for setup and the [Secrets & Vault reference](/references/base/secrets) for the full API.

## Environment-Specific Files

Create environment-specific `.env` files:

```
project/
├── .env                 # Default (development)
├── .env.local           # Local overrides (gitignored)
├── .env.production      # Production values
├── .env.test            # Test environment
└── .env.example         # Template for team (committed)
```

### Loading Priority

1. `.env.local` (highest priority, gitignored)
2. `.env.{NODE_ENV}` (e.g., `.env.production`)
3. `.env` (default)


## Custom Environment Prefix

You can customize the prefix from `APP_ENV` to something else via the `APPLICATION_ENV_PREFIX` variable. It is read once when `@venizia/ignis-helpers` loads, so set it in the shell (or before any framework import):

```bash
# Set custom prefix
APPLICATION_ENV_PREFIX=MY_APP

# Now use MY_APP_ prefix
MY_APP_POSTGRES_HOST=localhost
```


## Validation

Empty values are **permitted by default**. On startup `validateEnvs`
(`packages/core-server/src/base/applications/base.ts`) reads `ALLOW_EMPTY_ENV_VALUE` once. Unless
you set it to `false` or `0`, the whole check is skipped and the startup banner prints
`Empty values: ALLOWED (default)`.

The default is permissive on purpose. A name a host leaves empty is the host's business, and an
empty value already falls back to its `defaultValue` at read time.

### Turn the check on

```bash
# Reject any APP_ENV_* variable that is set to an empty value
ALLOW_EMPTY_ENV_VALUE=false
```

With the check on, IGNIS iterates every `APP_ENV_*` (prefixed) variable that is set and throws on
the first empty value. It never checks for a variable that is absent entirely - component-level
validation covers required values, for example the authentication component's `jwtSecret` check.

> [!WARNING]
> Setting `ALLOW_EMPTY_ENV_VALUE=true` does nothing beyond restating the default. If you wanted
> emptiness rejected, the value you need is `false` or `0`.

`ALLOW_EMPTY_ENV_VALUE` carries no `APP_ENV` prefix, so it is read straight off `process.env` and
never appears on `AppEnvs`. It is not a member of `EnvironmentKeys`.


## Security Best Practices

1. **Never commit `.env` files** - Add to `.gitignore`
2. **Use strong secrets** - Generate with `openssl rand -base64 32`
3. **Rotate secrets regularly** - Especially `JWT_SECRET`
4. **Use different values per environment** - Don't reuse dev secrets in production
5. **Use secret managers in production** - AWS Secrets Manager, HashiCorp Vault, etc.


## Complete .env.example

```bash
# ----------------------
# IGNIS ENVIRONMENT VARIABLES
# ----------------------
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

# AUTHENTICATION (Required for auth component)
APP_ENV_APPLICATION_SECRET=
APP_ENV_JWT_SECRET=
APP_ENV_JWT_EXPIRES_IN=86400

# LOGGING
APP_ENV_LOGGER_FOLDER_PATH=./logs

# STORAGE (Optional - MinIO/S3)
# APP_ENV_MINIO_HOST=localhost
# APP_ENV_MINIO_API_PORT=9000
# APP_ENV_MINIO_ACCESS_KEY=
# APP_ENV_MINIO_SECRET_KEY=
# APP_ENV_MINIO_USE_SSL=false

# MAIL (Optional)
# APP_ENV_MAIL_HOST=smtp.gmail.com
# APP_ENV_MAIL_PORT=465
# APP_ENV_MAIL_USER=
# APP_ENV_MAIL_CLIENT_ID=
# APP_ENV_MAIL_CLIENT_SECRET=
# APP_ENV_MAIL_REFRESH_TOKEN=
```

## See also

- [Configuration Reference](./index.md) - `EnvironmentKeys` constants and the `AppEnvs` helper
- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault) - setup walkthrough for vault-backed secrets
- [Secrets & Vault Reference](/references/base/secrets) - full provider API (`registerSecrets`, `SecretProviders`, `VaultAuthMethods`)
- [DataSources Guide](/guides/core-concepts/persistent/datasources) - wiring `APP_ENV_POSTGRES_*` into a DataSource
- [Logger Helper](/extensions/helpers/logger/) - `APP_ENV_LOGGER_*` variables in depth
