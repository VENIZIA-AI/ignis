---
title: Logger - Formatting
description: "LogFormat placeholders, inspection depth, ErrorPrettier options, log formats, and WinstonFormatFactory."
difficulty: intermediate
---

# Logger - Formatting

`LogFormat.message` formats placeholder arguments for Winston, Pino, and `HfLogger` (with arguments), masking secret arguments via [Redaction](/extensions/helpers/redaction/) and rendering `Error` instances with `ErrorPrettier`. The message template itself is never masked.

`ConsoleLogger` bypasses `LogFormat.message` and masks nothing; arguments go straight to `console.*`. If `winston` is not installed on the server, logging stays on `ConsoleLogger`.

## Placeholder behavior

Recognizes `%s`, `%j`, `%d`, `%i`, `%f`, `%o`, `%O`, `%c` (`%%` is skipped):

| Argument / placeholder | Behavior |
|---|---|
| String (any or none) | `Redact.scrubText` (URL passwords, bearer/basic tokens, query secrets) |
| `Error` with `%s` | Newline + `ErrorPrettier.format` |
| Object with `%s` | `Redact.secrets` at `depth + 2`, then `util.inspect` |
| Object with `%j` | `Redact.toJSONSafe` at `depth` before `util.formatWithOptions` |
| Object with `%o`, `%O`, or none | `Redact.secrets` at `depth + 2`, left as an object |
| Object with `%d`, `%i`, `%f`, `%c` | Unchanged |

Use `%s` for `Error` instances: it drops driver fields like `query`/`params` and masks credentials in `message`, `cause`, `errors[]`, diagnostics, `stack`, `args`, and `extra`. `%j` exposes enumerable own properties of an `Error`.

When `APP_ENV_LOGGER_DO_REDACT=false`, `Redact.secrets` returns its input unchanged, so `%s`, `%o`, `%O`, and no-placeholder objects lose string capping (`maxStringLength` is `null`) and `Redact`'s pre-walk depth/cycle pass; `util.inspect` / `util.formatWithOptions` still handle cycles and apply `inspectOptions.depth`. `%j` (`Redact.toJSONSafe`) still breaks cycles, bounds depth, and caps strings.

## Inspection depth

`LogFormat.message` reads `APP_ENV_LOGGER_INSPECT_DEPTH` (default `5`, non-negative integer; no unlimited setting) instead of Node's `depth: 0` for `%s`, applying it as base depth across `%s`, `%j`, `%o`, `%O`, and no-placeholder objects.

## `ErrorPrettier`

Converts any thrown value into a `text` block or single-line `json`:

- `ZodError` JSON issue arrays compress to `path: message` (cap: `10`).
- `name`: in `text`, omitted for bare `'Error'` without `code`; in `json`, omitted whenever `name === 'Error'` even with `code`.
- `code` and `messageCode` (`ApplicationError.normalized.code`, excluding `MessageCode.DEFAULT`).
- `args` (root `normalized.args`) and `extra` (explicit or root), redacted on render.
- Diagnostics: `hint`, `detail`, `table`, `constraint`.
- Root `stack`: V8 header and `getError` factory frames stripped, first dependency frame kept, remaining dependency frames counted.
- `cause` chain (cycle-safe) and `AggregateError` `errors` (cap: `10`).

### `ErrorPrettier.format(opts)`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `error` | `unknown` | required | Thrown value |
| `messageCode` | `string` | error's `normalized.code` | Non-empty value overrides `code:` in `text` and `code` in `json` (`json` has no `messageCode` field) |
| `extra` | `unknown` | error's `extra` | Context; redacted on render when `Object.keys(context).length > 0` |
| `includeStack` | `boolean` | `true` | Omit stack frames when `false` |
| `maxStackFrames` | `number` | `10` | Max frames forwarded to `summarize` |
| `format` | `TLoggerFormat` | `APP_ENV_LOGGER_FORMAT`, else `'text'` | `'text'` or single-line `'json'` |
| `inspectOptions` | `util.InspectOptions` | `{ depth: 5, maxArrayLength: null, maxStringLength: null, breakLength: Infinity }` | Direct calls ignore `APP_ENV_LOGGER_INSPECT_DEPTH` |

In `json` mode, `summary.messageCode` wins over `summary.code`, absent fields are omitted, `stack` is an array of trimmed frames, and stringification stays cycle-safe even when `APP_ENV_LOGGER_DO_REDACT=false` (repeated non-cyclic references also show `'[Circular]'`).

### `ErrorPrettier.summarize(opts)`

Returns raw `IErrorSummary` (only unrecognized empty-summary objects run `Redact.secrets`); `format()` masks on render (unless `APP_ENV_LOGGER_DO_REDACT=false`).

| Option | Type | Default | Meaning |
|---|---|---|---|
| `error` | `unknown` | required | Thrown value |
| `includeStack` | `boolean` | `true` | Skip stack extraction when `false` |
| `maxCauseDepth` | `number` | `5` | Max depth for `cause` and `errors` |
| `maxStackFrames` | `number` | `10` | Max root stack frames |

## Log formats

Winston shapes (label: `APP_ENV_APPLICATION_NAME`, default `'APP'`):

- **`text`:** `2024-01-11T10:30:00.000Z [APP] info: [UserService] User created`
- **`json`:** `{"level":"info","message":"[UserService] User created","timestamp":"2024-01-11T10:30:00.000Z","label":"APP"}`

For Pino shapes, see [Differences from Winston](/extensions/helpers/logger/pino#differences-from-winston).

## `WinstonFormatFactory`

| Method | Behavior |
|---|---|
| `log({ label, format? })` | Picks `json` or `pretty` from `format` or `APP_ENV_LOGGER_FORMAT`; throws if invalid |
| `json({ label })` | `prep` + `winston.format.json()` |
| `pretty({ label, colorize? })` | `prep` + `align` + optional `colorize` (default `resolveColorize() ?? true`) + `textLine` |
| `prep({ label })` | Label, timestamp, error stack normalization, `deepSplat` |
| `deepSplat()` | Replaces `winston.format.splat()` with `LogFormat.message` |
| `textLine()` | `${timestamp} [${label}] ${level}: ${message}` |
| `assembly({ format, colorize })` | `{ console, file }` formats; `file` never colorizes; throws if `format` is invalid |

## See also

- [Redaction](/extensions/helpers/redaction/) - `Redact` API and masked keys
- [Debug and environment variables](./debug-and-env) - env vars and color rules
- [Transports](./transports) - Winston transport formats
