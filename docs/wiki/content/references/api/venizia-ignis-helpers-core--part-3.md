---
title: "@venizia/ignis-helpers/core (3 of 4)"
description: "Every export of @venizia/ignis-helpers/core, from the built declarations (generated)."
---

# `@venizia/ignis-helpers/core (3 of 4)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 3 of 4 of [`@venizia/ignis-helpers/core`](/references/api/venizia-ignis-helpers-core).

## `Parser`

*namespace*

````ts
export declare namespace Parser {
    /**
     * What a number function runs for a value that holds no number; its answer is the function's answer, as it is.
     *
     * - `raw` is the input as it was passed.
     * - `result.isMissing` is true for `undefined`, `null` and a blank string; false for a value that is set and bad.
     * - `result.error` is the `ApplicationError` the function throws without an `orElse`.
     *
     * Do not log `raw`, and do not answer a client with it or with `result.error`, whose message quotes part of it.
     */
    type TNumberOrElse<TFallback> = (opts: {
        raw: unknown;
        result: {
            isMissing: boolean;
            error: ApplicationError;
        };
    }) => TFallback;
    /**
     * A trimmed value, or `undefined` when the input is absent or carries nothing but whitespace.
     *
     * Written for environment reads. `KEY=` in a deployment file is a pipeline that forgot to export the
     * value, but `process.env.KEY` answers `''` for it, and `''` walks straight past `??`:
     *
     * ```ts
     * process.env.APP_ENV_LOGGER_FORMAT ?? 'text'                                     // '' when the line is blank
     * Parser.blankToUndefined({ input: process.env.APP_ENV_LOGGER_FORMAT }) ?? 'text' // 'text'
     * ```
     *
     * Reach for this rather than `||`, which reads `'0'` as blank as well.
     */
    const blankToUndefined: (opts: {
        input: string | undefined;
    }) => string | undefined;
    /** A non-null object or a function: a value that can carry a member. */
    const isObjectLike: (value: unknown) => value is object;
    /**
     * A non-null object whose prototype is exactly `Object.prototype` or `null`: an object literal, `JSON.parse` output,
     * `Object.create(null)`. An array, a class instance (an `Error`, a `Date`, a `Map`), a function and an object from
     * another realm answer `false`, and so does `Object.create(Object.create(null))`. It never throws: a Proxy whose
     * `getPrototypeOf` trap throws answers `false`.
     */
    const isPlainObject: (value: unknown) => value is Record<string, unknown>;
    /** A non-null object that is not an array. A class instance (an `Error`, a `Date`) passes: there is no prototype check, use {@link isPlainObject} for that. */
    const isPlainRecord: (value: unknown) => value is Record<string, unknown>;
    /** A non-null object, arrays included: the narrowest check before reading string keys off an `unknown`. */
    const isRecord: (value: unknown) => value is Record<string, unknown>;
    /**
     * Reads `value` along `path` (an array of keys; a number reads an array index) and answers `undefined` when any step
     * is missing, null or not an object. Only own properties are read: a name such as `__proto__`, `constructor` or
     * `toString` is never found through the prototype, so a path taken from input cannot reach the prototype chain. An
     * empty `path` answers `value` itself. The answer is `unknown`: narrow it.
     */
    const read: (opts: {
        value: unknown;
        path: ReadonlyArray<string | number>;
    }) => unknown;
    /**
     * Reads a boolean setting with the words of `z.stringbool()`, trimmed and in any case: `true`, `1`, `yes`, `on`,
     * `y`, `enabled` are `true`; `false`, `0`, `no`, `off`, `n`, `disabled` are `false`. A boolean is itself, the numbers
     * `1` and `0` read like their text, and `null`, `undefined` and a blank string are `false`.
     *
     * @param opts.name - The setting or field the value is read from; only the error message uses it.
     * @throws A 400 error for anything else, another number and `NaN` included.
     */
    const toBoolean: (opts: {
        input: unknown;
        name?: string;
    }) => boolean;
    /**
     * A string rewritten (`order_item` is `orderItem`), or an array or plain object with its **keys** rewritten and its values kept by
     * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
     * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
     * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
     * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
     *
     * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
     */
    function toCamelCase(opts: {
        input: string;
    }): string;
    function toCamelCase(opts: {
        input: readonly unknown[];
        nested?: boolean;
    }): unknown[];
    function toCamelCase(opts: {
        input: object;
        nested?: boolean;
    }): Record<string, unknown>;
    /** Splits a delimited string into trimmed, non-empty entries - the transform for list-shaped env values (e.g. `AppEnvs.get(KEY, { transform: (input) => Parser.toDelimitedArray({ input }) })`). */
    const toDelimitedArray: (opts: {
        input: unknown;
        separator?: string;
    }) => string[];
    /** A thrown value as an `Error`: itself when it is one, else an `ApplicationError` with its text. */
    const toError: (opts: {
        error: unknown;
    }) => Error;
    /**
     * {@link toNumber} rounded to `digits` decimals, a half going up (`1.00005` at 4 is `1.0001`, `-1.00005` is `-1`).
     * A number of 16 or 17 significant digits can differ in its last digit. What `orElse` returns is not rounded.
     *
     * @throws ApplicationError for `digits` that is not a non-negative integer, with or without `orElse`; and for
     * what `toNumber` refuses, when no `orElse` is given.
     */
    function toFloat<TFallback>(opts: {
        input: unknown;
        digits: number;
        orElse: TNumberOrElse<TFallback>;
    }): number | TFallback;
    function toFloat(opts: {
        input: unknown;
        digits: number;
        orElse?: undefined;
    }): number;
    /**
     * {@link toNumber} rounded to a whole number, a half going up (`2.5` is `3`, `-2.5` is `-2`). PostgreSQL rounds a half
     * away from zero, so the two differ on a negative half. What `orElse` returns is not rounded.
     *
     * A number of 16 or 17 significant digits can differ in its last digit.
     *
     * @throws ApplicationError for what `toNumber` refuses, when no `orElse` is given.
     */
    function toInteger<TFallback>(opts: {
        input: unknown;
        orElse: TNumberOrElse<TFallback>;
    }): number | TFallback;
    function toInteger(opts: {
        input: unknown;
        orElse?: undefined;
    }): number;
    /**
     * A string rewritten (`orderItem` is `order-item`), or an array or plain object with its **keys** rewritten and its values kept by
     * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
     * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
     * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
     * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
     *
     * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
     */
    function toKebabCase(opts: {
        input: string;
    }): string;
    function toKebabCase(opts: {
        input: readonly unknown[];
        nested?: boolean;
    }): unknown[];
    function toKebabCase(opts: {
        input: object;
        nested?: boolean;
    }): Record<string, unknown>;
    /**
     * Reads a number from a value that must hold one.
     *
     * - A finite number answers itself. A decimal number as text answers its value. Surrounding whitespace is
     *   allowed (`' 12 '` is `12`), so is an exponent (`'1e3'` is `1000`), a sign (`'-5'`) and a fraction
     *   (`'.5'`, `'5.'`).
     * - A missing value (`undefined`, `null`, a blank string) and a bad one (`'abc'`, `'12px'`, `'0x10'`,
     *   `'1,000'`, `'Infinity'`, a number that is not finite, a boolean, an object) throw, unless `orElse` is
     *   given: then the answer is what it returns (see {@link TNumberOrElse}).
     * - An `orElse` that answers a default also hides a bad value: check `result.isMissing` and throw
     *   `result.error` otherwise.
     *
     * @throws ApplicationError `[toNumber] <the value> is not a number`; the value is echoed escaped and cut at 40
     * characters. Do not log that value or answer a client with the error.
     * @example
     * ```ts
     * AppEnvs.get(KEY, {
     *   transform: (raw) => Parser.toNumber({ input: raw }),
     *   defaultValue: 6379,
     * });
     * ```
     */
    function toNumber<TFallback>(opts: {
        input: unknown;
        orElse: TNumberOrElse<TFallback>;
    }): number | TFallback;
    function toNumber(opts: {
        input: unknown;
        orElse?: undefined;
    }): number;
    /**
     * A string rewritten (`order_item` is `OrderItem`), or an array or plain object with its **keys** rewritten and its values kept by
     * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
     * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
     * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
     * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
     *
     * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
     */
    function toPascalCase(opts: {
        input: string;
    }): string;
    function toPascalCase(opts: {
        input: readonly unknown[];
        nested?: boolean;
    }): unknown[];
    function toPascalCase(opts: {
        input: object;
        nested?: boolean;
    }): Record<string, unknown>;
    /**
     * A string rewritten (`orderItem` is `order_item`), or an array or plain object with its **keys** rewritten and its values kept by
     * reference; the input is never changed. With `nested`, the keys of every plain object and array inside too.
     * Not a sanitizer: `constructor` and `prototype` can come out of other spellings.
     * An `any` input, such as the result of `JSON.parse`, is typed `string`, and `unknown[]` when `nested` is given,
     * whatever it holds: narrow it first, for example with `Parser.isPlainObject`.
     *
     * @throws ApplicationError for another type of input, for two keys that get one name, and for a cycle under `nested`.
     */
    function toSnakeCase(opts: {
        input: string;
    }): string;
    function toSnakeCase(opts: {
        input: readonly unknown[];
        nested?: boolean;
    }): unknown[];
    function toSnakeCase(opts: {
        input: object;
        nested?: boolean;
    }): Record<string, unknown>;
}
````

Source: `packages/helpers/src/modules/parser/members.ts`

## `ProjectRootRegistry`

*class*

The `globalThis` slot an application's project root lives in, shared across every copy of this
package - a process (or a compiled bundle) can carry two, and a root set through one copy must be
found by the other. No Node import here on purpose: `Modular` delegates to this file, and so
does a browser Worker host through the `/core` sub-path - either would bundle a module-level Node
specifier straight into a host that cannot resolve it.

```ts
export declare class ProjectRootRegistry {
    private static readonly SLOT;
    /** Called by an application once it knows its root; every peer lookup that follows resolves against it. */
    static set(opts: {
        projectRoot: string;
    }): void;
    /** The shared root, or `undefined` until an application sets it - never a `process.cwd()` fallback here, so a host with no `process` never needs one. */
    static getShared(): string | undefined;
}
```

Source: `packages/helpers/src/registries/project-root.registry.ts`

## `QueryString`

*class*

Builds a query string without a node builtin, so the network layer stays browser-safe.

```ts
export declare class QueryString {
    /**
     * `node:querystring`'s `stringify`, written out so nothing on the HTTP path carries a node builtin -
     * that one import is what kept the whole network layer out of a browser bundle.
     *
     * Not `new URLSearchParams(params).toString()`, which differs on four counts measured against the
     * original: an array becomes `a=1%2C2` instead of `a=1&a=2`, `undefined` and `null` become the
     * STRINGS "undefined" and "null", and a space encodes as `+` rather than `%20`. The first changes
     * what a server parses; the second is the same coercion that sends a header reading "undefined".
     *
     * Matches `node:querystring` (diffed across 22 shapes) except where this says otherwise: by default a
     * null or undefined pair is LEFT OUT (`nullish: 'skip'`; `'empty'` writes `a=`, what `node:querystring`
     * does), and an empty array writes nothing. `nested: 'json'` sends an object or an array as ONE JSON
     * parameter instead (an array does not repeat its key), so a filter object survives the trip. An
     * empty string is a value and is kept (`a=`).
     */
    static toQueryString(opts: {
        params: Record<string, unknown>;
    } & IQueryStringOptions): string;
}
```

Source: `packages/helpers/src/modules/network/url/query-string.ts`

## `QueryStringNestedModes`

*class*

What `IQueryStringOptions.nested` does with an object or an array value.

```ts
export declare class QueryStringNestedModes {
    static readonly DROP = "drop";
    static readonly JSON = "json";
}
```

Source: `packages/helpers/src/modules/network/url/query-string.constant.ts`

## `QueryStringNullishModes`

*class*

What `IQueryStringOptions.nullish` does with a nullish value.

```ts
export declare class QueryStringNullishModes {
    static readonly EMPTY = "empty";
    static readonly SKIP = "skip";
}
```

Source: `packages/helpers/src/modules/network/url/query-string.constant.ts`

## `QueryStringSeparators`

*class*

The punctuation of a query string, named so a reader sees the role rather than the character.

```ts
export declare class QueryStringSeparators {
    /** Between the path and the first pair. */
    static readonly START = "?";
    /** Between two pairs. */
    static readonly PAIR = "&";
    /** Between a name and its value. */
    static readonly ASSIGN = "=";
}
```

Source: `packages/helpers/src/modules/network/url/query-string.ts`

## `RequestBodyErrors`

*const*

The one definition of a body the runtime cannot parse; the kernel's `RequestErrors.BODY_MALFORMED` is this object.

```ts
export declare const RequestBodyErrors: {
    readonly BODY_MALFORMED: {
        readonly message: {
            readonly text: "Malformed body payload";
            readonly code: "core.request.body_malformed";
        };
        readonly statusCode: 400;
        readonly category: "validation";
    };
    readonly TOO_MANY_FILES: {
        readonly message: {
            readonly text: "Too many files in one request";
            readonly code: "core.request.too_many_files";
        };
        readonly statusCode: 413;
        readonly category: "validation";
    };
};
```

Source: `packages/helpers/src/modules/request/request-reader.ts`

## `RequestIdGenerator`

*class*

The correlation id every IGNIS host stamps on a request, so a server, a browser Worker and the
page calling it cannot drift into different formats. A UUID version 4 - random, no clock to
correlate a caller by - drawn through {@link UuidHelper}.

Never `crypto.randomUUID()` on its own, which is `hono/request-id`'s default: browsers gate that
one API on a SECURE CONTEXT. Measured in Chrome - on `http://<lan-ip>` both the page and a Worker
report `crypto` present and `getRandomValues` working, while `randomUUID` and `subtle` are
`undefined` and the call throws `TypeError`. On `http://localhost` (a secure origin) all four are
there. So the gate follows the ORIGIN, not the worker: testing from a phone over the LAN is
enough to lose it. `UuidHelper.v4()` rebuilds the identical shape from `getRandomValues`, which
carries no such gate - a log pipeline cannot tell the two paths apart.

```ts
export declare class RequestIdGenerator extends BaseHelper {
    private readonly uuid;
    constructor(opts?: {
        scope?: string;
    });
    nextId(): string;
}
```

Source: `packages/helpers/src/modules/uid/request-id.ts`

## `RequestReader`

*class*

Reads request form bodies so that a malformed body is a 400.

```ts
export declare class RequestReader {
    /**
     * Reads a form body through the request's own cache, so every later reader gets the same
     * `FormData`. A body the runtime cannot parse is the caller's fault: it becomes a 400 here, where
     * the runtime's own error would be a 500 - Bun's carries only a code, Node's carries nothing.
     */
    static readForm(opts: {
        req: {
            formData: () => Promise<FormData>;
        };
    }): Promise<FormData>;
}
```

Source: `packages/helpers/src/modules/request/request-reader.ts`

## `Retry`

*class*

Retries a call with backoff (`run`), or until a result satisfies a condition (`until`). The helpers the two share are
module-private: nothing else reads them.

```ts
export declare class Retry {
    /** The pre-jitter delay for `attempt` (1-based, i.e. the delay AFTER attempt N failed), then jittered; it is never `NaN`. */
    static delayOf(opts: {
        attempt: number;
        backoff?: IRetryBackoffOptions;
    }): number;
    /** True when `error` is a per-attempt timeout raised by `run`. */
    static isTimeout(error: unknown): boolean;
    /** Retries `execution` with backoff, bounded by `maxAttempts`/`maxTotalMs`. JS cannot cancel a running promise - `signal` only stops between attempts/sleeps, so a timed-out execution keeps running unless it honors the signal itself. */
    static run<T>(opts: {
        signal?: AbortSignal;
        logger?: ILogger;
        operation: string;
        /** @default 3 */
        maxAttempts?: number;
        /** Total budget across attempts AND sleeps. Unlimited when omitted. */
        maxTotalMs?: number;
        /** Per-attempt race. No per-attempt timeout when omitted. */
        perAttemptTimeoutMs?: number;
        backoff?: IRetryBackoffOptions;
        execution: (context: {
            attempt: number;
            signal?: AbortSignal;
        }) => TValueOrPromise<T>;
        /** Return `false` to stop retrying and rethrow `context.error` immediately. */
        shouldRetry?: (context: IRetryContext) => TValueOrPromise<boolean>;
        /** The least wait before the next attempt, in milliseconds (a server's `Retry-After`); the backoff delay applies when it is longer. `undefined` leaves the backoff alone. */
        getDelayMs?: (context: IRetryContext) => number | undefined;
        /** Observability hook, awaited before the backoff sleep. */
        onRetry?: (context: IRetryContext & {
            nextDelayMs: number;
        }) => TValueOrPromise<void>;
    }): Promise<T>;
    /** Retries `execution` while `until(result)` returns false - for read-after-write staleness behind a replicated pool. Never worse than a single un-retried call: on exhaustion the LAST result is returned rather than an error, and a thrown error propagates immediately instead of being retried. Only wrap idempotent operations. */
    static until<T>(opts: {
        signal?: AbortSignal;
        logger?: ILogger;
        operation: string;
        /** @default 3 */
        maxAttempts?: number;
        /** Bounds when a NEW attempt may start; it never interrupts an attempt already in flight, so the first execution always runs to completion - a budget of 0 just means "no retries". */
        maxTotalMs?: number;
        backoff?: IRetryBackoffOptions;
        execution: (context: {
            attempt: number;
            signal?: AbortSignal;
        }) => TValueOrPromise<T>;
        /** Retry while this returns false. */
        until: (result: T) => boolean;
    }): Promise<T>;
}
```

Source: `packages/helpers/src/modules/retry/retry.ts`

## `RetryBackoffStrategies`

*class*

How the retry delay grows between attempts.

```ts
export declare class RetryBackoffStrategies extends ConstClass {
    static readonly FIXED = "fixed";
    static readonly LINEAR = "linear";
    static readonly EXPONENTIAL = "exponential";
    /** An explicit per-attempt cap schedule, e.g. [250, 1000, 4000]; the last entry repeats. */
    static readonly SCHEDULE = "schedule";
}
```

Source: `packages/helpers/src/modules/retry/common/constants.ts`

## `RetryJitterModes`

*class*

How randomness is applied to a computed retry delay.

```ts
export declare class RetryJitterModes extends ConstClass {
    /** The computed delay is used as-is. */
    static readonly NONE = "none";
    /** Uniform random in [0, delay) - decorrelates a thundering herd hardest. */
    static readonly FULL = "full";
    /** delay/2 + uniform random in [0, delay/2) - jittered but never less than half the delay. */
    static readonly EQUAL = "equal";
}
```

Source: `packages/helpers/src/modules/retry/common/constants.ts`

## `SlugHelper`

*class*

Vietnamese-aware slugging. See `D_STROKE_REPLACEMENTS` for why `đ` maps to `d` and not `dj`.

```ts
export declare class SlugHelper {
    static slugify(opts: {
        value: string;
    }): string;
}
```

Source: `packages/helpers/src/modules/slug/helper.ts`

## `SnowflakeConfig`

*class*

Snowflake bit layout: 48-bit timestamp (~8,919 years), 10-bit worker ID (max 1024 workers), 12-bit sequence (4096/ms/worker).

```ts
export declare class SnowflakeConfig {
    static readonly DEFAULT_EPOCH: bigint;
    static readonly TIMESTAMP_BITS: bigint;
    static readonly WORKER_ID_BITS: bigint;
    static readonly SEQUENCE_BITS: bigint;
    static readonly MAX_WORKER_ID: bigint;
    static readonly MAX_SEQUENCE: bigint;
    static readonly WORKER_ID_SHIFT: bigint;
    static readonly TIMESTAMP_SHIFT: bigint;
    static readonly MAX_CLOCK_BACKWARD_MS: bigint;
    static readonly MAX_TIMESTAMP_MS: bigint;
    static readonly WARNING_THRESHOLD_MS: bigint;
}
```

Source: `packages/helpers/src/modules/uid/helper.ts`

## `SnowflakeUidHelper`

*class*

Snowflake ID generator with Base62 encoding for distributed, time-sortable unique IDs.

```ts
export declare class SnowflakeUidHelper extends BaseHelper {
    private readonly workerId;
    private readonly epoch;
    private sequence;
    private lastTimestamp;
    constructor(opts?: IIdGeneratorOptions);
    /** Generate next unique ID as Base62 string. */
    nextId(): string;
    /** Generate next unique ID as raw Snowflake bigint. */
    nextSnowflake(): bigint;
    /** Encode a bigint to Base62 string. */
    encodeBase62(num: bigint): string;
    /** Decode a Base62 string to bigint. */
    decodeBase62(str: string): bigint;
    /** Extract timestamp from a Snowflake ID. */
    extractTimestamp(id: bigint): Date;
    /** Extract worker ID from a Snowflake ID. */
    extractWorkerId(id: bigint): number;
    /** Extract sequence from a Snowflake ID. */
    extractSequence(id: bigint): number;
    /** Parse a Base62 ID and extract its components. */
    parseId(base62Id: string): ISnowflakeParsedId;
    /** Get current worker ID. */
    getWorkerId(): number;
    private currentTimestamp;
    private waitForNextMs;
    private validateWorkerId;
    private validateEpoch;
    private checkExpiryWarning;
}
```

Source: `packages/helpers/src/modules/uid/helper.ts`

## `TBuildInfoRecord`

*type*

The stamp with every field resolved: what the generator writes and what the health reporter answers.

```ts
export type TBuildInfoRecord = Required<IBuildInfo>;
```

Source: `packages/helpers/src/registries/build-info.registry.ts`

## `TExecutionMode`

*type*

Union of the `ExecutionModes` values.

```ts
export type TExecutionMode = TConstValue<typeof ExecutionModes>;
```

Source: `packages/helpers/src/modules/execution/common/constants.ts`

## `TExecutionRunOptions`

*type*

What `Execution.run` takes: the parameters depend on `mode`.

```ts
export type TExecutionRunOptions<Result> = {
    mode: typeof ExecutionModes.SCOPED;
    reason?: never;
    values?: Partial<IExecutionValues>;
    userId?: string | number | bigint;
    /** Start from nothing: no request, user or values of the caller. For a listener of your own. */
    isRoot?: boolean;
    task: () => Result;
} | {
    mode: typeof ExecutionModes.SYSTEM;
    values?: never;
    isRoot?: never;
    /** A fixed sentence that names the work, for the log. A blank one is refused. */
    reason: string;
    userId?: string | number | bigint;
    task: () => Result;
};
```

Source: `packages/helpers/src/modules/execution/common/types.ts`

## `TFetcherLogger`

*type*

What a fetcher calls on the logger it is handed, so a host logger with only these two (a browser app's) is accepted as is.

```ts
export type TFetcherLogger = Pick<ILogger, 'debug' | 'info'>;
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/base-fetcher.ts`

## `TFetcherResponse`

*type*

What a fetcher of this variant answers: a `Response` for `'native'`, an `AxiosResponse` for `'axios'`.

```ts
export type TFetcherResponse<T extends TFetcherVariant> = T extends 'native' ? Response : AxiosResponse<unknown>;
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/common/types.ts`

## `TFetcherWorker`

*type*

The client a fetcher of this variant wraps (`getWorker()`): `fetch` or an axios instance.

```ts
export type TFetcherWorker<T extends TFetcherVariant> = T extends 'axios' ? AxiosInstance : typeof fetch;
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/common/types.ts`

## `THttpHeaders`

*type*

A header map as a call or a default writes it: a `Headers`, `[name, value]` pairs or a record. In a record a `null` or `undefined` value removes that header (a default included); a number is sent as text.

```ts
export type THttpHeaders = Headers | Array<[string, string]> | Record<string, TNullable<string | number>>;
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/common/types.ts`

## `Timing`

*class*

Timing on `performance.now()`: the clock in seconds and a measured task runner.

```ts
export declare class Timing {
    /** Seconds on the clock of `performance.now()`, to nine decimals: for measuring, not for dates. A worker thread has its own. */
    static seconds(): number;
    static measure<R>(opts: {
        logger?: ILogger;
        level?: string;
        description?: string;
        args?: unknown;
        scope: string;
        task: () => R | Promise<R>;
    }): Promise<R>;
}
```

Source: `packages/helpers/src/modules/timing/timing.ts`

## `TLogLevel`

*type*

One of the `LogLevels` values.

```ts
export type TLogLevel = TConstValue<typeof LogLevels>;
```

Source: `packages/helpers/src/modules/logger/common/types.ts`

## `TNativeFetchSender`

*type*

What sends a request when the fetcher is given one: the part of `fetch` it uses.

```ts
export type TNativeFetchSender = (url: string, init: RequestInit) => Promise<Response>;
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts`

## `TNativeRequestInit`

*type*

`RequestInit` as a fetcher takes it for the settings the pipeline does not own (`credentials`, `mode`, `cache`, ...).

```ts
export type TNativeRequestInit = Omit<RequestInit, TOwnedInitFields>;

/** The fields of `RequestInit` a call or a fetcher cannot set because the pipeline owns them. */
type TOwnedInitFields = 'body' | 'headers' | 'method' | 'signal' | 'redirect';
```

Source: `packages/helpers/src/modules/network/http-request/fetcher/native-fetcher.ts`

## `TNodePredicate`

*type*

Decides whether `node` at `depth` (root is depth 0) matches some condition.

```ts
export type TNodePredicate<T> = (node: ITreeNode<T>, depth: number) => boolean;
```

Source: `packages/helpers/src/modules/tree/common/types.ts`

## `Toggle`

*class*

Reads the `{ use }` switches a component or controller option is written with.

```ts
export declare class Toggle {
    /**
     * Whether a toggle is on: only `{ use: true }`; an absent one is off. Throws, with status 500, on anything but a plain
     * object with its own boolean `use`: a truthy string from a config file must never switch a feature on, nor a refused
     * one switch TLS off.
     *
     * @param opts.name - The option the toggle was written at, for the error message.
     */
    static isUsed<Options extends object>(toggle: TToggle<Options> | undefined, opts?: {
        name: string;
    }): toggle is Extract<TToggle<Options>, {
        use: true;
    }>;
    /** The options of a toggle that is on, without `use`; `undefined` when it is off or absent. Throws where `isUsed` does. */
    static pick<Options extends object>(toggle: TToggle<Options> | undefined, opts?: {
        name: string;
    }): Omit<Extract<TToggle<Options>, {
        use: true;
    }>, 'use'> | undefined;
}
```

Source: `packages/helpers/src/modules/parser/toggle.ts`

## `TokenUidHelper`

*class*

Secret tokens: random bytes from the platform CSPRNG, written as base62 (the default), hex or
base64url, optionally prefixed. Use it for a secret - a verification link, an API key, a session id, a password reset.

- STORE A HASH, not the token. A database leak then leaks nothing a caller can replay.
- COMPARE IN CONSTANT TIME with `Hash.equals` (`crypto/algorithms/hash.algorithm.ts`), never `===`.
- Use `OpaqueUidHelper` for a short id a human reads, and `NumericUidHelper` for a code a human types.

`bytes` is the entropy, not the text length: the constructor refuses anything under
{@link MIN_TOKEN_BYTES} (128 bits). The finished string is `prefix + delimiter + body`. A base62
body is `ceil(bytes * 8 / log2(62))` characters (32 bytes is 43), a hex body `bytes * 2`, a
base64url body `ceil(bytes * 4 / 3)`.

`checksum: true` appends a CRC-32 of the body, so `isWellFormed` can reject a mistyped token before
any lookup. Enable it for a long-lived key a person copies, not for a one-shot link.

The prefix and delimiter follow `OpaqueUidHelper`'s rules, with no `caseForm`: a token's case is
its encoding's. A delimiter must sit outside the encoding's characters. `_` and `-` work with
base62 and hex; base64url holds both, so it takes only a delimiter such as `.`.

```ts
export declare class TokenUidHelper extends BaseHelper {
    private readonly bytes;
    private readonly encoding;
    private readonly prefix;
    private readonly delimiter;
    private readonly checksum;
    constructor(opts?: ITokenUidOptions);
    /** `prefix` replaces the configured value for this call and turns the prefix on for it; the delimiter follows its own switch. */
    nextId(opts?: INextTokenUidOptions): string;
    /**
     * A FORMAT filter, nothing more: does `opts.key` have the configured prefix and delimiter, the body
     * length and alphabet of the configured `bytes` and `encoding`, and (when enabled) a matching
     * checksum. Returns `false` on anything else, never throws, including for a value that is not a
     * string.
     *
     * It is NOT authentication. CRC-32 is public and forgeable, so anyone can build a token that passes.
     * A well-formed token still has to be looked up by its HASH and compared in constant time with
     * `Hash.equals`. Use this to refuse a mistyped or truncated token before spending a lookup on it.
     *
     * The head checked is the CONFIGURED prefix and delimiter (none when the instance has no prefix); a
     * token minted with a per-call prefix is checked by an instance configured with that prefix.
     */
    isWellFormed(opts: {
        key: string;
    }): boolean;
    private bodyLength;
    private checksumLength;
    /** The suffix for `body`: empty when the checksum is off, otherwise the CRC-32 of the body in the token's own alphabet, left-padded to a fixed width. */
    private checksumOf;
    private static alphabetOf;
    private randomBody;
    /** Hand-written, not `Buffer`: this module ships to a browser, where `Buffer` does not exist. */
    private static encode;
}
```

Source: `packages/helpers/src/modules/uid/token.ts`

## `TOnVisit`

*type*

Called once per visited node during a synchronous walk, with its BFS depth from the root.

```ts
export type TOnVisit<T> = (node: ITreeNode<T>, depth: number) => void;
```

Source: `packages/helpers/src/modules/tree/common/types.ts`

## `TOnVisitAsync`

*type*

Async counterpart of {@link TOnVisit} - awaited before the walk enqueues the node's children.

```ts
export type TOnVisitAsync<T> = (node: ITreeNode<T>, depth: number) => TValueOrPromise<void>;
```

Source: `packages/helpers/src/modules/tree/common/types.ts`

## `TQueryStringNestedMode`

*type*

One of `QueryStringNestedModes`.

```ts
export type TQueryStringNestedMode = TConstValue<typeof QueryStringNestedModes>;
```

Source: `packages/helpers/src/modules/network/url/query-string.constant.ts`

## `TQueryStringNullishMode`

*type*

One of `QueryStringNullishModes`.

```ts
export type TQueryStringNullishMode = TConstValue<typeof QueryStringNullishModes>;
```

Source: `packages/helpers/src/modules/network/url/query-string.constant.ts`

## `TreeBuilder`

*class*

Static members call each other through the class name (`TreeBuilder.xxx`), never `this` - a
detached static method loses its `this` binding.

```ts
export declare class TreeBuilder extends BaseHelper {
    /**
     * Always async, even if `getChildren` returns a plain array, since real fetchers hit a
     * repository. De-duplicates by `getKey` rather than tracking depth - see
     * {@link IBuildOptions.getKey} for why a repeated key skips silently instead of throwing.
     */
    static build<T>(opts: IBuildOptions<T>): Promise<ITreeNode<T>>;
    static leaves<T>(opts: {
        root: ITreeNode<T>;
        includePath: true;
    }): INodeWithPath<T>[];
    static leaves<T>(opts: {
        root: ITreeNode<T>;
        includePath?: false;
    }): ITreeNode<T>[];
    static nonLeaves<T>(opts: {
        root: ITreeNode<T>;
        includePath: true;
    }): INodeWithPath<T>[];
    static nonLeaves<T>(opts: {
        root: ITreeNode<T>;
        includePath?: false;
    }): ITreeNode<T>[];
    private static collect;
    /** Renders an ASCII tree, root on the first line, `├──`/`└──` branches below - useful for debug logs, not for parsing. */
    static print<T>(opts: IPrintOptions<T>): string;
}
```

Source: `packages/helpers/src/modules/tree/builder.ts`

## `TreeWalker`

*class*

Static members call each other through the class name (`TreeWalker.xxx`), never `this` - a
detached static method loses its `this` binding.

```ts
export declare class TreeWalker extends BaseHelper {
    /** `shouldPrune(node, depth)` returning true still calls `onVisit` for that node - only its children are skipped. */
    static walk<T>(opts: IWalkOptions<T>): void;
    /** Async counterpart of {@link TreeWalker.walk} - kept separate since `void` and `Promise<void>` can't share one signature. */
    static walkAsync<T>(opts: IWalkAsyncOptions<T>): Promise<void>;
    /** Longest root-to-leaf path, in edges. A lone root (no children) has height 0. */
    static height<T>(opts: {
        root: ITreeNode<T>;
    }): number;
    /** Like {@link TreeWalker.height}, but only nodes matching `predicate` count toward the maximum. Returns 0 when nothing matches. */
    static heightWhere<T>(opts: IHeightWhereOptions<T>): number;
    /** Total node count, root included. */
    static count<T>(opts: {
        root: ITreeNode<T>;
    }): number;
}
```

Source: `packages/helpers/src/modules/tree/walk.ts`

## `TRetryBackoffStrategy`

*type*

Union of the `RetryBackoffStrategies` values.

```ts
export type TRetryBackoffStrategy = TConstValue<typeof RetryBackoffStrategies>;
```

Source: `packages/helpers/src/modules/retry/common/constants.ts`

## `TRetryJitterMode`

*type*

Union of the `RetryJitterModes` values.

```ts
export type TRetryJitterMode = TConstValue<typeof RetryJitterModes>;
```

Source: `packages/helpers/src/modules/retry/common/constants.ts`

## `TTrustedOrigin`

*type*

An origin written the way `new URL(origin).origin` writes it: scheme, host and a non-default port, nothing else.

```ts
export type TTrustedOrigin = `${TConstValue<typeof UrlSchemes>}//${string}`;
```

Source: `packages/helpers/src/modules/network/url/safety/common/types.ts`

## `TUidCaseForm`

*type*

A value of {@link UidCaseForms}.

```ts
export type TUidCaseForm = TConstValue<typeof UidCaseForms>;
```

Source: `packages/helpers/src/modules/uid/common/constants.ts`

## `TUidTokenEncoding`

*type*

A value of {@link UidTokenEncodings}.

```ts
export type TUidTokenEncoding = TConstValue<typeof UidTokenEncodings>;
```

Source: `packages/helpers/src/modules/uid/common/constants.ts`

## `UidAlphabets`

*class*

Which characters an id may be built from. Every set here drops the pairs that collide in common
fonts - zero against capital O, one against capital I and lowercase L - so a human copying an id
off a screen cannot produce a different one.

```ts
export declare class UidAlphabets {
    /** Digits and both cases, nothing removed. Densest, and the only set here a human should not be asked to read. */
    static readonly BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    /** BASE62 minus `0`, `O`, `I`, `l`. 58 characters - the Bitcoin/Stripe-shaped alphabet. */
    static readonly BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    /** Crockford's base32: uppercase only, without `I`, `L`, `O` (ambiguous) and `U` (so no word can read as an obscenity). Case-insensitive by construction, which is what makes it safe in a CI column or a hostname. */
    static readonly CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    /** BASE58 without vowels, so no real word - and no accidental obscenity - can form. 50 characters. */
    static readonly NO_VOWEL = "123456789BCDFGHJKLMNPQRSTVWXYZbcdfghjkmnpqrstvwxyz";
}
```

Source: `packages/helpers/src/modules/uid/common/constants.ts`

## `UidCaseForms`

*class*

Whether an id mixes letter cases. Applied to the ALPHABET before sampling, never to the finished
string: folding the output would silently halve the entropy the caller thinks they asked for, and
would fold an excluded character back in - uppercasing a lowercase alphabet reintroduces `I` and
`O` that {@link UidAlphabets} took out.

```ts
export declare class UidCaseForms extends ConstClass {
    static readonly UPPER = "upper";
    static readonly LOWER = "lower";
    static readonly MIXED = "mixed";
}
```

Source: `packages/helpers/src/modules/uid/common/constants.ts`

## `UidTokenEncodings`

*class*

How a token is written as text.

```ts
export declare class UidTokenEncodings extends ConstClass {
    /**
     * `0-9 A-Z a-z`, each character equally likely ({@link UidAlphabets.BASE62}). 32 bytes of entropy is
     * 43 characters. The default: its alphabet holds no `_` or `-`, so a prefix delimiter and a URL both take it cleanly.
     */
    static readonly BASE62 = "base62";
    /** Lowercase `0-9 a-f`. 32 bytes is 64 characters. Safe anywhere text is, including a case-insensitive column. */
    static readonly HEX = "hex";
    /**
     * URL-safe base64 without padding: `A-Z a-z 0-9 - _`. 32 bytes is 43 characters. Kept for a token
     * whose format already is base64url (the mail verification token). It holds `-` and `_`, the
     * characters a delimiter is made of, so a prefix delimiter is refused unless it avoids both.
     */
    static readonly BASE64URL = "base64url";
}
```

Source: `packages/helpers/src/modules/uid/common/constants.ts`

## `UrlBuilder`

*class*

Building the url of a request from a base and path segments, so a segment cannot leave the base.

```ts
export declare class UrlBuilder {
    /** The origin of the page or Web Worker that runs this, or `undefined` on a server: the browser global `location` is not declared for a server build, so it is probed. */
    static readLocationOrigin(): string | undefined;
    /** The base is an absolute url or a path from the origin (`/api`), and carries no query or fragment. */
    static assertBase(opts: {
        baseUrl: string;
        scope: string;
    }): void;
    /** The request paths name a place under the base path, so none may be a dot segment, hide one, or carry a separator the URL parser would read differently from a server. */
    static assertPaths(opts: {
        paths: ReadonlyArray<string>;
        scope: string;
    }): void;
    /** `baseUrl` (no trailing slash) followed by each path with one leading slash: `('/api/', ['a', '/b'])` is `/api/a/b`. */
    static toText(opts: {
        baseUrl: string;
        paths: ReadonlyArray<string>;
    }): string;
    /**
     * A call url as sent: an absolute one stays as it is, a relative one is joined to `baseUrl` by `join`, with its refusals.
     * Only the path part is checked, as `join` checks a path: the query and the fragment pass as they were written. An empty
     * path is the base itself, and a `//host/x` is a path under the base, never another host.
     */
    static resolve(opts: {
        baseUrl: string;
        url: string;
        scope: string;
    }): string;
    /**
     * The url of a request: the base and the paths, checked. A path may not be a dot segment, hide one, or carry a backslash
     * or a control character; a relative base (`/api`) is resolved against `origin` (the page's, by default); and the result
     * must be on the base's origin and under its path.
     */
    static join(opts: {
        baseUrl: string;
        paths: ReadonlyArray<string>;
        scope: string;
        origin?: string;
    }): URL;
    /** The resolved URL, whatever built it, is on the base's origin and under its path: the check that holds when the text checks above miss a form. */
    static assertUnderBase(opts: {
        url: URL;
        baseUrl: string;
        origin?: string;
        scope: string;
    }): void;
}
```

Source: `packages/helpers/src/modules/network/url/url-builder.ts`

## `UrlFetchError`

*class*

The upstream answered, and the answer is not one a fetcher returns: a status `acceptStatus` refuses (a 4xx or 5xx
by default), or a redirect it was not allowed to follow (`maxRedirects: 0`, or a `Location` that is not a url).
`status` is the upstream's; `statusCode` (inherited) is the one this server answers with, and stays 400. `response` carries the first 64 KiB
of the body, still readable, and the socket is free.

```ts
export declare class UrlFetchError<R = Response> extends ApplicationError {
    /** How much of a refused answer's body stays readable on `response`. */
    static readonly MAX_BODY_BYTES: number;
    /** The status the upstream answered with. */
    readonly status: number;
    /** The url the caller asked for (the first hop, not a redirect's target). */
    readonly url: string;
    /** The upstream's headers. */
    readonly headers: Headers;
    /** The upstream's answer as the fetcher's client has it, with up to `MAX_BODY_BYTES` of its body readable. */
    readonly response?: R;
    /** The raw `Location` header of a redirect, as sent; unset for a non-redirect or when the header was missing. */
    readonly location?: string;
    constructor(opts: {
        message: string;
        status: number;
        url: string;
        headers?: Headers;
        response?: R;
        location?: string;
    });
    /** Whether `error` is a `UrlFetchError`: the shape a caller narrows on before it reads `status`. */
    static is(error: unknown): error is UrlFetchError<unknown>;
}
```

Source: `packages/helpers/src/modules/network/url/safety/common/errors.ts`
