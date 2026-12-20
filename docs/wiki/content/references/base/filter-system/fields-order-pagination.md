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
| `limit` | `number` | `settings.query.limit.default ?? 10` | Row cap, up to `settings.query.limit.max` (default `1000`) |
| `skip` / `offset` | `number` | `0` | Rows to skip; `skip` wins if both are set |
| `options.shouldQueryRange` | `boolean` | `false` | Adds a `range` envelope (`start`, `end`, `total`) |

## Field selection

`fields` accepts an array or an object. Both select the same columns:

```typescript
import { userRepository } from '#src/repositories';

// Array format (recommended)
await userRepository.find({
  filter: { where: { status: 'active' }, fields: ['id', 'email', 'name'] },
});
// Returns only: { id, email, name }

// Object format: only keys set to `true` are selected
await userRepository.find({
  filter: { fields: { id: true, email: true, name: true } },
});
```

> [!NOTE]
> The object format is inclusion-only. A key set to `false` is ignored, not excluded: it neither adds nor removes the column. To exclude a column, omit its key or use the array format.
>
> A selection with no `true` entry (an empty list or object, or only `false`) reads every visible column. `{ name: false }` therefore returns `name` too, including in a model's default filter. To keep a property out of results, list it in [hidden properties](/references/base/models-reference/hidden-properties).

Note that the OpenAPI description on `FieldsSchema` currently reads `"(true to include, false to exclude)"`, which does not match the runtime behavior above.

### The result type follows `fields`

A literal `fields` narrows the row returned by `find`, `findOne`, and `findById` to the selected columns:

```typescript
import { userRepository } from '#src/repositories';

const rows = await userRepository.find({ filter: { fields: ['id', 'email'] } });
// rows: Array<Pick<User, 'id' | 'email'>>

rows[0].email; // ok
rows[0].name; // error: 'name' was not selected
await userRepository.find({ filter: { fields: ['id', 'emial'] } }); // error: 'emial' is not a column
```

| Call | Row type |
|---|---|
| `fields: ['id', 'email']` or `{ id: true, email: true }` | `Pick<T, 'id' \| 'email'>`, plus optional (relation) keys |
| No `fields`, empty selection, or object with no `true` | Whole row `T` (hidden properties are never read) |
| Non-literal `fields` (`Array<keyof T>` variable) | Whole row `T` |
| `find<MyRow>(...)` | `MyRow`, regardless of `fields` |

A field list kept in a constant needs `as const`, or it widens to `string[]` and is rejected:

```typescript
import { userRepository } from '#src/repositories';

const LIST_FIELDS = ['id', 'email'] as const;
await userRepository.find({ filter: { fields: LIST_FIELDS } });
```

`TRow<T, R, F>`, `TSelectedRow<T, F>`, and `TByIdFilter<T, F>` are exported from `@venizia/ignis-filter` for wrappers around reads. `findById` takes its `fields` through `TByIdFilter`.

### Hidden and virtual columns

- **Hidden columns on requests:** Generated controllers run `RequestFilterGuard` before querying. It refuses hidden fields in request `where`, `order`, and `include[].scope` with the same HTTP `400` `Column NOT FOUND` error as unknown columns (JSON paths are checked by root column via `FilterKey.columnOf`). Direct repository calls bypass this guard. See [Hidden Properties](/references/base/models-reference/hidden-properties).
- **Virtual columns:** Virtual columns can be selected in `fields`, but cannot be used in `where` or `order`. Referencing one there throws HTTP `400` (`Virtual column '<key>' is read-only: it cannot be used in 'where'|'order'`). See [Virtual columns](/references/base/models-reference/decorators-and-entities#virtual-columns).

## Ordering

When `order` is omitted or empty, no `ORDER BY` clause is emitted, so row order is database-defined. Each entry in `order` is a `'field'` or `'field DIRECTION'` string parsed by `Sorts.parseEntry`. Direction defaults to `ASC`, and only `ASC`/`DESC` (case-insensitive) are valid. Only ASCII whitespace separates the two tokens: a non-breaking space does not split them, so `'name<NBSP>DESC'` is treated as one token.

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({ filter: { order: ['createdAt DESC'] } });
await userRepository.find({ filter: { order: ['status ASC', 'createdAt DESC'] } });
await userRepository.find({ filter: { order: ['name'] } }); // same as 'name ASC'
```

When `order` is non-empty, the schema has an `id` column, and no entry names `id`, the relational repository appends `id ASC` so pages over a tied column never repeat or skip rows.

### `Sorts.parseEntry`

```typescript
Sorts.parseEntry(opts: { entry: string }): { field: string; direction: 'asc' | 'desc' }
```

Every relational and search dialect (PostgreSQL, SQLite, Typesense, Meilisearch) parses each `order` entry with `Sorts.parseEntry`, so the same `400` errors apply everywhere `order` is accepted. It throws HTTP `400`, naming the whole entry, in three cases:

| Case | Example entry | Thrown message contains |
|---|---|---|
| Empty field | `''` or `'   '` | `Order entry has no field` |
| Invalid direction | `'name sideways'` | `Invalid direction` |
| More than two tokens | `'name DESC NULLS LAST'` | `Too many tokens` |

```typescript
import { Sorts } from '@venizia/ignis-filter';

Sorts.parseEntry({ entry: 'createdAt DESC' }); // { field: 'createdAt', direction: 'desc' }
Sorts.parseEntry({ entry: 'name' }); // { field: 'name', direction: 'asc' }
Sorts.parseEntry({ entry: 'name DESC NULLS LAST' }); // throws 400: two tokens max
```

Order by a nested key inside a JSON column with dot-path notation:

```typescript
import { userRepository } from '#src/repositories';

// Table: User, column: metadata jsonb
await userRepository.find({ filter: { order: ['metadata.priority DESC'] } });
// PostgreSQL: ORDER BY "User"."metadata" #> '{"priority"}' DESC
// SQLite:     ORDER BY json_extract("User"."metadata", '$."priority"') DESC

await userRepository.find({ filter: { order: ['settings.display.theme ASC'] } });
```

On PostgreSQL, JSONB values sort by type first, then by value within the type:

| JSONB type | Sort position |
|---|---|
| `null` | First (lowest) |
| `string` | Lexicographic order |
| `number` | Numeric order |
| `boolean` | `false` before `true` |
| `array` | Fewer elements first, then element-wise |
| `object` | Fewer pairs first, then key-value order |

See [JSON Filtering](./json-filtering) for full path syntax and SQLite details.

### Sorting by a joined column or a computed expression

`filter.order` only names a column on the model's own schema or a JSON path inside one. There is no `expressions` key on `TFilter`. `expressions` is a separate option on the query dialect's `toOrderBy`, for repository code that builds `ORDER BY` clauses directly instead of going through `find()`. Pass it as a map from the order-entry name to a Drizzle column or `SQL`:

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
    groupLabel: groupTable.label, // column on a joined table
    displayName: sql`COALESCE(${itemTable.nickname}, ${itemTable.name})`, // computed value
  },
});
// ORDER BY "group"."label" asc, COALESCE("item"."nickname", "item"."name") desc, "item"."id" asc
```

A key resolves in this order: an own key of `expressions`, then a JSON path, then a schema column. "Own key" means `Object.hasOwn`, so inherited names such as `constructor` or `__proto__` are treated as unknown columns. The `id ASC` tie-breaker still closes the list unless an entry names the `id` column; an expression keyed `id` does not count as naming it.

> [!WARNING]
> Build every `expressions` value from a Drizzle column or a `sql` template in your own code, never `sql.raw` of request input. Every key in the map can be selected by a caller's `order` entry with no per-key permission check. Never expose a column that callers must not probe through sort order.

Passing no `expressions` adds no lookup overhead.

### Typed order entries (opt-in)

`TOrderEntry<T>` checks an order list at once: a column or JSON-path key on a JSON column, optionally followed by one space and a direction (`asc`, `desc`, `ASC`, `DESC`):

```typescript
import { productRepository } from '#src/repositories';
import type { TOrderEntry } from '@venizia/ignis-filter';

type Product = { id: number; name: string; metadata: unknown };

const order = ['name DESC', 'metadata.rank asc'] satisfies TOrderEntry<Product>[];

await productRepository.find({ filter: { order } });

// @ts-expect-error 'nmae' is not a column.
const typo = ['nmae DESC'] satisfies TOrderEntry<Product>[];
```

`TFilter<T>.order` itself stays `string[]`. Using `satisfies` checks literals without breaking runtime-built string entries.

> [!NOTE]
> `TOrderEntry<T>` checks the key, not the direction after a JSON-path entry. `'metadata.rank sideways'` still satisfies the type, though the runtime parser rejects it with HTTP `400`.

## Pagination

`limit` caps the row count; `skip` (or its alias `offset`) sets how many rows to skip. Combine them for page N:

```typescript
import { userRepository } from '#src/repositories';

await userRepository.find({ filter: { limit: 10 } }); // first 10
await userRepository.find({ filter: { limit: 10, skip: 10 } }); // page 2

const page = 3;
const pageSize = 20;
await userRepository.find({
  filter: { limit: pageSize, skip: (page - 1) * pageSize },
});
```

> [!TIP]
> Set `limit` on every public-facing endpoint. Omitting `limit` falls back to `10` (never unbounded), but an explicit value keeps the page size under your control.

### Default limit resolution

A query that omits `limit` resolves it in this order:

```
query.limit ?? settings.query.limit.default ?? DEFAULT_LIMIT (10)
```

| Source | Meaning |
|---|---|
| `query.limit` | Explicit `limit` in the caller's filter. Always wins |
| `settings.query.limit.default` | Per-model default on the `@model` decorator |
| `DEFAULT_LIMIT` | Global fallback (`10`) |

`settings.query.limit.default` must be a positive integer, validated at decoration time. It applies to top-level `find()` and to every to-many relation, using the related model's own `settings.query.limit.default`.

```typescript
import { countryRepository } from '#src/repositories';
import { countryTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { BaseEntity } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { limit: { default: 200 } } },
})
export class Country extends BaseEntity<typeof countryTable> {
  static override schema = countryTable;
}

await countryRepository.find({ filter: {} }); // LIMIT 200
await countryRepository.find({ filter: { limit: 10 } }); // LIMIT 10 (explicit wins)
```

> [!NOTE]
> `settings.query.limit.default` is independent of `settings.query.filter`. Passing `shouldSkipDefaultFilter: true` drops the entire `settings.query.filter` (including any `limit` inside it), but never drops `settings.query.limit.default`. There is no unbounded sentinel; pass an explicit `limit` up to the ceiling below.

### Limit ceiling (`settings.query.limit.max`) {#limit-ceiling-maxlimit}

An explicit `limit` is checked before the query runs. The repository reads `settings.query.limit.max` from `@model`, falling back to `DEFAULT_MAX_LIMIT` (`1000`).

| Caller's `limit` | Result |
|---|---|
| Omitted | Filled from `settings.query.limit.default ?? 10`; no ceiling check runs |
| `0` or positive integer within ceiling | Used as given |
| Above the ceiling | Throws before running SQL, naming requested and max values |
| Negative or non-integer | Throws (a negative value would drop `LIMIT`) |

```typescript
import { reportRepository, userRepository } from '#src/repositories';
import { reportTable } from '#src/schemas';
import { model } from '@venizia/ignis';
import { BaseEntity } from '@venizia/ignis-connectors/postgres';

@model({
  settings: { query: { limit: { max: 5000 } } },
})
export class Report extends BaseEntity<typeof reportTable> {
  static override schema = reportTable;
}

await reportRepository.find({ filter: { limit: 4000 } }); // LIMIT 4000
await userRepository.find({ filter: { limit: 4000 } }); // throws: default ceiling is 1000
```

`settings.query.limit.max` is a policy, not an engine capacity limit. `@model` validates it as a positive integer at decoration time.

A relation's `scope.limit` receives the shape check only (non-negative integer), not the parent model's ceiling. `findOne` checks only `filter.include` limits, not the top-level `limit`.

A small helper keeps page-to-filter math in one place:

```typescript
function getPaginationFilter(page: number, pageSize = 20) {
  return { limit: pageSize, skip: (page - 1) * pageSize };
}

const filter = { where: { status: 'active' }, ...getPaginationFilter(3, 20) };
// { where: { status: 'active' }, limit: 20, skip: 40 }
```

### Keyset pagination (`findEvery`)

For large scans without deep `OFFSET`, use `repository.findEvery()`. It yields pages sorted ascending by `id`, defaults to `pageSize: 500` capped at the ceiling (the largest allowed value is `min(10_000, limit.max ?? 1000)`), and rejects `order`, `limit`, `skip`, `offset`, `include`, hidden `id`, or composite primary keys with HTTP `400`. See [Keyset pagination with `findEvery`](../repositories/advanced/bulk-and-nested-updates#keyset-pagination-with-findevery).

## Range queries (`Content-Range` header)

Set `options.shouldQueryRange: true` to return the total row count alongside the data, shaped for the HTTP `Content-Range` header:

```typescript
import { userRepository } from '#src/repositories';

const result = await userRepository.find({
  filter: { limit: 10, skip: 20 },
  options: { shouldQueryRange: true },
});

// result.data: matching rows
// result.range: { start: 20, end: 29, total: 100 }
```

`range` has this shape:

```typescript
type TDataRange = {
  start: number; // 0-based, inclusive
  end: number;   // 0-based, inclusive; equals start when data is empty
  total: number; // total matching rows
};
```

When `data.length === 0`, `DataRange.build` sets `end = start` (not `start - 1`). Use `DataRange.toContentRange` to format the header consistently:

```typescript
import { userRepository } from '#src/repositories';
import { DataRange } from '@venizia/ignis';

const { data, range } = await userRepository.find({
  filter: { limit: 10, skip: 20, where: { status: 'active' } },
  options: { shouldQueryRange: true },
});

const contentRange = DataRange.toContentRange({ range, count: data.length });
// "records 20-29/100" (or "records */<total>" when empty)
```

| Scenario | `Content-Range` header |
|---|---|
| Items 0 to 9 of 100 | `records 0-9/100` |
| Items 20 to 29 of 100 | `records 20-29/100` |
| No items found | `records */0` |
| Last page (items 90 to 99) | `records 90-99/100` |

> [!NOTE]
> With `shouldQueryRange: true`, the repository runs data and count queries in parallel via `Promise.all`. They run sequentially in two cases: when `options.transaction` is set (single client), or when the filter has `include` and a `ReadPermissionRegistry` checker is installed (so a refused read never runs `count`).

## Combined example

```typescript
import { productRepository } from '#src/repositories';

await productRepository.find({
  filter: {
    where: { status: 'active' },
    fields: ['id', 'name', 'price', 'createdAt'],
    order: ['price ASC', 'createdAt DESC'],
    limit: 20,
    skip: 0,
  },
});
```

With range information:

```typescript
import { productRepository } from '#src/repositories';

const { data, range } = await productRepository.find({
  filter: {
    where: { status: 'active' },
    fields: ['id', 'name', 'price', 'createdAt'],
    order: ['price ASC', 'createdAt DESC'],
    limit: 20,
    skip: 0,
  },
  options: { shouldQueryRange: true },
});

console.log(`Returned ${data.length} rows (${range.start}-${range.end} of ${range.total})`);
// "Returned 20 rows (0-19 of 150)"
```

## See also

- [Filter System Overview](./): the `filter` shape and the full `where` operator table
- [JSON Filtering](./json-filtering): JSON path ordering and SQLite details
- [Default Filter](./default-filter): `settings.query.filter`, the sibling of `settings.query.limit.default`
- [Quick Reference](./quick-reference): every operator on one page
