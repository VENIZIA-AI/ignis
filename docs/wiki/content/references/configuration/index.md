---
title: Configuration Reference
description: "How IGNIS reads configuration, the APP_ENV_ convention, and which EnvironmentKeys constants IGNIS actually reads."
difficulty: beginner
---

# Configuration Reference

IGNIS prefixes framework environment variables with `APP_ENV_` to avoid conflicts with system variables. Read values through `AppEnvs` from `@venizia/ignis-helpers` so reads stay in sync after vault hydration.

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';

const host = AppEnvs.get('APP_ENV_POSTGRES_HOST');
const sameHost = AppEnvs.get(EnvironmentKeys.APP_ENV_POSTGRES_HOST);
```

## Key behaviors

- **`AppEnvs` snapshots `process.env` once at import.** Values added later do not appear in `AppEnvs` unless merged in.
- **Custom prefix timing.** `APPLICATION_ENV_PREFIX` is read once at module load; a blank value falls back to `'APP_ENV'`.
- **Empty values are allowed by default.** Set `ALLOW_EMPTY_ENV_VALUE=false` to reject empty `APP_ENV_*` values at boot (see [Validation](./environment-variables#validation)).
- **Bun `.env.staging` trap.** Bun never loads `.env.dev` or `.env.staging` automatically; staging loads `.env.development` unless overridden (see [Environment-specific files](./environment-variables#environment-specific-files)).
- **Vault hydration wins.** Secrets hydrated at boot overwrite `process.env` and merge into `AppEnvs` before datasources configure.
- **Component checks are separate.** Components validate their own required values (such as `jwtSecret` in `AuthenticateComponent`).

## `EnvironmentKeys`

```typescript
import { EnvironmentKeys } from '@venizia/ignis';
```

IGNIS itself reads five of these constants: `APP_ENV_APPLICATION_NAME`, `APP_ENV_APPLICATION_TIMEZONE`, `APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_SERVER_HOST`, and `APP_ENV_SERVER_PORT`. The others (`APP_ENV_POSTGRES_*`, `APP_ENV_JWT_*`, `APP_ENV_APPLICATION_SECRET`, `APP_ENV_APPLICATION_ROLES`, `APP_ENV_SERVER_BASE_PATH`) are names only: setting them changes nothing unless your code reads them. See [Environment Variables](./environment-variables#variables-ignis-reads-directly) for defaults.

`APPLICATION_ENV_PREFIX` and `ALLOW_EMPTY_ENV_VALUE` are intentionally absent from `EnvironmentKeys`. Neither carries the `APP_ENV` prefix, so `AppEnvs` never holds them; read them from `process.env` directly.

## See also

- [Environment Variables Reference](./environment-variables) - Surprising defaults, read timing, validation, and `.env` priority
- [Secrets & Vault Guide](/guides/core-concepts/secrets-vault) - Provider setup and helper APIs
- [Secrets & Vault Reference](/references/base/secrets) - Boot hydration and option tables
