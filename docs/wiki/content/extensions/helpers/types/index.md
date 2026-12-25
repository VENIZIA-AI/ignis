---
title: Types
description: Shared utility types, lazy-value resolvers, const classes, and protocol constants from @venizia/ignis-helpers
difficulty: beginner
---

# Types

Services, controllers, and helpers all need nullable types, sync-or-async callbacks, lazy options, and protocol constants. **Where do those shared primitives live so packages never drift into incompatible local aliases?**

Think of `@venizia/ignis-helpers` common exports as the stack's shared dictionary: import them from `@venizia/ignis-helpers` or `@venizia/ignis-helpers/common`. This page introduces the daily patterns; see the [Full reference](/extensions/helpers/types/reference) for every exported type, resolver, and constant table (`GRPC`, `MIMETypes`, `DurationUnits`, `Redact`, and full `HTTP` tables).

## Lazy values with `Resolver`

`TValueOrResolver<T>` and `TValueOrAsyncResolver<T>` let options accept an eager value or a lazy function, resolved by `Resolver.resolveValue` or `Resolver.resolveValueAsync`:

```typescript
import {
  AppEnvs,
  Resolver,
  type TValueOrAsyncResolver,
  type TValueOrResolver,
} from '@venizia/ignis-helpers';

function readTimeout(opts: { timeout: TValueOrResolver<number> }): number {
  return Resolver.resolveValue({ value: opts.timeout });
}

readTimeout({ timeout: 5_000 });
readTimeout({
  timeout: () => {
    return 5_000;
  },
});

const hostOption: TValueOrAsyncResolver<{ host: string }> = async () => {
  return { host: AppEnvs.getRequired('APP_ENV_DB_HOST') };
};
const config = await Resolver.resolveValueAsync({ value: hostOption });
```

`Resolver.isClass(target)` detects ES class constructors from source syntax (requires ES2020+ output) so `Resolver` returns class references untouched instead of calling them. Use `ClassResolver.resolveClass({ ref })` when a reference can also be a string binding key.

## Const classes and `TConstValue`

Extend `ConstClass` for runtime `.values()` and `.isValid(value)` narrowing, and derive the union type with `TConstValue<typeof X>`:

```typescript
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers';
import { Statuses } from '@venizia/ignis-kernel/statuses';

class OrderStatuses extends ConstClass {
  static readonly DRAFT = Statuses.DRAFT;
  static readonly COMPLETED = Statuses.COMPLETED;
}

type TOrderStatus = TConstValue<typeof OrderStatuses>; // '001_DRAFT' | '303_COMPLETED'
OrderStatuses.values(); // readonly ['001_DRAFT', '303_COMPLETED']
```

> [!WARNING]
> TConstValue reads only string or number static fields directly on a class. `HTTP` is a module namespace with nested groups (`HTTP.Headers`, `HTTP.Methods`, `HTTP.ResultCodes`), so `TConstValue<typeof HTTP>` resolves to `never`. Use `THTTPMethod`, `THTTPProtocol`, and `THTTPResultCode` instead.

## Everyday types and constants

```typescript
import { HTTP, RuntimeModules } from '@venizia/ignis-helpers';

const contentType = HTTP.Headers.CONTENT_TYPE; // 'content-type'
const jsonType = HTTP.HeaderValues.APPLICATION_JSON; // 'application/json'
const notFound = HTTP.ResultCodes.RS_4.NotFound; // 404

if (RuntimeModules.isBun()) {
  // Bun-specific path
}
```

| Export | What it solves |
|---|---|
| `TNullable<T>` | Explicit `T \| undefined \| null` |
| `TValueOrPromise<T>` | Sync-or-async return type (`T \| Promise<T>`) |
| `TMixinTarget<T>` | Constrains a mixin base class while preserving `T` |
| `TPrettify<T>` | Flattens intersections (`A & B`) for readable hovers |
| `RuntimeModules` | `detect()` returns `'bun'` on Bun (`undefined` elsewhere); `isBun()` returns boolean |
| `HTTP` | Tree-shakeable namespace for `Headers`, `CorsHeaders`, `HeaderValues`, `Methods`, `Protocols`, `ResultCodes` |

## See also

- [Full reference](/extensions/helpers/types/reference) - every exported type, resolver, and constant table
- [Dependency Injection](/guides/core-concepts/dependency-injection) - `TInjectionGetter` and `ClassResolver` in context
- [Helpers Overview](/extensions/helpers/) - all available helpers
