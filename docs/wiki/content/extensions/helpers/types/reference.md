---
title: Types - Full Reference
description: Reference for utility types, const value types, resolvers, and protocol constants exported from @venizia/ignis-helpers
difficulty: intermediate
---

# Types - Full Reference

Import every symbol below from `@venizia/ignis-helpers` or `@venizia/ignis-helpers/common`, except JSX types (`Child`, `FC`, `PropsWithChildren`), which export from `@venizia/ignis-helpers` only so consumers without `hono` avoid pulling JSX intrinsics into their type graph. For usage examples, see the [Types overview](/extensions/helpers/types/).

## Utility types

- `TOptions<T extends object = {}> = T` - options-object marker
- `TNullable<T> = T | undefined | null` - allows `undefined` or `null`
- `TValueOrPromise<T> = T | Promise<T>` - sync or async return type
- `TValueOf<T> = T[keyof T]` - union of value types of `T`
- `ValueOptional<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>` - makes `K` optional
- `ValueOptionalExcept<T, K extends keyof T> = Pick<T, K> & Partial<Omit<T, K>>` - keeps only `K` required
- `TPrettify<T> = { [K in keyof T]: T[K] } & {}` - flattens intersections for hovers
- `TToggle<Options extends object = Record<never, never>> = { use: false } | ({ use: true } & Options)` - on/off feature switch
- `IUnit<TUnitLabel, TUnitValue = number>` - `{ unit: TUnitLabel; value: TUnitValue }`, base for `IDuration` and `ISize`

## Class and mixin types

- `TClass<T> = new (...args: never[]) => T` - concrete class; instantiate via `Reflect.construct`, read statics via `typeof MyClass`
- `TAbstractClass<T> = abstract new (...args: never[]) => T` - abstract class
- `TMixinConstructor<T> = new (...args: any[]) => T` - mixin base constructor (TS2545 requires `any[]`)
- `TAbstractMixinConstructor<T> = abstract new (...args: any[]) => T` - abstract mixin base constructor
- `TMixinTarget<T> = TMixinConstructor<{ [P in keyof T]: T[P] }>` - constrains mixin `Base` while preserving `T`
- `TAbstractMixinTarget<T> = TAbstractMixinConstructor<{ [P in keyof T]: T[P] }>` - abstract form of `TMixinTarget<T>`

## JSON value types

- `TJSONPrimitive = string | number | boolean | null`
- `TJSONValue = TJSONPrimitive | TJSONValue[] | { [key: string]: TJSONValue }`

Values typed as an `interface` lack an index signature and fail assignability to `TJSONValue`; spread them (`{ ...meta }`) or use `type`. `readonly` arrays fail at any depth (copy with `[...list]`), and `Date` or `undefined` properties are invalid. Objects of scalars with `as const` are accepted.

## Const value extraction types

- `TConstValue<T extends TClass<unknown>> = Extract<TValueOf<T>, string | number> & {}` - string and number static members
- `TStringConstValue<T extends TClass<unknown>> = Extract<TValueOf<T>, string> & {}` - string members only
- `TNumberConstValue<T extends TClass<unknown>> = Extract<TValueOf<T>, number> & {}` - number members only
- `ConstClass.values()` - cached non-empty readonly tuple of string values, base class first; throws if none exist
- `ConstClass.isValid(value)` - returns `true` and narrows `value` to `TConstValue<T>` on match

The `& {}` keeps literals from widening to `string` or `number` in object literals, `let` bindings, and inferred generics. `TConstValue` reads direct string or number static fields only, so `TConstValue<typeof HTTP>` resolves to `never`.

## Resolver and value helpers

| Symbol | Signature | Behavior |
|---|---|---|
| `TResolver<T>` | `(...args: never[]) => T` | Sync factory |
| `TAsyncResolver<T>` | `(...args: never[]) => TValueOrPromise<T>` | Sync or async factory |
| `TValueOrResolver<T>` | `T \| TResolver<T>` | Value or sync factory |
| `TValueOrAsyncResolver<T>` | `T \| TAsyncResolver<T>` | Value or sync/async factory |
| `Resolver.isClass<T>` | `(target: unknown) => target is TClass<T>` | Checks `prototype !== undefined` and source text starts with `class` |
| `Resolver.resolveValue<T>` | `(opts: { value: TValueOrResolver<T> }) => T` | Returns values/classes as-is; invokes plain functions |
| `Resolver.resolveValueAsync<T>` | `(opts: { value: TValueOrAsyncResolver<T> }) => Promise<T>` | Async `resolveValue` |
| `Resolver.resolveInjectTarget` | `(opts: { target: TInjectTarget }) => TClass<unknown> \| undefined` | Sync resolve; returns `undefined` if not a class |
| `ClassResolver.resolveClass<T>` | `(opts: { ref: TClass<T> \| TResolver<TClass<T>> \| string }) => TClass<T> \| string` | Passes string keys through; else calls `resolveValue` |
| `Value.isEmpty` | `(opts: { value: unknown }) => boolean` | `true` for `null`, `undefined`, primitives, functions, empty string/array/typed array/`Map`/`Set`, or objects with no own enumerable keys (`DataView`: `false`) |
| `Value.omit<T, K>` | `(opts: { source: T; keys: readonly K[] }) => Omit<T, Extract<K, keyof T>>` | Shallow copy omitting top-level `keys` |

> [!WARNING]
> ES2020+ output is required for Resolver.isClass. ES5 bundling lowers classes into plain functions, causing resolvers to invoke constructors as factories.

## Field mapping types

| Symbol | Definition |
|---|---|
| `FieldMappingDataTypes` | Static constants: `STRING = 'string'`, `NUMBER = 'number'`, `STRINGS = 'strings'`, `NUMBERS = 'numbers'`, `BOOLEAN = 'boolean'` |
| `TFieldMappingDataType` | `TConstValue<typeof FieldMappingDataTypes>` |
| `IFieldMapping` | `{ name: string; type: TFieldMappingDataType; default?: string \| number \| Array<string> \| Array<number> \| boolean }` |
| `TFieldMappingNames<T>` | Extracts union of `name` values from `T extends Array<IFieldMapping>` |

## DI, lifecycle, and JSX types

| Symbol | Definition | Source barrel |
|---|---|---|
| `TInjectionGetter` | `<T>(opts: { key: TBindingKey<T> }) => T` | Root and `./common` |
| `IConfigurable<Options extends object = object, Result = unknown>` | `{ configure(opts?: Options): TValueOrPromise<Result> }` | Root and `./common` |
| `Child`, `FC`, `PropsWithChildren` | Re-exported from `hono/jsx` | Root only |

## App constants

| Class | Members |
|---|---|
| `Defaults` | `APPLICATION_NAME` (`globalThis.process?.env?.APP_ENV_APPLICATION_NAME ?? 'APP'`, evaluated at module load), `QUERY_LIMIT = 50`, `QUERY_OFFSET = 0` |
| `RuntimeModules` | `BUN = 'bun'`; `detect(): TRuntimeModule \| undefined` (`'bun'` when `typeof Bun !== 'undefined'`, else `undefined`); `isBun(): boolean` (uncached). Type: `TRuntimeModule`. |
| `DataTypes` | `NUMBER = 'NUMBER'`, `TEXT = 'TEXT'`, `BYTE = 'BYTE'`, `JSON = 'JSON'`, `BOOLEAN = 'BOOLEAN'` |
| `ContentDispositionTypes` | Extends `ConstClass`: `ATTACHMENT = 'attachment'`, `INLINE = 'inline'`. Type: `TContentDispositionType`. |

## HTTP

`HTTP` is a module namespace exporting `Headers`, `CorsHeaders`, `HeaderValues`, `Methods`, `Protocols`, and `ResultCodes` so bundlers keep only the groups you read.

### HTTP.Headers

Standard header names, all lowercase: the key is the upper snake case of the name (`HTTP.Headers.CONTENT_TYPE` is `'content-type'`). Your editor lists them. IGNIS adds these:

**Request and response data:** `REQUEST_TRACING_ID: 'x-request-id'`, `REQUEST_DEVICE_INFO: 'x-device-info'`, `REQUEST_CHANNEL: 'x-request-channel'`, `REQUEST_COUNT_DATA: 'x-request-count'`, `REQUEST_EXTRA: 'x-request-extra'`, `RESPONSE_COUNT_DATA: 'x-response-count'`, `RESPONSE_FORMAT: 'x-response-format'`, `RESPONSE_EXTRA: 'x-response-extra'`.

**Client context:** `AUTH_PROVIDER: 'x-auth-provider'`, `LOCALE: 'x-locale'`, `TIMEZONE: 'timezone'`, `TIMEZONE_OFFSET: 'timezone-offset'`.

### HTTP.CorsHeaders

Spread these arrays into manual CORS configs so newly added IGNIS headers need no edits.

| Constant | Values |
|---|---|
| `ALLOW` | `'x-request-id'`, `'x-request-count'`, `'x-request-extra'`, `'x-request-channel'`, `'x-device-info'` |
| `EXPOSE` | `'content-range'`, `'x-request-id'`, `'x-response-count'`, `'x-response-format'`, `'x-response-extra'` |

### HTTP.HeaderValues

Media types keyed by their name (`APPLICATION_JSON`, `MULTIPART_FORM_DATA`, `TEXT_EVENT_STREAM`, `IMAGE_PNG`), plus `RANGE_UNIT_BYTES: 'bytes'`.

### HTTP.Methods and HTTP.Protocols

Tokens are lowercase. Route definitions require lowercase methods; IGNIS fetchers call `toUpperCase()` on the wire.

- `HTTP.Methods`: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `QUERY`.
- `HTTP.Protocols`: `HTTP`, `HTTPS`.

### HTTP.ResultCodes

Status codes grouped by class, `RS_1` to `RS_5`, keyed by the standard name: `HTTP.ResultCodes.RS_2.Ok` (200), `RS_4.NotFound` (404), `RS_4.UnprocessableEntity` (422), `RS_5.InternalServerError` (500).

**Derived types:** `THTTPMethod` (lower/uppercase `HTTP.Methods`), `THTTPProtocol` (lower/uppercase `HTTP.Protocols`), `THTTPResultCode` (`TValueOf<typeof HTTP.ResultCodes>` - union of the `RS_1`..`RS_5` group objects, not a flat number union).

## GRPC

- `GRPC.Methods`: `UNARY`, `SERVER_STREAMING`, `CLIENT_STREAMING`, `BIDI_STREAMING`.
- `GRPC.Headers` and `GRPC.HeaderValues`: the protocol headers (`GRPC_TIMEOUT: 'grpc-timeout'`) and content types (`GRPC_WEB: 'application/grpc-web'`).
- `GRPC.ResultCodes`: the 17 standard codes, `OK: 0` to `UNAUTHENTICATED: 16`.
- **Derived types:** `TGRPCMethod` (`TValueOf<typeof GRPC.Methods>`), `TGRPCResultCode` (`TValueOf<typeof GRPC.ResultCodes>`).

## MIME, extensions, and content types

`MIMETypes` (`TMIMETypes`): `UNKNOWN: 'unknown'`, `IMAGE: 'image'`, `VIDEO: 'video'`, `TEXT: 'text'`.

`FileExtensions` (`ConstClass`, `TFileExtension`) and `ContentTypes` (`ConstClass`, `TContentType`) hold the known extensions and content types, and `ContentTypeTable.BY_EXTENSION` (alias `CONTENT_TYPE_BY_EXTENSION`) maps one to the other: images (png, jpg, jpeg, gif, webp, svg), documents (pdf, txt, html, css, js, json, csv, xml), Office and OpenDocument files (xlsx, xls, docx, doc, pptx, ppt, odt, ods), media (mp4, webm, mp3, wav) and zip.

`ContentTypeTable.resolve(opts: { filename: string }): TContentType` matches the last-dot suffix case-insensitively without Node `path`, returning `ContentTypes.OCTET_STREAM` on unknown or missing extensions.

## Duration and size

- `DurationUnits` (`ConstClass`, `TDurationUnit`): `'millisecond'`, `'second'`, `'minute'`, `'hour'`, `'day'`, `'week'`, `'month'`, `'year'`. `IDuration` extends `IUnit<TDurationUnit>`.
- `SizeUnits` (`ConstClass`, `TSizeUnit`): `'byte'`, `'kilobyte'`, `'megabyte'`, `'gigabyte'`, `'terabyte'`. `ISize` extends `IUnit<TSizeUnit>`.

| Method | Signature | Behavior |
|---|---|---|
| `DurationMultipliers.toMilliseconds` | `(opts: IDuration \| null) => number \| null` | Whole ms via `BY_UNIT`. Checks `DurationUnits.isValid` (blocks `'constructor'`/`'toString'`). Returns `null` on `null`, bad unit, or non-finite value; no safe-integer check. |
| `DurationMultipliers.requireMilliseconds` | `(opts: { duration: IDuration; name: string }) => number` | Throws on `null`, bad unit, negative, non-finite, or non-safe integer. Positive values rounding to `0` return `1`; `0` returns `0`. |
| `DurationMultipliers.requireSeconds` | `(opts: { duration: IDuration; name: string }) => number` | Calls `requireMilliseconds`. Returns `0` for `0`; positive durations return at least `1`. |
| `SizeMultipliers.toBytes` | `(opts: ISize \| null) => number \| null` | Powers of `1024`. Returns `null` on `null`, bad unit, non-finite, or non-safe integer. |
| `SizeMultipliers.requireBytes` | `(opts: { size: ISize; name: string; statusCode?: number }) => number` | Throws (with optional `statusCode`) on invalid or negative rounded byte count (e.g. `-0.4` bytes rounds to `-0` and passes) |

`DurationMultipliers` also exports `MILLISECOND` (`1`), `SECOND` (`1000`), `MINUTE`, `HOUR`, `DAY`, `WEEK`, `MONTH`, `YEAR`, and `BY_UNIT`.

> [!WARNING]
> Duration month (30 days) and year (365 days) are nominal. Use them for TTLs and windows, never for calendar arithmetic.

## Redaction

`Redact` and `REDACTED` are documented on [Redaction](/extensions/helpers/redaction/).

## See also

- [Types overview](/extensions/helpers/types/) - daily patterns and examples
- [Redaction](/extensions/helpers/redaction/) - `Redact` and `REDACTED`
- [Dependency Injection](/guides/core-concepts/dependency-injection) - `TInjectionGetter` and `ClassResolver` in context
