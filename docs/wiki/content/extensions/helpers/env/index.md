---
title: Environment
description: Prefix-filtered access to environment variables as strings, plus deployment-stage detection
difficulty: beginner
---

# Environment

`AppEnvs` is a singleton that filters `process.env` down to your app's prefix and reads values as strings. `Environment` reads the current deployment stage from `NODE_ENV`.

For the full list of framework `APP_ENV_*` variables, see [Environment Variables Reference](/references/configuration/environment-variables).

## Quick start

```typescript
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

const jwtSecret = AppEnvs.get('APP_ENV_JWT_SECRET');
const timeout = AppEnvs.get('APP_ENV_TIMEOUT', {
  transform: (raw) => {
    return Parser.toNumber({ input: raw });
  },
  defaultValue: 5000,
});
```

`AppEnvs` is created once at module load and reads only keys starting with `APPLICATION_ENV_PREFIX` (default `'APP_ENV'`). It is stored on `globalThis` so duplicate module copies in one process share the same instance.

## Common tasks

### Read a variable with a default

Pass `defaultValue` inside the options object, not as a second positional argument.

```typescript
const port = AppEnvs.get('APP_ENV_SERVER_PORT', { defaultValue: '3000' });
```

### Read a required variable

Use `getRequired()` for a variable the app cannot run without. It throws an `ApplicationError` naming the key when the value is unset, empty, or whitespace-only.

```typescript
import { AppEnvs, Parser } from '@venizia/ignis-helpers';

const jwtSecret = AppEnvs.getRequired('APP_ENV_JWT_SECRET');
const port = AppEnvs.getRequired('APP_ENV_PORT', {
  transform: (raw) => {
    return Parser.toNumber({ input: raw });
  },
});
const mode = AppEnvs.getRequired('APP_ENV_MODE', {
  transform: (raw) => {
    return raw === 'a' || raw === 'b' ? raw : undefined;
  },
});
```

The blank check runs before `transform`, so `transform` receives a non-blank `string`. Returning `null` or `undefined` from `transform` throws `[getRequired] <key> is not valid`. `getRequired()` accepts no `defaultValue`.

### Convert a value while reading it

Pass `transform` to parse instead of casting. For comma-separated lists, use `Parser.toDelimitedArray`; for numbers, use `Parser.toNumber` (see [Quick start](#quick-start)) so invalid text throws instead of returning `NaN`.

```typescript
const allowedOrigins = AppEnvs.get('APP_ENV_CORS_ORIGINS', {
  transform: (raw) => {
    return Parser.toDelimitedArray({ input: raw });
  },
  defaultValue: ['http://localhost:3000'],
});
```

### Set or merge variables at runtime

`set()` writes one key and `merge()` writes multiple keys at once. Both bypass the prefix filter and update only `AppEnvs`, not `process.env`.

```typescript
AppEnvs.set('APP_ENV_FEATURE_FLAG', 'enabled');
AppEnvs.merge({ envs: { APP_ENV_REGION: 'ap-southeast-1' } });
```

### Branch on the deployment stage

Use `Environment.is()` with the stage constants inherited from `EnvironmentNames`.

```typescript
import { Environment } from '@venizia/ignis-helpers';

if (Environment.is({ name: Environment.STAGING })) {
  // Staging-only behavior
}
```

### Use a custom prefix

Set `APPLICATION_ENV_PREFIX` before the first import of `@venizia/ignis-helpers`. Blank or whitespace-only values fall back to `'APP_ENV'`.

```bash
APPLICATION_ENV_PREFIX=MY_APP_ENV
MY_APP_ENV_SERVER_HOST=0.0.0.0
```

### List every filtered key

```typescript
const allKeys = AppEnvs.keys();
// e.g. ['APP_ENV_SERVER_HOST', 'APP_ENV_SERVER_PORT', 'APP_ENV_JWT_SECRET']
```

## API reference

### `ApplicationEnvironment` (`AppEnvs`)

| Member | Default / Return | Meaning |
|---|---|---|
| `constructor({ prefix, envs })` | required | Copies keys starting with `prefix` into a null-prototype map |
| `get(key)` | `string \| undefined` | Returns the raw value unchanged, including `''` |
| `get(key, { defaultValue })` | `string` | Returns `defaultValue` when the key is unset, empty, or blank |
| `get(key, { transform, defaultValue? })` | `R` | Runs `transform(raw)`; falls back to `defaultValue` if blank or nullish |
| `getRequired(key, opts?)` | `string \| R` | Throws if unset or blank, or if `transform` returns nullish |
| `set(key, value)` | `void` | Writes one key directly, bypassing the prefix filter |
| `merge({ envs })` | `void` | Writes multiple keys directly, bypassing the prefix filter |
| `isDevelopment()` | `boolean` | Returns `true` only when `NODE_ENV` is literally `'development'` |
| `keys()` | `string[]` | Returns all keys stored in the instance |

`applicationEnvironment` is an exported alias for `AppEnvs`. Use `AppEnvs`.

### `Environment` and `EnvironmentNames`

| Member | Default / Return | Meaning |
|---|---|---|
| `Environment.ambient` | `string \| undefined` | Reads raw `process.env.NODE_ENV` at runtime (safe under `bun build`) |
| `Environment.current` | `'development'` | Returns `Environment.ambient`, or `'development'` when unset |
| `Environment.is({ name })` | `boolean` | Compares `Environment.current` against `name` |

`EnvironmentNames` is pure (no `process` access) and holds all ten stage constants plus two sets. `Environment` inherits every member from it.

| Constant | Value | In `DEVELOPMENT_ENVS` |
|---|---|---|
| `LOCAL` | `'local'` | yes |
| `DEBUG` | `'debug'` | yes |
| `DEVELOPMENT` | `'development'` | yes |
| `DEV` | `'dev'` | yes (short alias for `development`) |
| `SIT` | `'sit'` | yes |
| `UAT` | `'uat'` | no |
| `ALPHA` | `'alpha'` | no |
| `BETA` | `'beta'` | no |
| `STAGING` | `'staging'` | no |
| `PRODUCTION` | `'production'` | no |

All ten values are in `Environment.COMMON_ENVS`, which matches the logger's debug gate list (plus `APP_ENV_EXTRA_LOG_ENVS`). The five values in `Environment.DEVELOPMENT_ENVS` control whether the error handler includes stack traces and raw driver messages. Unset or unrecognized values are sanitized as production.

## Limits and errors

> [!WARNING] A `transform` must throw for text it cannot parse
> If `transform` returns `undefined` or `null` for invalid text, `get()` substitutes `defaultValue` instead of failing. With `Parser.toNumber`, an unset or blank variable takes `defaultValue` while invalid text throws.

- **Blank-value rule.** When `defaultValue` is provided (not `undefined`), `APP_ENV_HOST=` and `APP_ENV_HOST=   ` return `defaultValue` without calling `transform`. Without `defaultValue`, `get()` returns `''` unchanged. `'0'` and `'false'` are valid values and never count as missing.
- **Required-key errors.** `getRequired()` throws `[getRequired] <key> is not set` when unset or blank, and `[getRequired] <key> is not valid` when `transform` returns `null` or `undefined`.
- **`isDevelopment()` vs `Environment.is()`.** `ApplicationEnvironment.isDevelopment()` checks `Environment.ambient === 'development'`. Both `'dev'` and an unset `NODE_ENV` return `false`, whereas `Environment.is({ name: Environment.DEVELOPMENT })` returns `true` when `NODE_ENV` is unset.
- **Interface scope.** `IApplicationEnvironment` declares `get`, `getRequired`, and `set` only. `merge`, `isDevelopment`, and `keys` exist on `ApplicationEnvironment`.
- **Startup validation.** `BaseApplication` allows empty values by default. Set `ALLOW_EMPTY_ENV_VALUE` to a false word (such as `false` or `0`) to reject empty prefixed keys at startup. A non-boolean value stops boot. See [Application](/guides/core-concepts/application/).
- **Singleton timing.** Changing `APPLICATION_ENV_PREFIX` after the first import of `@venizia/ignis-helpers` has no effect on `AppEnvs`.

## See also

- [Environment Variables Reference](/references/configuration/environment-variables)
- [Application](/guides/core-concepts/application/)
- [Helpers Overview](/extensions/helpers/)
- [Logger](/extensions/helpers/logger/)
- [Error](/extensions/helpers/error/)
