---
title: Logger - Formatting
description: "How LogFormat handles %s, %j, %o, inspection depth, ErrorPrettier, output formats, and WinstonFormatFactory."
difficulty: intermediate
---

# Logger - Formatting

`LogFormat.message` formats message placeholders across Winston, Pino, and `HfLogger` (when called with arguments). It masks secrets in arguments through [Redaction](/extensions/helpers/redaction/), bounds object depth, and renders `Error` instances through `ErrorPrettier`. The message template itself is not masked.

`ConsoleLogger` (the default provider) does not run `LogFormat.message` and masks nothing: it passes arguments straight to `console.*`, where `%j`, `%s`, and `Error` rendering are the console's own. `@venizia/ignis` switches to `WinstonLogger` during `initialize()` only when `winston` is installed; on a server without `winston`, the logger stays on `ConsoleLogger`.

```typescript
import { ErrorPrettier, LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['OrderService']);
const error = new Error('Order total mismatch');

logger.error('Failed to process order: %s', error);
logger.error('Failed to process order | %s', ErrorPrettier.format({ error, includeStack: false }));
```

## Placeholder behavior

`LogFormat.message` recognizes `util.format` placeholders (`%s`, `%j`, `%d`, `%i`, `%f`, `%o`, `%O`, `%c`). `%%` is an escape and is skipped when matching arguments to placeholders.

| Argument / placeholder | Behavior |
|---|---|
| String (any placeholder or none) | Passed through `Redact.scrubText` to mask URL passwords, bearer tokens, and query secrets |
| `Error` with `%s` | Rendered via `ErrorPrettier.format`; masks credentials in text, stack, `args`, and `extra` |
| Object with `%s` | Redacted with `Redact.secrets` at `depth + 2`, then formatted with `util.inspect` |
| Object with `%j` | Projected with `Redact.toJSONSafe` at `depth` before `util.format` runs |
| Object with `%o`, `%O`, or no placeholder | Redacted with `Redact.secrets` at `depth + 2`, left as an object for `util.formatWithOptions` |
| Object with `%d`, `%i`, `%f`, or `%c` | Passed through unchanged |

### Logging errors: `%s` vs `%j`

Pair an `Error` with `%s` as a house convention. Under Winston, Pino, and `HfLogger` (with arguments), `%s` formats the error with `ErrorPrettier`, which keeps identity, message, `cause` chain, diagnostics, and top stack frames while masking credentials in `message`, `cause`, `errors[]`, diagnostics, `stack`, `args`, and `extra` and dropping verbose driver fields such as `query` and `params`.

```typescript
logger.error('Failed to create user: %s', error); // ErrorPrettier block
logger.info('Request payload: %j', { id: 1, token: 'secret' }); // JSON-safe, redacted
```

Under Winston, Pino, and `HfLogger` (with arguments), `%j` is supported and safe against throws. `LogFormat.message` runs `%j` arguments through `Redact.toJSONSafe` first: secret keys in those arguments are masked (unless `APP_ENV_LOGGER_DO_REDACT=false`), long strings are capped, depth is bounded, and circular or repeated references collapse to `'[Circular]'`. Under `ConsoleLogger`, `%j` rendering is the console's own and nothing is masked.

An `Error` passed to `%j` still retains `name`, `message`, `stack`, and every enumerable own property, so a database or JWT error dumps extra internals. Use `%s` for errors and `%j` or `%o` for plain data objects.

> Note: Raw `JSON.stringify` throws on circular references. `util.format('%j')` handles cycles as `[Circular]`, and `Redact.toJSONSafe` replaces circular or repeated references before formatting runs.

## Inspection depth

Node's `util.format` uses `depth: 0` for `%s`, collapsing nested objects to `[Object]`. `LogFormat` widens that depth to `5` by default and applies the same base depth to `%j`, `%o`, `%O`, and no-placeholder object arguments.

Configure it with `APP_ENV_LOGGER_INSPECT_DEPTH`:

```bash
APP_ENV_LOGGER_INSPECT_DEPTH=8
```

Only non-negative integers are accepted. Unset, blank, negative, or non-numeric values fall back to `5`. There is no unlimited setting. See [Redaction](/extensions/helpers/redaction/) for `APP_ENV_LOGGER_DO_REDACT` and `APP_ENV_LOGGER_MAX_STRING_LENGTH`, which also run inside `LogFormat.message`.

## `ErrorPrettier`

`ErrorPrettier` converts any thrown value into a compact readable block (`text`) or single-line JSON (`json`). It keeps:

- `name` (omitted when it is bare `'Error'` with no `code`)
- Full `message` (for `ZodError`, JSON issue arrays are compressed to `path: message`, capped at 10 issues)
- `code` (the error's own code, such as a driver `23505` or gRPC status)
- `messageCode` (an `ApplicationError`'s `normalized.code`, excluding `MessageCode.DEFAULT`)
- `args` (root `ApplicationError.normalized.args`, redacted on render)
- `extra` (explicit `extra` option or root error's `extra`, redacted on render)
- Driver diagnostics (`hint`, `detail`, `table`, `constraint`)
- Root `stack` frames (V8 header stripped, `getError` factory frames removed, only the first dependency frame kept, capped at 10 frames)
- Flattened `cause` chain (cycle-safe, capped at depth 5)
- `AggregateError` member `errors` (capped at 10 members)

```typescript
import { ErrorPrettier, LoggerFactory } from '@venizia/ignis-helpers';

const logger = LoggerFactory.getLogger(['BillingService']);
const error = new Error('Charge failed');

const block = ErrorPrettier.format({ error, messageCode: 'billing.charge_failed', extra: { orderId: 'o1' } });
logger.error('Billing error | %s', block);

const summary = ErrorPrettier.summarize({ error, maxCauseDepth: 3, maxStackFrames: 6 });
logger.error('Summary code: %s', summary.name ?? 'unknown');
```

### `ErrorPrettier.format(opts)` options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `error` | `unknown` | required | Thrown value (error, object, or primitive) |
| `messageCode` | `string` | error's `normalized.code` | In `json` it replaces the error's own code; in `text` it fills the `code:` line |
| `extra` | `unknown` | error's `extra` | Caller context; redacted before rendering |
| `includeStack` | `boolean` | `true` | Set `false` to omit stack frames |
| `maxStackFrames` | `number` | `10` | Maximum frames forwarded to `summarize` |
| `format` | `TLoggerFormat` | `APP_ENV_LOGGER_FORMAT`, else `'text'` | `'text'` block or single-line `'json'` |
| `inspectOptions` | `util.InspectOptions` | `{ depth: 5, maxArrayLength: null, maxStringLength: null, breakLength: Infinity }` | Options used for `util.inspect` in `text` mode |

In `json` mode, absent fields are omitted and `stack` is an array of trimmed frame strings rather than a newline-joined string. `ErrorPrettier.format` uses a cycle-safe stringifier even when `APP_ENV_LOGGER_DO_REDACT=false`.

### `ErrorPrettier.summarize(opts)` options

Returns an `IErrorSummary` object. All text fields, `args`, and `extra` stay raw in the returned object (unrecognized objects are inspected with `Redact.secrets`); `format()` masks them when rendering (unless `APP_ENV_LOGGER_DO_REDACT=false`).

| Option | Type | Default | Meaning |
|---|---|---|---|
| `error` | `unknown` | required | Thrown value |
| `includeStack` | `boolean` | `true` | Skip stack frame extraction when `false` |
| `maxCauseDepth` | `number` | `5` | Maximum depth for nested `cause` and `errors` |
| `maxStackFrames` | `number` | `10` | Maximum stack frames extracted from root error |

## Log formats

`APP_ENV_LOGGER_FORMAT` controls output shape. See [Environment variables](./debug-and-env#environment-variables) for provider differences (Winston defaults to `text`; Pino outputs NDJSON unless set to `text` with no folder path).

```typescript
import { LoggerFormats } from '@venizia/ignis-helpers';
import type { TLoggerFormat } from '@venizia/ignis-helpers';

const jsonFormat: TLoggerFormat = LoggerFormats.JSON; // 'json'
const textFormat: TLoggerFormat = LoggerFormats.TEXT; // 'text'
const isValid = LoggerFormats.isValid('json'); // true
```

- **Winston `text`:** `2024-01-11T10:30:00.000Z [APP] info: [UserService] User created`
- **Winston `json`:** `{"level":"info","message":"[UserService] User created","timestamp":"2024-01-11T10:30:00.000Z","label":"APP"}`

The label comes from `APP_ENV_APPLICATION_NAME` (default `'APP'`).

## `WinstonFormatFactory`

Build custom Winston formats directly from `@venizia/ignis-helpers/winston`:

```typescript
import { WinstonFormatFactory } from '@venizia/ignis-helpers/winston';

const autoFmt = WinstonFormatFactory.log({ label: 'my-app' });
const jsonFmt = WinstonFormatFactory.json({ label: 'my-app' });
const prettyFmt = WinstonFormatFactory.pretty({ label: 'my-app', colorize: false });
const prepFmt = WinstonFormatFactory.prep({ label: 'my-app' });
const splatFmt = WinstonFormatFactory.deepSplat();
const lineFmt = WinstonFormatFactory.textLine();
const assembly = WinstonFormatFactory.assembly({ format: 'text', colorize: true });
```

| Method | Behavior |
|---|---|
| `log({ label, format? })` | Picks `json` or `pretty` from `format` or `APP_ENV_LOGGER_FORMAT`; throws on invalid value |
| `json({ label })` | Combines `prep` and `winston.format.json()` |
| `pretty({ label, colorize? })` | Combines `prep`, `align`, optional `colorize`, and `textLine` |
| `prep({ label })` | Label, timestamp, error stack normalization, and `deepSplat` |
| `deepSplat()` | Replaces `winston.format.splat()` with `LogFormat.message` |
| `textLine()` | Formats `${timestamp} [${label}] ${level}: ${message}` |
| `assembly({ format, colorize })` | Returns `{ console, file }` formats; `file` never colorizes |

Without an explicit `colorize`, `pretty` follows the [Color rules](./debug-and-env#color).

## See also

- [Redaction](/extensions/helpers/redaction/) - `Redact` API, masked key names, and string capping
- [Debug and environment variables](./debug-and-env) - `APP_ENV_LOGGER_FORMAT`, `APP_ENV_LOGGER_INSPECT_DEPTH`, and color rules
- [Transports](./transports) - how Winston applies formats per transport
