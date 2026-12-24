---
title: Repositories
description: Typed data-access object for one model, remote APIs, and raw datasource queries
difficulty: intermediate
---

# Repositories

A repository wraps one model with typed `find`, `findOne`, `findById`, `findEvery`, `create`, `createAll`, `upsert`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `count`, `existsWith`, and `runInTransaction`.

## Minimal repository

Bind a model and a datasource with `@repository`, then extend `DefaultCRUDRepository`:

```typescript
import { DefaultCRUDRepository, repository } from '@venizia/ignis';

import { PostgresDataSource } from '../datasources/postgres.datasource';
import { User } from '../models/user.model';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof User.schema> {}
```

`@repository` injects the datasource at constructor parameter 0 and resolves the entity lazily. A plain subclass needs no constructor.

Three repository types exist:

| `type` | Value | `model` | Registers |
|---|---|---|---|
| `RepositoryTypes.MODEL` (default) | `'model'` | required | Model binding + datasource injection |
| `RepositoryTypes.REMOTE` | `'remote'` | refused | Datasource injection only |
| `RepositoryTypes.RAW` | `'raw'` | refused | Datasource injection only |

TypeScript and runtime validation reject a `MODEL` repository without `model`, a `REMOTE` or `RAW` repository with `model`, or an unknown `type`.

For the full neutral/PostgreSQL/SQLite/PGlite class ladder, see [Repository class hierarchy](./advanced#repository-class-hierarchy). For every `options` field, see [ExtraOptions reference](./advanced#extraoptions-reference).

## Common operations

The snippets below assume an injected `userRepository: UserRepository`.

### Query and write

```typescript
// find without limit returns settings.query.limit.default ?? 10 rows
const users = await userRepository.find({
  filter: {
    where: { status: 'active' },
    order: ['createdAt DESC'],
    limit: 20,
  },
});

const { count, data } = await userRepository.create({
  data: { email: 'jane@example.com' },
});

const { data: updated } = await userRepository.updateById({
  id: '123',
  data: { email: 'new@example.com' },
});
```

`create` and `updateById` return `{ count, data }`, not the bare row. Pass `options: { shouldReturn: false }` to skip `RETURNING` (`data` is `null`).

> [!WARNING] By-id validation and undefined ids
> `findById`, `updateById`, `deleteById`, `restoreById`, each `updateEach` row `id`, search by-id methods, and generated CRUD `findById` refuse any `id` that is not a string, number, bigint, `null`, or `undefined` with HTTP `400` and code `core.repository.id.validate.not_scalar` (`RepositoryErrors.ID_NOT_SCALAR`) before any query. The error message does not repeat the value. To target multiple rows, use `updateBy`, `deleteBy`, or `find` with `where: { id: { inq: ids } }`.
>
> `findById` with `id: undefined` runs no query and returns `null` (on `SoftDeletableRepository` with `isStrict: true`, it throws `404`).

### Include, soft delete, transactions, and read retry

```typescript
// Eager-load related rows
const withPosts = await userRepository.find({
  filter: {
    include: [{ relation: 'posts', scope: { where: { published: true }, limit: 10 } }],
    limit: 10,
  },
});

// Run multiple operations atomically
await userRepository.runInTransaction({
  execute: async ({ transaction }) => {
    await userRepository.create({
      data: { email: 'a@example.com' },
      options: { transaction },
    });
  },
});

// Retry a read behind a replicated pool
const freshUser = await userRepository.findById({
  id: '123',
  options: { retry: { maxAttempts: 4 } },
});
```

`runInTransaction` begins, commits, and rolls back automatically (or joins an existing `transaction`). For soft deletes, see [SoftDeletableRepository](./soft-deletable). For full `include` rules, see [Relations & Includes](./relations). For retry defaults, see [Read retry](./advanced/locking-and-read-retry#read-retry-replica-lag).

## Run the datasource's own queries

Use `RepositoryTypes.RAW` when a repository runs queries directly against its datasource with no model:

```typescript
import { repository, RepositoryTypes } from '@venizia/ignis';

import { AnalyticsDataSource } from '../datasources/analytics.datasource';

@repository({ type: RepositoryTypes.RAW, dataSource: AnalyticsDataSource })
export class RevenueRepository {
  constructor(readonly dataSource: AnalyticsDataSource) {}

  readDaily() {
    return this.dataSource
      .getConnector()
      .execute({ statement: 'select day, sum(total) from revenue group by day' });
  }
}
```

No model binding is registered, so the datasource discovers no schema through this repository.

## Read and write another service's API

Use `RepositoryTypes.REMOTE` with `HTTPDataSource` and `HTTPRepository` to call another IGNIS service's CRUD routes:

```typescript
import { datasource, repository, RepositoryTypes } from '@venizia/ignis';
import { HTTPDataSource, HTTPRepository } from '@venizia/ignis-connectors/http';

type TProduct = { id: string; name: string };

@datasource()
export class CatalogDataSource extends HTTPDataSource {
  constructor() {
    super({ name: 'catalog', baseURL: 'https://catalog.internal/api' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: CatalogDataSource })
export class ProductRepository extends HTTPRepository<TProduct> {
  constructor(dataSource: CatalogDataSource) {
    super({ dataSource, resource: 'products' });
  }
}
```

`HTTPRepository<TRow, TWrite = Partial<TRow>>` sends writes as partial rows. Override route segments with `paths: { findOne, count, search }` (`search` defaults to `'search'`).

| Method | Request |
|---|---|
| `create({ data })` | `POST /products` |
| `updateById({ id, data })` | `PATCH /products/{id}` |
| `updateBy({ where, data })` | `PATCH /products` (`where` in body) |
| `deleteById({ id })` | `DELETE /products/{id}` |
| `deleteBy({ where })` | `DELETE /products` (`where` in body) |

Key rules:

- There is no `createAll` (the REST contract has no bulk-create route).
- Read filters travel in the GET query string; long `inq` lists can hit proxy URL limits (`414`/`431`). Split the list or call a custom `POST` route through `dataSource.read({ paths, method: 'POST', body: { filter } })`.
- Empty bulk `where` is refused before sending; `force` cannot cross HTTP.
- Empty, `.`, or `..` ids are refused before sending. Path segments in `paths` that resolve to `.` or `..` (plain or `%2e`-encoded), or contain `\`, `%5c`, or control characters, throw `400`. Encode caller values with `encodeURIComponent`.
- `shouldReturn: false` returns `{ count, data: null }`, reading `count` from `x-response-count`.
- Non-2xx responses throw `ApplicationError` with server status, normalized code, args, text, and `extra.requestId`. Validation `422` issues land in `cause`.
- A list read accepts a bare array or `{ count, data }`; other shapes throw `500`. Use `dataSource.read({ shape: 'one' })` for a single object body.

### Custom routes with `execute`

Call non-CRUD routes from a subclass with `this.execute(...)`:

```typescript
import { repository, RepositoryTypes } from '@venizia/ignis';
import { HTTPRepository } from '@venizia/ignis-connectors/http';
import { z } from 'zod';

import { AuthDataSource } from '../datasources/auth.datasource';

const SignUpResponse = z.object({ id: z.string(), email: z.string() });

@repository({ type: RepositoryTypes.REMOTE, dataSource: AuthDataSource })
export class AuthRepository extends HTTPRepository {
  constructor(dataSource: AuthDataSource) {
    super({ dataSource, resource: 'auth' });
  }

  signUp(opts: { email: string; password: string }) {
    return this.execute({ paths: ['auth', 'sign-up'], body: opts, schema: SignUpResponse });
  }
}
```

| Option | Default | Meaning |
|---|---|---|
| `paths` | required | Full route segments |
| `method` | `'POST'` | HTTP method (`HTTP.Methods.*`) |
| `body` | none | Plain object/array sent as JSON; other bodies sent as-is |
| `query` | none | Extra query parameters |
| `schema` | none | Zod schema returning `z.output`; invalid response throws `FetchSchemaError` (`502`, paths and rules only) |
| `options` | none | Per-call `headers` and `signal` |

Without `schema`, `execute` returns `void` (the body must still be empty or JSON). Use `dataSource.write` when you need `count`/`extra`, or `dataSource.request` for the raw `Response`.

### `HTTPDataSource` settings

| Setting | Default | Meaning |
|---|---|---|
| `baseURL` | required | Absolute URL or origin-relative path (`/api`). Relative paths (`api`), `?`, and `#` are refused |
| `errorRootKey` | none | Server `error.rootKey`; without it, wrapped errors read as `core.system_error` |
| `headers` | none | Default headers (`x-request-count` is refused) |
| `resolvers.headers` | none | Per-send headers; overrides `headers` |
| `authToken` / `resolvers.authToken` | none | Fixed value wins; resolver returning `undefined` sends no token |
| `onUnauthorized` | none | `(context, { attempt }) => boolean \| Promise<boolean>`; return `true` on attempt `1` to retry once |
| `fetch` | platform `fetch` | Custom `(url, init) => Promise<Response>` |

Removed settings `headersResolver`, `authTokenResolver`, and `baseUrl` throw on construction. Header precedence, weakest first: `headers`, `resolvers.headers`, per-call `options.headers`, connector headers (`x-request-count`, `authorization`). `FormData` bodies let `fetch` write the multipart boundary header.

> [!WARNING] Cross-origin exposed headers
> Browsers hide `Content-Range` and `x-response-count` unless the server lists them in `Access-Control-Expose-Headers`. `count()` and `find({ options: { shouldQueryRange: true } })` require `Content-Range`.

### Extras and response readers

Pass `options.extra` to list routes that support extras (`true`, key list, or `false` to disable a default). When `x-response-extra` is present, the connector unwraps `{ data, extra }`. `count`, `existsWith`, and `findOne` send `-*` so defaults are skipped.

For clients without the connector, `@venizia/ignis-helpers` exports `HTTPResponseReader`: `parseContentRange`, `readErrorEnvelope`, `readError`, `toApplicationError`, `fromFetchError`, `readText`, `readBody`, `readJSON`, and `readFile`. Invalid JSON bodies claiming JSON throw `502` without echoing body content.

## See also

- [Relations & Includes](./relations)
- [SoftDeletableRepository](./soft-deletable)
- [Advanced Repository Features](./advanced)
