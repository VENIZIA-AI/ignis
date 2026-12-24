---
title: UID
description: ID generators - UUIDs, Snowflake IDs, short opaque IDs, cryptographic tokens, and numeric codes
difficulty: beginner
---

# UID

Database keys, customer invoice numbers, API keys, and email verification codes all look like "just IDs," yet picking the wrong generator either leaks creation timestamps to strangers or produces guessable credentials. **Which generator matches what an identifier must reveal and protect?**

Think of these five helpers as five everyday numbers: a warehouse barcode (`SnowflakeUIDHelper`), a coat-check ticket (`OpaqueUIDHelper`), a passport number (`UUIDHelper`), a vault key (`TokenUIDHelper`), and a 6-digit door PIN (`NumericUIDHelper`).

| Helper | Reveals | Pick it when |
|---|---|---|
| `UUIDHelper` | Version, and creation time for v7 | Standard UUID database key (`v7`), deterministic key (`v5`), or random public ID (`v4`) |
| `SnowflakeUIDHelper` | Timestamp, worker ID, sequence | Distributed numeric primary key where you control `workerId` per replica |
| `OpaqueUIDHelper` | Nothing | Short human-readable reference (invoice, order, ticket) |
| `TokenUIDHelper` | Nothing | **Secret** value - API key, verification link, session ID, password reset |
| `NumericUIDHelper` | Nothing | Short numeric code a human types (OTP, email code) |

**Security boundary:** Only `TokenUIDHelper` mints secrets. Never use `UUIDHelper`, `SnowflakeUIDHelper`, `OpaqueUIDHelper`, or `NumericUIDHelper` for authentication tokens or reset links.

All random helpers (`UUIDHelper`, `OpaqueUIDHelper`, `TokenUIDHelper`, `NumericUIDHelper`) draw from Web Crypto (`crypto.getRandomValues`, or `crypto.randomUUID` for v4 in secure contexts). They work on plain-HTTP origins and browser Workers, throw when Web Crypto is missing, and never fall back to `Math.random`.

## UUIDHelper

Import from `@venizia/ignis-helpers`, `@venizia/ignis-helpers/core`, or `@venizia/ignis-helpers/uuid`.

```typescript
import { UUIDHelper, UUIDNamespaces } from '@venizia/ignis-helpers/core';

const uuid = UUIDHelper.getInstance();

const recordId = uuid.v7(); // time-ordered database primary key
const publicId = uuid.v4(); // 122 random bits, no embedded clock
const idempotencyKey = uuid.v5({
  namespace: UUIDNamespaces.URL,
  name: 'orders/4711/refund',
});

UUIDHelper.isValid(recordId); // true (lowercase, version 1-8, RFC variant)
UUIDHelper.isValid('00000000-0000-0000-0000-000000000000'); // false (nil/max rejected)
uuid.inspect({ value: recordId }); // { version: 7, createdAt: Date }
```

| Method | Purpose | Key behavior |
|---|---|---|
| `v7()` | Database primary keys | Monotonic sequence shared across the JS realm; bursts past 2048-4096 IDs/ms borrow the next ms so `createdAt` can briefly lead the wall clock |
| `v4()` | Random public identifiers | 122 random bits, no clock; `RequestIdGenerator` delegates to `v4()` for request correlation IDs |
| `v5({ namespace, name })` | Deterministic keys | Synchronous `SHA-1(namespace + name)`. Built-in namespaces: `UUIDNamespaces.DNS`, `.URL`, `.OID`, `.X500`. Case-insensitive namespace (nil accepted); rejects invalid namespace (500) and lone UTF-16 surrogates in `name` (400) |

Two rules for `v5`:

- **Reproducible means public.** Anyone who knows `namespace` and `name` computes the exact same UUID. Never use `v5` as a secret.
- **Pair with a unique index.** `v5` gives a stable idempotency key, not exclusivity. Enforce uniqueness in the database and handle conflicts on insert. If you need a custom namespace, mint one UUID v4 once and pin it as a constant.

### Browser bundles and point-free calls

For small browser bundles, import `UUIDV4Generator` or `UUIDV7Generator` directly from `@venizia/ignis-helpers/uuid` so bundlers drop `v5`'s SHA-1 digest and error tables. Use `.generate()` in app code and `.create()` only when you need an isolated counter (such as tests).

`UUIDV4Generator.generate`, `UUIDV7Generator.generate`, and `uuid.v4` / `uuid.v7` ignore passed arguments and `this`, so you can pass them directly to callbacks like `Array.from({ length: 3 }, UUIDV7Generator.generate)`.

## SnowflakeUIDHelper

Packs a 70-bit ID: 48-bit millisecond timestamp (~8,919 years from `epoch`), 10-bit `workerId` (`0`-`1023`), and 12-bit per-millisecond `sequence` (`0`-`4095`, capping one worker at 4,096,000 IDs/s).

```typescript
import { AppEnvs, SnowflakeUIDHelper } from '@venizia/ignis-helpers';

const workerId = AppEnvs.getRequired('APP_ENV_WORKER_ID', {
  transform: (raw) => {
    return Number(raw);
  },
});

const generator = new SnowflakeUIDHelper({ workerId });

const id = generator.nextId(); // Base62 string, e.g. '9du1sJXO88'
const raw = generator.nextSnowflake(); // raw 70-bit bigint
const parsed = generator.parseId(id); // { raw, timestamp, workerId, sequence }
```

> [!WARNING]
> Default workerId is 199. Deploying multiple replicas without assigning a distinct `workerId` (`0`-`1023`) to each process causes duplicate IDs whenever two replicas mint in the same millisecond. Keep `epoch` identical across all replicas.

### `IIdGeneratorOptions`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `workerId` | `number` | `199` | Integer from `0` to `1023`; must be unique per replica |
| `epoch` | `bigint` | `BigInt(1735689600000)` (`2025-01-01T00:00:00Z`) | Positive Unix epoch in ms, must be in the past |

Key operational limits:

- **Sort order:** `nextSnowflake()` (`bigint`) is strictly time-ordered across the full 48-bit range. `nextId()` emits an **unpadded** Base62 string (`0-9A-Za-z`), which sorts chronologically only while IDs share the same string length. Across length boundaries (such as 10 to 11 characters in May 2031 under the default epoch), ASCII string sorting breaks.
- **Clock drift and overflow:** A sequence wrap busy-waits for the next millisecond. Backward clock drift up to `100` ms (`SnowflakeConfig.MAX_CLOCK_BACKWARD_MS`) busy-waits and logs a warning; larger drift throws 500 rather than risk duplicates. An expiry warning logs starting ~10 years before 48-bit overflow.
- **Decoding:** `decodeBase62` and `parseId` throw 400 on an empty string or any character outside `0-9A-Za-z`. Individual raw extractors: `extractTimestamp`, `extractWorkerId`, `extractSequence`, and `getWorkerId`.

## OpaqueUIDHelper

Generates fixed-length, unbiased random strings with optional prefix and delimiter. `length` counts the body only, excluding prefix and delimiter.

```typescript
import { OpaqueUIDHelper, Retry } from '@venizia/ignis-helpers';

const generator = new OpaqueUIDHelper({
  prefix: { enable: true, value: 'INV' },
  delimiter: { enable: true, value: '-' },
  length: 6,
});

// Insert and regenerate on unique-constraint conflict instead of checking first.
async function createInvoice(opts: {
  insert: (id: string) => Promise<{ id: string }>;
  isUniqueViolation: (error: unknown) => boolean;
}) {
  return Retry.run({
    operation: 'createInvoice',
    maxAttempts: 5,
    execution: () => {
      return opts.insert(generator.nextId());
    },
    shouldRetry: (context) => {
      return opts.isUniqueViolation(context.error);
    },
  });
}
```

> [!WARNING]
> Default length 6 has only 2^30 Crockford combinations. In one prefix space, a 1% collision chance arrives around 4,600 IDs and 50% around 38,000. Partition entity types with `prefix`, enforce a unique database index, and regenerate on conflict (or increase `length`).

### Constructor options (`IOpaqueUIDOptions`)

| Option | Type | Default | Meaning |
|---|---|---|---|
| `prefix` | `{ enable: boolean; value?: string }` | `{ enable: false }` | Leading tag; `value` is kept when disabled |
| `delimiter` | `{ enable: boolean; value?: string }` | `{ enable: false }` (`'_'` when enabled without `value`) | Separates prefix and body; requires enabled `prefix` |
| `length` | `number` | `6` | Body character count (positive integer) |
| `caseForm` | `'upper' \| 'lower' \| 'mixed'` (`UIDCaseForms`) | `'upper'` | Folds alphabet before sampling |
| `alphabet` | `string` | `UIDAlphabets.CROCKFORD` | Sampling characters (read resolved set via `getAlphabet()`) |
| `exclude` | `string` | `''` | Characters removed from `alphabet` |

Built-in `UIDAlphabets`: `CROCKFORD` (32 chars, uppercase, no `I L O U`), `BASE58` (58 chars, no `0 O I l`), `NO_VOWEL` (50 chars, `BASE58` minus vowels), `BASE62` (62 chars, machine-only).

### `nextId(opts?)` options (`INextOpaqueUIDOptions`)

| Option | Type | Default | Meaning |
|---|---|---|---|
| `prefix` | `string` | configured prefix | Per-call prefix override (empty string throws 500) |
| `isAvailable` | `(id: string) => TValueOrPromise<boolean>` | `undefined` | Return `true` to accept, `false` to redraw. A sync callback makes `nextId` return `string`; an async callback makes `nextId` return `Promise<string>` |
| `maxAttempts` | `number` | `10` | Max draws before throwing 500; throws 500 if set without `isAvailable` |

> [!WARNING]
> An async isAvailable check against a database does not prevent duplicates. Another concurrent request can claim the same ID between the check and the insert. Always back the column with a unique index and retry on unique violation.

**Refused configurations (throw 500):** `length < 1` or non-integer; enabled `prefix` with missing or empty `value`; enabling `delimiter` without `prefix` or with an empty `value`; a delimiter character present in `alphabet`; `prefix` disagreeing with `caseForm`; applying `'upper'` or `'lower'` to a two-case alphabet (`BASE58`, `NO_VOWEL`, `BASE62`); resolved alphabet smaller than `16` characters. `nextId()` also throws 500 if `maxAttempts` is passed without `isAvailable`.

## TokenUIDHelper

Generates cryptographic secrets from Web Crypto with optional prefix, delimiter, and CRC-32 checksum.

```typescript
import { TokenUIDHelper } from '@venizia/ignis-helpers/core';

const sessionTokens = new TokenUIDHelper(); // 32 bytes -> 43 base62 chars
sessionTokens.nextId();

const apiKeys = new TokenUIDHelper({
  prefix: { enable: true, value: 'sk' },
  delimiter: { enable: true },
  checksum: true,
});

const key = apiKeys.nextId(); // 'sk_<43 base62 body><6 base62 CRC-32>'
apiKeys.isWellFormed({ key }); // true
```

Three mandatory rules for tokens:

- **Store only a hash** in the database, never the raw token.
- **Compare in constant time** using `Hash.equals` from the Crypto helper, never `===`.
- **Treat `isWellFormed` as a pre-filter only.**

> [!WARNING]
> isWellFormed is a format filter, not authentication. CRC-32 is public and forgeable, so anyone can craft a string that passes `isWellFormed`. Always hash the token, look it up, and compare in constant time.

### Constructor options (`ITokenUIDOptions`)

| Option | Type | Default | Meaning |
|---|---|---|---|
| `bytes` | `number` | `32` | Random entropy in bytes; safe integer `>= 16` (128 bits) |
| `encoding` | `'base62' \| 'hex' \| 'base64url'` (`UIDTokenEncodings`) | `'base62'` | Output encoding (`32` bytes = `43` base62, `64` hex, or `43` base64url chars) |
| `prefix` | `{ enable: boolean; value?: string }` | `{ enable: false }` | Leading tag (no case-folding) |
| `delimiter` | `{ enable: boolean; value?: string }` | `{ enable: false }` (`'_'` when enabled without `value`) | Requires `prefix` and must not overlap `encoding` characters |
| `checksum` | `boolean` | `false` | Appends fixed-width CRC-32 of body (`6` base62 or `8` hex chars); refused with `base64url` |

`nextId({ prefix? })` supports a per-call non-empty prefix override. `isWellFormed({ key })` validates the **configured** prefix/delimiter (so a key minted with a per-call override fails on the original instance), body length, alphabet, and checksum (if enabled), returning `false` on any mismatch or non-string without throwing. With `base64url` (which contains `-` and `_`), choose a delimiter outside that set (such as `.`) and leave `checksum` off.

**Refused configurations (throw 500):** `bytes < 16` or non-safe-integer; non-boolean `checksum`; `checksum: true` with `base64url`; `delimiter` without `prefix`; `delimiter` overlapping the encoding alphabet.

## NumericUIDHelper

Generates uniformly distributed, zero-padded numeric codes for humans to type.

```typescript
import { NumericUIDHelper } from '@venizia/ignis-helpers/core';

new NumericUIDHelper().nextId(); // e.g. '627100'
new NumericUIDHelper({ length: 8 }).nextId(); // e.g. '22867114'
```

| Option | Type | Default | Meaning |
|---|---|---|---|
| `length` | `number` | `6` | Digit count (`1` to `14`, bounded by `10 ** length <= 2 ** 48`) |

Six digits gives only 1,000,000 possible codes. Always enforce an expiry window and a strict attempt limit when verifying numeric codes. Rejection sampling ensures every code in `[0, 10 ** length)` is equally likely.

## See also

- [Crypto Helper](/extensions/helpers/crypto/) - hashing secrets and `Hash.equals` constant-time comparison
- [Models](/guides/core-concepts/persistent/models) - primary keys in database schemas
- [Helpers Overview](/extensions/helpers/) - all available helpers
