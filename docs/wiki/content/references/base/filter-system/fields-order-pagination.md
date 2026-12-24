---
title: Fields, Ordering & Pagination
description: Control field selection, sorting, pagination, and Content-Range envelopes
difficulty: intermediate
---

# Fields, Ordering & Pagination

The `filter` object controls which columns come back, in what order, and how many rows, through `fields`, `order`, `limit`, and `skip`/`offset`.

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({
  filter: { fields: ['id', 'email'], order: ['createdAt DESC'], limit: 10 },
});
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `fields` | `ReadonlyArray<keyof T> \| Partial<Record<keyof T, boolean>>` | every visible column | Inclusion-only column selection; narrows the row type |
| `order` | `string[]` (`'column ASC\|DESC'`) | unspecified (no `ORDER BY`) | Sort columns; `ASC` if no direction is given |
| `limit` | `number` | `settings.query.limit.default ?? 10` | Top-level cap up to `settings.query.limit.max` (default `1000`); relation `scope.limit` has no ceiling |
| `skip` / `offset` | `number` | `0` | Rows to skip; `skip` wins if both are set |
| `options.shouldQueryRange` | `boolean` | `false` | Adds a `range` envelope (`start`, `end`, `total`) |

## Field selection

`fields` accepts an array (recommended) or an inclusion-only object:

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({
  filter: { where: { status: 'active' }, fields: ['id', 'email', 'name'], limit: 20 },
});

await userRepository.find({
  filter: { fields: { id: true, email: true, name: true }, limit: 20 },
});
```

> [!NOTE]
> The object format is inclusion-only. A key set to `false` is ignored, not excluded. A selection with no `true` entry (empty list, empty object, or only `false`) reads every visible column, so `{ name: false }` still returns `name`. To keep a property out of results, list it in [hidden properties](/references/base/models-reference/hidden-properties).

### The result type follows `fields`

A literal `fields` narrows the row returned by `find`, `findOne`, and `findById`:

```typescript
import { userRepository } from '#src/repositories';

const rows = await userRepository.find({ filter: { fields: ['id', 'email'], limit: 20 } });
// rows: Array<Pick<User, 'id' | 'email'>>

rows[0].email; // ok
rows[0].name; // error: 'name' was not selected
```

| Call | Row type |
|---|---|
| `fields: ['id', 'email']` or `{ id: true, email: true }` | `Pick<T, 'id' \| 'email'>`, plus optional (relation) keys |
| No `fields`, empty selection, or object with no `true` | Whole row `T` (hidden properties are never read) |
| Non-literal `fields` (`Array<keyof T>` variable) | Whole row `T` |
| `find<MyRow>(...)` | `MyRow`, regardless of `fields` |

Annotate a reusable field list with a literal tuple or `ReadonlyArray` union so it does not widen to `string[]`:

```typescript
import { userRepository } from '#src/repositories';

const LIST_FIELDS: ReadonlyArray<'id' | 'email'> = ['id', 'email'];
await userRepository.find({ filter: { fields: LIST_FIELDS, limit: 20 } });
```

`TRow<T, R, F>`, `TSelectedRow<T, F>`, and `TByIdFilter<T, F>` are exported from `@venizia/ignis-filter` for read wrappers.

### Hidden and virtual columns

- **Hidden columns:** Generated CRUD controllers run `RequestFilterGuard`, which rejects hidden fields in request `where`, `order`, and `include[].scope` with HTTP `400` `Column NOT FOUND` (JSON paths are checked by root column via `FilterKey.columnOf`). Direct repository calls bypass this guard.
- **Virtual columns:** Selectable in `fields`, but forbidden in `where` and `order` (throws HTTP `400`: `Virtual column '<key>' is read-only: it cannot be used in 'where'|'order'`).

## Ordering

When `order` is omitted or empty, no `ORDER BY` clause is emitted. Each entry is `'field'` or `'field DIRECTION'` (`ASC` or `DESC`, case-insensitive; defaults to `ASC`), split on ASCII whitespace only (a non-breaking space does not split tokens).

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({
  filter: { order: ['status ASC', 'createdAt DESC'], limit: 20 },
});
await userRepository.find({
  filter: { order: ['name'], limit: 20 }, // same as 'name ASC'
});
```

When `order` is non-empty, the schema has an `id` column, and no entry names `id`, the repository appends `id ASC` so pages over tied values never repeat or skip rows.

### `Sorts.parseEntry`

Every relational and search dialect parses each `order` entry with `Sorts.parseEntry({ entry })`, throwing HTTP `400` naming the entry in three cases:

| Case | Example entry | Thrown message contains |
|---|---|---|
| Empty field | `''` or `'   '` | `Order entry has no field` |
| Invalid direction | `'name sideways'` | `Invalid direction` |
| More than two tokens | `'name DESC NULLS LAST'` | `Too many tokens` |

Order by a nested JSON key with dot-path notation:

```typescript
import { userRepository } from '#src/repositories';

// Table: User, column: metadata jsonb
await userRepository.find({ filter: { order: ['metadata.priority DESC'], limit: 20 } });
// PostgreSQL: ORDER BY "User"."metadata" #> '{"priority"}' DESC
// SQLite:     ORDER BY json_extract("User"."metadata", '$."priority"') DESC
```

On PostgreSQL, JSONB sorts by type first, then value: `null < string < number < boolean < array < object` (arrays by element count then element-wise; objects by pair count then key-value order).

### Sorting by a joined column or a computed expression

`filter.order` only names columns or JSON paths on the model's own schema; `expressions` is not a key on `TFilter`. For repository code building `ORDER BY` clauses directly through `queryDialect.toOrderBy`, pass `expressions` mapping entry names to Drizzle columns or `sql` templates:

```typescript
import { groupTable, itemTable } from '#src/schemas';
import type { IRelationalDataSource } from '@venizia/ignis-connectors/relational';
import { sql } from 'drizzle-orm';

declare const dataSource: IRelationalDataSource;

const queryDialect = dataSource.getQueryDialect();

const orderBy = queryDialect.toOrderBy({
  tableName: 'item', // SQL table name, not a model name
  schema: itemTable,
  order: ['groupLabel ASC', 'displayName DESC'],
  expressions: {
    groupLabel: groupTable.label,
    displayName: sql`COALESCE(${itemTable.nickname}, ${itemTable.name})`,
  },
});
// ORDER BY "group"."label" asc, COALESCE("item"."nickname", "item"."name") desc, "item"."id" asc
```

Keys resolve in order: own key of `expressions` (`Object.hasOwn`, so `constructor` and `__proto__` are rejected), JSON path, then schema column. The `id ASC` tie-breaker still appends unless an entry names the `id` column (an expression keyed `id` does not count).

> [!WARNING] Never pass request input into expressions
> Build every `expressions` value from a Drizzle column or a `sql` template in server code, never `sql.raw` of request input. Every key in `expressions` is selectable by a caller's `order` entry with no per-key permission check, so never expose columns callers must not probe through sort order.

### Typed order entries (opt-in)

`TOrderEntry<T>` checks order entries at compile time while keeping `TFilter<T>.order` as `string[]`:

```typescript
import { productRepository } from '#src/repositories';
import type { TOrderEntry } from '@venizia/ignis-filter';

type Product = { id: number; name: string; metadata: unknown };

const order = ['name DESC', 'metadata.rank asc'] satisfies TOrderEntry<Product>[];

await productRepository.find({ filter: { order, limit: 20 } });

// @ts-expect-error 'nmae' is not a column.
const typo = ['nmae DESC'] satisfies TOrderEntry<Product>[];
```

> [!NOTE]
> `TOrderEntry<T>` validates the key, not the direction after a JSON path. `'metadata.rank sideways'` satisfies the type, while `Sorts.parseEntry` rejects it with HTTP `400` at runtime.

## Pagination

Combine `limit` and `skip` (or its alias `offset`) for page N:

```typescript
import { userRepository } from '#src/repositories';

const page = 3;
const pageSize = 20;

await userRepository.find({
  filter: { limit: pageSize, skip: (page - 1) * pageSize },
});
```

> [!TIP]
> Pass an explicit `limit` on every `find()` call. Omitting `limit` defaults to `settings.query.limit.default ?? 10` rows (not the full table), so an explicit value keeps page sizes clear and predictable.

### Default limit resolution

A query that omits `limit` resolves it in this order:

```
query.limit ?? settings.query.limit.default ?? DEFAULT_LIMIT (10)
```

| Source | Meaning |
|---|---|
| `query.limit` | Explicit `limit` in the caller's filter (always wins) |
| `settings.query.limit.default` | Per-model positive integer on `@model` (validated at decoration time) |
| `DEFAULT_LIMIT` | Global fallback (`10`) |

This resolution applies to top-level `find()` and to every included to-many relation (using the related model's own `settings.query.limit.default ?? 10`).

```typescript
import { countryRepository } from '#src/repositories';
import { countryTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { limit: { default: 200 } } },
})
export class Country extends ModelFactory.defineEntity({ table: countryTable }) {}

await countryRepository.find({ filter: {} }); // LIMIT 200
await countryRepository.find({ filter: { limit: 10 } }); // LIMIT 10 (explicit wins)
```

> [!NOTE]
> `settings.query.limit.default` is independent of `settings.query.filter`. Passing `shouldSkipDefaultFilter: true` drops `settings.query.filter` (including any `limit` inside it), but never drops `settings.query.limit.default`.

### Limit ceiling (`settings.query.limit.max`) {#limit-ceiling-maxlimit}

Before running SQL, the repository checks an explicit top-level `limit` against `settings.query.limit.max`, falling back to `DEFAULT_MAX_LIMIT` (`1000`):

| Caller's top-level `limit` | Result |
|---|---|
| Omitted | Filled from `settings.query.limit.default ?? 10`; ceiling check does not run |
| `0` or positive integer `<= max` | Used as given |
| Above `max` | Throws before SQL, naming requested and maximum values |
| Negative or non-integer | Throws (a negative value would drop Drizzle's `LIMIT` clause) |

```typescript
import { reportRepository, userRepository } from '#src/repositories';
import { reportTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { limit: { max: 5000 } } },
})
export class Report extends ModelFactory.defineEntity({ table: reportTable }) {}

await reportRepository.find({ filter: { limit: 4000 } }); // LIMIT 4000
await userRepository.find({ filter: { limit: 4000 } }); // throws: default ceiling is 1000
```

`@model` validates `settings.query.limit.max` as a positive integer at decoration time.

> [!WARNING] Relation scope limits have no ceiling
> While top-level `filter.limit` is capped by `settings.query.limit.max` (`1000` default), `include[].scope.limit` receives only the non-negative integer check and has **no ceiling**. A request can ask for an arbitrary relation limit (for example `include: [{ relation: 'items', scope: { limit: 1000000 } }]`). Validate or clamp `include[].scope.limit` on public routes that allow `include`.
>
> `findOne` checks only `filter.include` limits (non-negative integers, no ceiling), not top-level `limit`.

### Keyset pagination (`findEvery`)

For large scans without deep `OFFSET`, use `repository.findEvery()`. It yields pages sorted ascending by `id`, defaults to `pageSize: 500` capped at `min(10_000, limit.max ?? 1000)`, and rejects `order`, `limit`, `skip`, `offset`, `include`, hidden `id`, or composite primary keys with HTTP `400`. See [Keyset pagination with `findEvery`](../repositories/advanced/bulk-and-nested-updates#keyset-pagination-with-findevery).

## Range queries (`Content-Range` header)

Set `options.shouldQueryRange: true` to return `{ data, range }` alongside the total matching count, where `range` is `{ start, end, total }` (0-based, inclusive; `end === start` when `data` is empty). Format the HTTP header with `DataRange.toContentRange`:

```typescript
import { userRepository } from '#src/repositories';
import { DataRange } from '@venizia/ignis';

const { data, range } = await userRepository.find({
  filter: { limit: 10, skip: 20, where: { status: 'active' } },
  options: { shouldQueryRange: true },
});

const contentRange = DataRange.toContentRange({ range, count: data.length });
// "records 20-29/100" (or "records */<total>" when data is empty)
```

> [!NOTE]
> `shouldQueryRange: true` runs data and count queries in parallel via `Promise.all`, except when `options.transaction` is set (single client) or when `include` is combined with a `ReadPermissionRegistry` checker (so a refused read never runs `count`).

## See also

- [Filter System Overview](./): the `filter` shape and every `where` operator family
- [JSON Filtering](./json-filtering): JSON path syntax and SQLite details
- [Default Filter](./default-filter): `settings.query.filter` vs `settings.query.limit.default`
