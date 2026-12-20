---
title: Redaction
description: Redact masks secret-looking keys, URL passwords, and bearer tokens, and makes any value safe to print
difficulty: beginner
---

# Redaction

`Redact` makes a value safe to put in a log line: it masks secret-looking keys, scrubs credentials inside strings, breaks cycles, and caps very long strings. Winston, Pino, and `HfLogger` (when called with arguments) pass log arguments through `LogFormat` and `Redact` automatically; `@venizia/ignis` switches to `WinstonLogger` during `initialize()` only when `winston` is installed, and a server without `winston` stays on `ConsoleLogger` (which masks nothing). With the masking providers, arguments are masked while the message template itself is not, and an `Error` passed with `%s` or rendered by `ErrorPrettier.format` masks credentials in `message`, `cause`, `errors[]`, diagnostics (`hint`, `detail`, `table`, `constraint`), `stack`, `args`, and `extra` (`ErrorPrettier.summarize()` stays raw, except unrecognized objects). Regardless of logger provider, the kernel's default `BaseAppErrorMiddleware` log fragment masks credentials in `message`, `stack`, thrown strings, and `args`/`extra` before logging. Call `Redact` yourself when building a log line, an error detail, or an audit record by hand.

Import `Redact` and `REDACTED` from `@venizia/ignis-helpers` or the browser-safe subpath `@venizia/ignis-helpers/common`.

```typescript
import { Redact } from '@venizia/ignis-helpers';

Redact.secrets({ value: { user: 'ada', password: 'hunter2', nested: { apiKey: 'k', primaryKey: 1 } } });
// { user: 'ada', password: '[REDACTED]', nested: { apiKey: '[REDACTED]', primaryKey: 1 } }
```

## The four methods

| Method | Options | Default | Returns |
|---|---|---|---|
| `Redact.secrets` | `{ value, seen?, depth?, force? }` | `depth: Infinity`, `force: false` | Copy with secrets masked |
| `Redact.scrubText` | `{ value: string, force? }` | `force: false` | String with credentials masked |
| `Redact.toJSONSafe` | `{ value, depth?, force? }` | `depth: Infinity`, `force: false` | Copy `JSON.stringify` can render |
| `Redact.urlCredentials` | `{ url: string, force? }` | `force: false` | URL with its password masked |

`REDACTED` is the replacement string `'[REDACTED]'`.

### Mask a value

`Redact.secrets` walks objects, arrays, and `Error` instances, replacing the value of any secret-looking key with `REDACTED`. Key matching is case-insensitive at any depth. String values are scrubbed as `Redact.scrubText` does.

The copy is shaped for a log line, not for storage:

- A second reference to the same object becomes `'[Circular]'`.
- `Date` instances are kept as-is, even when referenced more than once.
- A function becomes `'[Function]'`. A buffer or typed array becomes `'[Binary N bytes]'`.
- Strings longer than `2048` characters end with `... [truncated, N chars total]`. `stack`, `stacktrace`, and `stack_trace` (case-insensitive) are never cut.
- An `Error` keeps `name`, `message`, and `stack` (scrubbed when masking is enabled), plus its own enumerable fields sanitized normally.
- `depth` limits how many levels are walked (`Infinity` by default). Below the limit, an object becomes `'[Object]'` and an array becomes `'[Array]'`.

### Scrub a string

`Redact.scrubText` masks credentials carried inside a plain string. Use it for a message you assembled yourself. It does not cap string length.

```typescript
import { Redact } from '@venizia/ignis-helpers';

Redact.scrubText({
  value: 'GET https://ada:hunter2@db/x?access_token=abc&page=2 Authorization: Bearer abcdefghijkl',
});
// 'GET https://ada:[REDACTED]@db/x?access_token=[REDACTED]&page=2 Authorization: Bearer [REDACTED]'
```

It masks:

- Passwords in a URL (`://user:password@host`) and a lone token in the user part (`://token@host`).
- `Bearer` or `Basic` credentials of 8 or more characters.
- Credential `name=value` pairs at the start of a string or after `?`, `&`, `;`, `,`, `#`, or whitespace, such as `access_token`, `refresh_token`, `id_token`, `password`, `api_key`, `jwt`, `session_id`, `signature`, and `code`. It does not match after `(`, so `Key (token=abc)` and Postgres `Key (token)=(abc)` stay unmasked.

### Make a value printable

`Redact.toJSONSafe` breaks cycles so `JSON.stringify` does not collapse an entire payload on a circular reference. A single `WeakSet` tracks visited objects, so any repeated non-`Date` object reference (even non-cyclic) becomes `'[Circular]'`. `BigInt` values are left intact, so callers still need a `BigInt` replacer when `BigInt` can appear.

```typescript
import { Redact } from '@venizia/ignis-helpers';

const node: Record<string, unknown> = { name: 'a' };
node.self = node;

Redact.toJSONSafe({ value: node }); // { name: 'a', self: '[Circular]' }
```

The structural pass (cycles, functions, binary summaries, `depth`, and long-string capping) always runs. Only key masking and string scrubbing follow `APP_ENV_LOGGER_DO_REDACT`.

### Mask a connection URL

`Redact.urlCredentials` masks the password in the authority part of a URL. Only the encoded `[REDACTED]` password marker is replaced: other percent escapes in the path or query (such as `%20`) stay as `URL` writes them, and a malformed escape (such as `?x=%zz`) no longer throws `URIError`. A value that fails to parse as a URL, or has no password (including a lone-token URL like `https://token@host`), comes back unchanged. Use `Redact.scrubText` for lone-token URLs.

```typescript
import { Redact } from '@venizia/ignis-helpers';

Redact.urlCredentials({ url: 'postgres://ada:hunter2@db:5432/app' });
// 'postgres://ada:[REDACTED]@db:5432/app'
```

## Which keys are secrets

Matching checks the key name, never the value:

- Common names such as `password`, `secret`, `token`, `apiKey`, `privateKey`, `credential`, `authorization`, `connectionString`, and `dsn` (camelCase and snake_case).
- The bare names `key`, `cert`, `ca`, `pfx`, and `auth`.
- Vault AppRole keys: `client_token`, `secret_id`, `role_id`.
- Any camelCase or snake_case key ending in `token`, `secret`, `password`, `credential`, or `credentials`, such as `refreshToken`, `client_secret`, or `dbPassword`. (Kebab-case headers and tokens use explicit lists below.)
- HTTP header names such as `x-api-key`, `x-vault-token`, `cookie`, `set-cookie`, `proxy-authorization`, `www-authenticate`, and any header ending in `assertion`.
- Named values such as `signature`, `otp`, `totp`, `cvv`, `cvc`, `ssn`, `sessionId`, `signingKey`, `encryptionKey`, and `masterKey`.

Specific named keys such as `apiKey`, `accessKey`, `secretKey`, `privateKey`, and `signingKey` are masked, as is the bare name `key`; `primaryKey`, `cacheKey`, and `code` stay readable.

## Settings

| Setting | Default | Effect |
|---|---|---|
| `APP_ENV_LOGGER_DO_REDACT` | `true` | Only literal `'false'` turns masking off; read on every call |
| `APP_ENV_LOGGER_MAX_STRING_LENGTH` | `2048` | Max length of a kept string; `0` disables capping |

When `APP_ENV_LOGGER_DO_REDACT` is `'false'`, `Redact.secrets`, `Redact.scrubText`, and `Redact.urlCredentials` return their input unchanged. `Redact.toJSONSafe` still breaks cycles, caps strings, and summarizes functions and binary values.

Pass `force: true` on any method to mask even when `APP_ENV_LOGGER_DO_REDACT` is `'false'`. The logger never sets `force`.

> [!WARNING]
> Turn `APP_ENV_LOGGER_DO_REDACT` off only for local debugging. Secrets reach the log and anything that reads it.

## See also

- [Logger](/extensions/helpers/logger/): Winston, Pino, and `HfLogger` (with arguments) run log arguments through `LogFormat`/`Redact`; `ConsoleLogger` does not
- [Error](/extensions/helpers/error/): how `extra` and `normalized.args` are redacted in responses
