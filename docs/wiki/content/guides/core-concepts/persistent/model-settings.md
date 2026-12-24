---
title: Model Settings
description: Configure hidden columns, stamped fields, default filters, page limits, authorization subjects, and fail-closed row access scopes on IGNIS models.
difficulty: intermediate
---

# Model Settings

**How do you enforce hidden columns, soft-delete filters, page limits, and multi-tenant isolation on every query automatically?** Declare them once in `@model({ settings })`, so every repository call and generated controller applies them without repeating checks.

Think of `@model({ settings })` as locking rules into the vault door itself instead of asking every clerk to check IDs by hand. Without model settings, one forgotten `where` clause leaks another tenant's rows or exposes a secret column.

## Setup used in examples

The examples below share one multi-merchant `Product` table and a request-context helper reading the authenticated user from `RequestContextRegistry` (which `BaseApplication` binds to every request's [execution frame](/references/utilities/promise#frames)):

```ts
// src/models/product.table.ts
import { PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { boolean, integer, pgTable, text } from 'drizzle-orm/pg-core';

export const productTable = pgTable('Product', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  merchantId: text('merchant_id').notNull(),
  name: text('name').notNull(),
  costPrice: integer('cost_price').notNull(),
  isDeleted: boolean('is_deleted').notNull().default(false),
});
```

```ts
// src/utilities/merchant.ts
import { Authentication, RequestContextRegistry } from '@venizia/ignis';

const currentUser = () => {
  return RequestContextRegistry.resolve()?.get(Authentication.CURRENT_USER);
};

export const currentMerchantId = (): string | undefined => {
  const merchantId = currentUser()?.merchantId;
  return typeof merchantId === 'string' ? merchantId : undefined;
};

export const currentMerchantIds = (): string[] => {
  const raw = currentUser()?.merchantIds;
  return Array.isArray(raw)
    ? raw.filter((item): item is string => {
        return typeof item === 'string';
      })
    : [];
};

export const isPlatformAdmin = (): boolean => {
  return currentUser()?.isPlatformAdmin === true;
};
```

```ts
// src/models/product.model.ts
import { model, ScopeWriteGuards } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { currentMerchantId } from '#src/utilities/merchant';
import { productTable } from './product.table';

@model({
  settings: {
    properties: { hidden: ['costPrice'] },
    query: {
      filter: { where: { isDeleted: false } },
      limit: { default: 20, max: 200 },
    },
    access: {
      resolve: () => {
        const merchantId = currentMerchantId();
        return merchantId ? { merchantId } : null;
      },
      columns: ['merchantId'],
      write: { mode: ScopeWriteGuards.ASSIGN },
    },
    authorize: { principal: 'Product' },
  },
})
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}
```

For the full `@model` options table and defaults, see [Decorators and Entities](/references/base/models-reference/decorators-and-entities#options).

## Properties, query, and authorization

- **`properties.hidden`**: excluded at the SQL level (`SELECT`, `RETURNING`, and nested `include` rows). Generated CRUD and search controllers reject request filters naming a hidden field - in `where` (at any `and`/`or` depth, including JSON paths), `order`, or `include.scope` - with `400`, using the same error as an unknown column and honoring query read order so probing cannot tell hidden from missing. Hidden fields do **not** block writes (`create`/`update` still store them), server-side repository calls can still filter or sort on them, and direct Drizzle connector queries bypass hiding completely. See [Hidden Properties](/references/base/models-reference/hidden-properties).
- **`properties.stamped`**: defaults to `createdBy`, `modifiedBy`, `createdAt`, `modifiedAt`, and `deletedAt`, which generated CRUD create and update bodies omit so clients cannot forge them. Pass `stamped: []` to keep every column writable.
- **`query.filter`**: ANDs its `where` into `find`, `findOne`, `findById`, `count`, `updateById`, `updateBy`, and `deleteBy` (not `create`). Bypass with `options: { shouldSkipDefaultFilter: true }`.
- **`query.limit`**: sets `default` (`10`) and `max` (`1000`); both must be positive integers or `@model` throws at boot. See [Pagination](/references/base/filter-system/fields-order-pagination).
- **`authorize.principal`**: sets `Model.AUTHORIZATION_SUBJECT` (see [Authorization settings](./models#authorization-settings)). `authorize` checks route permission ("may this role update products?"), while `access` scopes rows ("which products?"). `CRUDControllerFactory.build` refuses to boot if a listed write route inherits a read-only `authorize`.

> [!WARNING] A default filter is convenience, not security
> Any code calling the repository can pass `shouldSkipDefaultFilter: true` to drop `query.filter`. Use `access` for rules that must hold for every caller: `shouldSkipDefaultFilter` never lifts `access`.

## Access {#_4-access}

`access` enforces row-level isolation on relational repositories (PostgreSQL, PGlite, SQLite). It is ANDed into every read, write, `restore`, and `include` relation. Search-backed models (Typesense, Meilisearch) refuse to boot with `access`; scope search controllers with their `scope` option instead.

### resolve

`resolve({ operation, scope })` runs on every query and returns the caller's row scope. `operation` is the repository action (`ScopeOperations.READ`, `CREATE`, `UPDATE`, or `DELETE`), and `scope` is the current execution frame (`undefined` outside a frame). A `SYSTEM` frame never calls `resolve`.

| `resolve()` returns | Effect |
|---|---|
| Scope `where` (e.g. `{ merchantId: 'm-1' }`) | ANDed into the query |
| `ScopeFilters.UNRESTRICTED` | Runs unscoped for this call only |
| `null` or `undefined` | Follows `onMissing` (default `'deny'`: reads return 0 rows, writes throw `403`) |
| Unusable value | Treated as `null` (fails closed) |

Unusable values include `false`, `0`, `''`, an array, `{}`, an object containing an `undefined` value (`{ merchantId: undefined }`), or an empty `and`. An empty `or` matches zero rows. `ScopeFilters.UNRESTRICTED` is a symbol, so request input can never forge it, and a missing `return` yields `undefined` (denied), never `UNRESTRICTED`:

```ts
// src/models/product.model.ts (with platform admin bypass)
import { model, ScopeFilters } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { currentMerchantId, isPlatformAdmin } from '#src/utilities/merchant';
import { productTable } from './product.table';

@model({
  settings: {
    access: {
      resolve: () => {
        if (isPlatformAdmin()) {
          return ScopeFilters.UNRESTRICTED;
        }

        const merchantId = currentMerchantId();
        return merchantId ? { merchantId } : null;
      },
    },
  },
})
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}
```

**`onMissing`** defaults to `ScopeFilterMissingBehaviors.DENY` (`'deny'`). Keep `'deny'`: `ScopeFilterMissingBehaviors.ALLOW` (`'allow'`) unscopes the entire model whenever `resolve()` returns nothing. Use `ScopeFilters.UNRESTRICTED` or an execution frame for legitimate cross-tenant work instead.

#### `resolve` is synchronous

Repositories build filters synchronously (including nested `include` scopes), so `resolve` cannot `await`. Pre-load async facts once per request in route `middleware`, store them on Hono context, and read them synchronously in `resolve`:

```ts
// src/middlewares/enrollments.middleware.ts
import { Authentication, useRequestContext } from '@venizia/ignis';
import type { MiddlewareHandler } from 'hono';
import type { EnrollmentService } from '#src/services/enrollment.service';

export const ENROLLED_COURSE_IDS = 'app.enrolledCourseIds';

declare module 'hono' {
  interface ContextVariableMap {
    [ENROLLED_COURSE_IDS]: string[];
  }
}

export const createLoadEnrollments = (opts: {
  enrollmentService: EnrollmentService;
}): MiddlewareHandler => {
  return async (context, next) => {
    const user = context.get(Authentication.CURRENT_USER);
    const courseIds = user
      ? await opts.enrollmentService.courseIdsOf({ userId: String(user.userId) })
      : [];

    context.set(ENROLLED_COURSE_IDS, courseIds);
    await next();
  };
};

export const currentEnrolledCourseIds = (): string[] => {
  return useRequestContext()?.get(ENROLLED_COURSE_IDS) ?? [];
};
```

> [!WARNING] Attach the middleware on the route config, never app.use()
> Route `middleware` runs after `authenticate` and `authorize`. Registering it with `app.use()` runs before authentication, so `Authentication.CURRENT_USER` is unset and every caller silently gets `[]`.

### Read wider than you write

When a caller may read more rows than they may modify (for example, an order visible to both merchant and counterpart merchant, but editable only by the owning merchant), branch on `operation` with the wide scope on `ScopeOperations.READ` and the narrow scope in `default`:

```ts
// src/models/order.model.ts
import { model, ScopeOperations } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { currentMerchantId } from '#src/utilities/merchant';
import { orderTable } from './order.table';

@model({
  settings: {
    access: {
      resolve: ({ operation }) => {
        const merchantId = currentMerchantId();
        if (!merchantId) {
          return null;
        }

        switch (operation) {
          case ScopeOperations.READ: {
            return { or: [{ merchantId }, { counterpartMerchantId: merchantId }] };
          }

          default: {
            return { merchantId };
          }
        }
      },
    },
  },
})
export class Order extends ModelFactory.defineEntity({ table: orderTable }) {}
```

Putting the narrow scope in `default` ensures any operation added later fails narrow. Returning a multi-column `or` for a write operation is refused as unverifiable.

| Repository call | `operation` |
|---|---|
| `find`, `findOne`, `findById`, `count`, `existsWith`, `findEvery`, `include`, locked reads | `ScopeOperations.READ` |
| `create`, `createAll`, `upsert` (insert branch) | `ScopeOperations.CREATE` |
| `updateById`, `updateBy`, `updateEach`, `restoreById`, `restoreBy`, `upsert` (conflict branch) | `ScopeOperations.UPDATE` |
| `deleteById`, `deleteBy` (including soft delete) | `ScopeOperations.DELETE` |

`ScopeOperations.WRITE` and `ScopeOperations.ALL` are groups (never passed as `operation`); check membership with `ScopeOperations.includes({ group, operation })`.

> [!WARNING] Soft delete and row locks under read/write split
> - A soft delete passes `DELETE`, not `UPDATE`. `SoftDeletableRepository` refuses `deletedAt` in update/upsert and generated CRUD bodies strip it, but another repository or custom route body can still write `deletedAt` under `UPDATE` scope - guard it in your service.
> - A locked read (`findOne` with `options.lock`) passes `READ`, so it can lock rows the caller may only read.

### Work with no user

Background jobs, crons, and scripts have no HTTP request. Wrap their work in `Execution.run` (`ExecutionModes.SCOPED` for one tenant, or `ExecutionModes.SYSTEM` with a `reason` to skip `resolve` and log the run):

```ts
// src/models/product.model.ts (with execution frame fallback for jobs)
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { currentMerchantId } from '#src/utilities/merchant';
import { productTable } from './product.table';

declare module '@venizia/ignis' {
  interface IExecutionValues {
    merchantId?: string;
  }
}

@model({
  settings: {
    access: {
      resolve: ({ scope }) => {
        const own = currentMerchantId();
        const named = scope?.values.merchantId;
        // Authenticated user comes first: frame values may narrow it, never replace it.
        const merchantId = own ? (named && named !== own ? undefined : own) : named;
        return merchantId ? { merchantId } : null;
      },
    },
  },
})
export class Product extends ModelFactory.defineEntity({ table: productTable }) {}
```

```ts
// src/jobs/catalog.jobs.ts
import { Execution, ExecutionModes } from '@venizia/ignis';
import type { ProductService } from '#src/services/product.service';

export const runRepriceJob = (opts: { productService: ProductService; merchantId: string }) => {
  return Execution.run({
    mode: ExecutionModes.SCOPED,
    values: { merchantId: opts.merchantId },
    task: () => {
      return opts.productService.reprice();
    },
  });
};

export const runCatalogRebuild = (opts: { productService: ProductService }) => {
  return Execution.run({
    mode: ExecutionModes.SYSTEM,
    reason: 'nightly catalog rebuild',
    task: () => {
      return opts.productService.rebuild();
    },
  });
};
```

Never copy `values` or `userId` from an untrusted request without verifying them first.

### Write mode

Because `create` has no `where` clause, the write guard checks every created row and every update payload naming a scope column against the resolved scope before SQL runs.

- **`ScopeWriteGuards.REJECT`** (`'reject'`, default): refuses writes outside the scope or missing a scope column on create.
- **`ScopeWriteGuards.ASSIGN`** (`'assign'`): fills an absent scope column on `create` for a single equality scope (`{ merchantId: 'm-1' }`); a present conflicting value is still refused.

With resolved scope `{ merchantId: 'm-1' }`:

| Write | `'reject'` | `'assign'` |
|---|---|---|
| `create({ merchantId: 'm-1' })` | Written | Written |
| `create({ merchantId: 'm-2' })` | Refused (`403`) | Refused (`403`) |
| `create({})` (missing `merchantId`) | Refused (`403`) | Written with `merchantId: 'm-1'` |
| `updateById(id, { merchantId: 'm-2' })` | Refused (`403`) | Refused (`403`) |
| `updateById(id, { name: 'Lamp' })` | Written | Written |
| `createAll([own, other])` | Refused, nothing written | Refused, nothing written |
| Under `ScopeFilters.UNRESTRICTED` or `SYSTEM` frame | Written as given | Written as given, nothing stamped |

The guard verifies equality, `eq`, `in`/`inq`, arrays, `and` of those, and single-column `or`. Any other shape (multi-column `or`, ranges, `like`, `inSql`) is refused as unverifiable rather than skipped.

- **`write.sharedRows`** (default `false`): when `resolve` includes `{ merchantId: null }` so restricted callers can **read** platform-wide shared rows, `sharedRows: false` still refuses creating `null`/missing-owner rows (`403`) and strips the `null` branch from update, delete, soft-delete, and restore `where` clauses (count = `0`, shared rows untouched). Only set `true` when restricted callers may mutate shared rows visible to all tenants; otherwise let platform staff write via `ScopeFilters.UNRESTRICTED`. Unverifiable scopes are refused even with `sharedRows: true`.
- **`columns`**: declaring `access.columns: ['merchantId']` catches misspelled column names at boot and refuses any resolved scope constraining an unlisted column.
- **JSON column member** (`{ 'metadata.merchantId': 'm-1' }` or `'metadata[merchantId]'`): prefer an indexed column when possible. The write guard supports depth 1 only with a plain member name (no array index, no `__proto__`/`constructor`/`prototype`), and refuses non-object columns, sub-paths under the member, or mixing the whole column and a path in one update. Values compare as text while engines may not (SQLite does not match `'7'` with `7`), so match the stored value type.

### Scope a child through its parent

A child table with a foreign key to a scoped parent can inherit the parent's scope using `ScopeThrough.of` instead of duplicating the tenant column:

```ts
// src/models/variant.model.ts
import { model, ScopeThrough } from '@venizia/ignis';
import { ModelFactory, one } from '@venizia/ignis-connectors/postgres';
import { productTable } from './product.table';
import { variantTable } from './variant.table';

const VariantBase = ModelFactory.defineEntity({
  table: variantTable,
  relations: () => {
    return { product: one(productTable) };
  },
});

@model({
  settings: {
    access: { through: ScopeThrough.of({ entity: VariantBase, relation: 'product' }) },
  },
})
export class Variant extends VariantBase {}
```

`ScopeThrough.of` validates at compile time that `relation` is a `one` relation on `entity.relationDefinitions` (hand-written `BaseEntity` subclasses must declare `static readonly relationDefinitions` using a type alias, not an `interface`).

- **Replaces `resolve`**: do not combine `through` with `resolve`, `onMissing`, `columns`, or `write`.
- **Chain limits**: up to 5 hops, no cycles, single-column `one` foreign key, and every parent in the chain must declare `access`. Index the child's foreign key (boot logs a warning if unindexed).
- **Null foreign keys**: hidden under a restricting scope; visible under `ScopeFilters.UNRESTRICTED`.
- **Write checks**: creates and moves verify all referenced parent keys in one query inside the same transaction (`FOR SHARE` on PostgreSQL; `IMMEDIATE` transaction on SQLite - opening a deferred SQLite transaction weakens this). Missing parent, foreign parent, `null` FK, and absent FK all throw the same `403` (`core.repository.scope_write_denied`) so foreign parent existence never leaks. `createAll` is all-or-nothing. `ScopeFilters.UNRESTRICTED` skips the parent scope but still requires the parent row to exist (only `ExecutionModes.SYSTEM` skips the parent check). Point the FK at a unique parent column.
- **Operations and `sharedRows`**: the parent receives the child's `operation`, and the parent's `write.sharedRows` holds across all hops.

**When not to use `through`**: for hot lists sorted or counted under a very large tenant, copy the tenant column onto the child and scope it directly (keep it synced inside one transaction if a parent changes tenant). For ownership `resolve` cannot express (such as polymorphic `principalType`/`principalId`), check ownership via the parent's scoped repository inside a service and route all child access through that service.

### What the guard does not cover

- **Updates not naming the scope column** (`updateById(id, { name: 'Lamp' })`): already confined by the scoped `where`.
- **Direct Drizzle queries** on `repository.connector` and **search-backed models**: bypass `access` completely.
- **`RecursiveTreeSQL.walk`**: takes a Drizzle table, not a model, so it applies neither `query.filter` nor `access` - pass a scoped `filter` yourself.
- **Parent's `query.filter` on `through` children**: `through` enforces the parent's `access` scope, not its `query.filter` (a child of a soft-deleted parent remains visible unless scoped).
- **One model class per table**: `include` and `through` resolve models by their Drizzle table. Registering two unrelated `@model` classes on one table breaks that lookup and fails boot for models loaded before boot (models imported lazily after boot are not checked; a subclass overriding its parent is allowed).
- **Empty `where` on a scoped model**: `updateBy`, `deleteBy`, and `restoreBy` check the caller's `where` before `access` or `query.filter` joins it, so `{}` requires `options: { force: true }`. With `force: true`, only rows allowed by the caller's write scope are affected; `force` never widens `access`.

### Runtime and boot errors

- **Write denial (`403`)**: throws `ApplicationError` with code `RepositoryErrorCodes.SCOPE_WRITE_DENIED` (`core.repository.scope_write_denied`), naming entity and column, never values. On an empty-`where` bulk write with an unresolved scope under `onMissing: 'deny'`, this `403` fires before the `400` for missing `force`.
- **Boot validation (`ScopeFilter.assertSupported`)**: runs as the last boot step of `BaseApplication` (and `ApplicationBootAssertion.assert`), failing startup for search-backed models with `access`, hosts without an execution runner, invalid `write.mode` or `columns`, invalid `through` chains, and shared tables. **`WorkerApplication` does not run this step.** There, a search-backed model with `access` returns rows unscoped, and a relation to a table shared by two models applies no scope. Call `ScopeFilter.assertSupported({ logger: this.logger })` (from `@venizia/ignis-connectors`) in an `initialize()` override, after `super.initialize()`. If the check fails there, `listen()` rejects and every request is answered with the error. It also fails for a relational model with `access` when no execution runner is installed.

## See also

- [Models](./models)
- [Repositories](./repositories)
- [Decorators and Entities](/references/base/models-reference/decorators-and-entities)
