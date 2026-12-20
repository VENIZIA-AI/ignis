---
title: Configuration Reference
description: "How IGNIS reads configuration, the APP_ENV_ convention, and the EnvironmentKeys constants."
difficulty: beginner
---

# Configuration Reference

How IGNIS applications read configuration: the `APP_ENV_` prefix convention, the `EnvironmentKeys` constants, and where to look up every variable.

## Quick Reference

| Category | Purpose | Key Variables |
| --- | --- | --- |
| Application | App identity and timezone | `APP_ENV_APPLICATION_NAME`, `APP_ENV_APPLICATION_TIMEZONE` |
| Server | HTTP server host and port | `APP_ENV_SERVER_HOST`, `APP_ENV_SERVER_PORT` |
| Database | PostgreSQL connection | `APP_ENV_POSTGRES_HOST`, `APP_ENV_POSTGRES_DATABASE` |
| Authentication | JWT tokens and secrets | `APP_ENV_JWT_SECRET`, `APP_ENV_APPLICATION_SECRET` |
| Logging | Log file path and transports | `APP_ENV_LOGGER_FOLDER_PATH` |
| Storage | MinIO/S3 convention | `APP_ENV_MINIO_HOST`, `APP_ENV_MINIO_ACCESS_KEY` |
| Mail | SMTP email convention | `APP_ENV_MAIL_HOST`, `APP_ENV_MAIL_USER` |

See the [Environment Variables Reference](./environment-variables) for every variable, its default, and whether it is required.

## In one example

IGNIS uses the `APP_ENV_` prefix to avoid conflicts with system variables. Create a `.env` file in your project root:

```bash
# .env
APP_ENV_APPLICATION_NAME=my-app
APP_ENV_SERVER_HOST=0.0.0.0
APP_ENV_SERVER_PORT=3000
APP_ENV_POSTGRES_HOST=localhost
APP_ENV_POSTGRES_DATABASE=my_database
```

Read values through the `AppEnvs` helper (see the [Environment helper](/extensions/helpers/env/) for full API details):

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

const host = AppEnvs.get('APP_ENV_POSTGRES_HOST');
const sameHost = AppEnvs.get(EnvironmentKeys.APP_ENV_POSTGRES_HOST);
```

## How it works

- **One prefix, layered files.** Framework variables use `APP_ENV_` by default. Customize it with `APPLICATION_ENV_PREFIX` before any framework import (see [Custom Environment Prefix](./environment-variables#custom-environment-prefix)).
- **`AppEnvs` snapshots `process.env` once at import.** Values added programmatically after `@venizia/ignis-helpers` loads do not appear in `AppEnvs` unless merged in.
- **Empty values are allowed by default.** Set `ALLOW_EMPTY_ENV_VALUE` to a false word to reject empty `APP_ENV_*` values at boot (see [Validation](./environment-variables#validation)).
- **Vault hydration merges into `AppEnvs`.** Secrets loaded from a vault at boot overwrite `process.env` and merge into `AppEnvs` before datasources configure (see [Secrets & Vault](./environment-variables#secrets-vault)).
- **Component checks are separate.** Required runtime values (such as `jwtSecret` in `AuthenticateComponent`) are validated by each component.

## Common tasks

### Access a variable in code

Use `AppEnvs.get()` instead of reading `process.env` directly so values stay in sync after vault hydration. For `get`, `getRequired`, `merge`, and `Environment`, see the [Environment helper](/extensions/helpers/env/).

### Add a per-environment file

```text
project/
├── .env                 # Base defaults
├── .env.local           # Local overrides (gitignored; ignored when NODE_ENV=test)
├── .env.development     # Loaded when NODE_ENV is unset, dev, development, or staging
├── .env.production      # Loaded when NODE_ENV=production
├── .env.test            # Loaded when NODE_ENV=test
└── .env.example         # Template (committed)
```

Bun never reads `.env.dev` or `.env.staging` automatically; a staging server with no `.env.local` loads `.env.development`. See [Environment-Specific Files](./environment-variables#environment-specific-files) for the full loading rule and `bun --env-file=<file>`.

### Reject empty values at startup

```bash
ALLOW_EMPTY_ENV_VALUE=false
```

Any false word enables rejection, and any non-boolean word stops boot. See [Validation](./environment-variables#validation).

### Look up every variable's default and requirement

See the [Environment Variables Reference](./environment-variables) for the full variable inventory grouped by category.

## Reference

### EnvironmentKeys class

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
```

A constant marked **no** in the last column is a naming convention for your own code. Setting it changes nothing in IGNIS itself.

| Constant | Description | Read by IGNIS |
| --- | --- | --- |
| `APP_ENV_APPLICATION_NAME` | Application display name | yes (`Defaults.APPLICATION_NAME`, banner) |
| `APP_ENV_APPLICATION_TIMEZONE` | Application timezone (e.g. `'Asia/Ho_Chi_Minh'`) | yes (banner only; dates use `TemporalHelper`) |
| `APP_ENV_LOGGER_FOLDER_PATH` | Log file output directory | yes (enables rotating file logs) |
| `APP_ENV_SERVER_HOST` | HTTP server host (e.g. `'0.0.0.0'`) | yes (fallback when `configs.host` is absent) |
| `APP_ENV_SERVER_PORT` | HTTP server port (e.g. `3000`) | yes (fallback when `configs.port` is absent) |
| `APP_ENV_APPLICATION_SECRET` | Application-wide secret key | no |
| `APP_ENV_APPLICATION_ROLES` | Application role definitions | no |
| `APP_ENV_JWT_SECRET` | JWT signing secret | no |
| `APP_ENV_JWT_EXPIRES_IN` | JWT token expiration | no |
| `APP_ENV_SERVER_BASE_PATH` | Base URL path prefix | no (`configs.path.base` is the setting) |
| `APP_ENV_POSTGRES_HOST` | PostgreSQL host | no |
| `APP_ENV_POSTGRES_PORT` | PostgreSQL port | no |
| `APP_ENV_POSTGRES_USERNAME` | PostgreSQL username | no |
| `APP_ENV_POSTGRES_PASSWORD` | PostgreSQL password | no |
| `APP_ENV_POSTGRES_DATABASE` | PostgreSQL database name | no |

The logger reads additional `APP_ENV_LOGGER_*` variables that `EnvironmentKeys` does not declare. See [Logging Variables](./environment-variables#logging-variables).

`APPLICATION_ENV_PREFIX` and `ALLOW_EMPTY_ENV_VALUE` are intentionally absent from `EnvironmentKeys`. Neither carries the `APP_ENV` prefix, so `AppEnvs` never holds them. Both are read directly from `process.env`.

## See also

- [Environment Variables Reference](./environment-variables): complete variable list, defaults, validation, and Secrets & Vault
- [Environment Helper](/extensions/helpers/env/): `AppEnvs` and `Environment` API reference
- [Secrets Helper](/extensions/helpers/secrets/): `ISecretHelper` and provider APIs
- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault): setup walkthrough
- [Secrets & Vault Reference](/references/base/secrets): boot hydration and lease rotation reference
- [DataSources Guide](/guides/core-concepts/persistent/datasources): wiring `APP_ENV_POSTGRES_*` into a DataSource
