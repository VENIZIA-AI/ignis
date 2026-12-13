---
title: Repositories
description: The typed data-access object for one model - CRUD, filters, and transactions without hand-written SQL
difficulty: intermediate
---

# Repositories

A repository is the typed data-access object for one model. It turns a `@model` schema into `find`, `create`, `updateById`, `deleteById`, and friends, with the query shape validated at compile time.

## In one example

The smallest real repository: bind a model and a datasource, extend `DefaultCRUDRepository`.

```typescript
import { repository, DefaultCRUDRepository } from '@venizia/ignis';
import { User } from '../models/user.model';
import { PostgresDataSource } from '../datasources/postgres.datasource';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof User.schema> {}
```

That's it - `UserRepository` already has `find`, `findOne`, `findById`, `create`, `createAll`, `updateById`, `updateEach`, `updateBy`, `deleteById`, `deleteBy`, `count`, and `existsWith`.

## How it works

- **Engine-neutral contract, relational implementation.** `AbstractRepository` (engine-neutral, `@venizia/ignis-kernel`) declares the CRUD contract - no SQL, no Drizzle. The relational tier implements it as a chain of classes, each layer adding one capability (see table below).
- **Datasource is auto-injected.** `@repository({ model, dataSource })` auto-injects the datasource at constructor param[0] and lazily resolves the entity class from its own metadata. A plain `extends DefaultCRUDRepository<...> {}` needs no constructor at all.
- **Three repository types.** `type` defaults to `RepositoryTypes.MODEL`, which requires `model`. `RepositoryTypes.REMOTE` and `RepositoryTypes.RAW` take no `model` - see [Read another service's API](#read-and-write-another-service-s-api) and [Run the datasource's own queries](#run-the-datasource-s-own-queries).
- **One options object per verb.** Reads and updates carry a `filter` (`where`, `fields`, `include`, `order`, `limit`, `offset`). Writes carry `data`. Every verb also accepts an `options` bag for `transaction` and `shouldSkipDefaultFilter`; `shouldReturn` is a write-only option, and `retry`/`shouldQueryRange` are read-only ones.

**The relational class chain, and the Postgres binding of each rung**

| Neutral class | Postgres binding | Adds |
|---|---|---|
| `RelationalBaseRepository` | `PostgresBaseRepository` | `FilterBuilder`/`UpdateBuilder`, hidden-column exclusion |
| `ReadableRelationalRepository` | `ReadableRepository` | The read verbs |
| `PersistableRelationalRepository` | `PersistableRepository` | create/update/delete |
| `DefaultRelationalRepository` | `DefaultCRUDRepository` | Empty - the recommended entry point |
| `SoftDeletableRelationalRepository` | `SoftDeletableRepository` | Overrides delete to set `deletedAt` instead of removing the row |

A Postgres class is **not** an alias for the neutral one beside it, and it does not extend the Postgres class above it. Each one extends its own neutral counterpart and rebinds two generic defaults - `ExtraOptions` to `IDatabaseExtraOptions` and `TDataSource` to `IPostgresDataSource`. SQLite binds the same five rungs as `SqliteBaseRepository`, `ReadableSqliteRepository`, `PersistableSqliteRepository`, `DefaultSqliteRepository`, and `SoftDeletableSqliteRepository`.

Import the Postgres names from `@venizia/ignis` or `@venizia/ignis-connectors/postgres`, the SQLite names from `@venizia/ignis-connectors/sqlite`, and the neutral names from `@venizia/ignis-connectors/relational`. The neutral names are deliberately absent from the engine subpaths, so one class never ships under two names.

## Common tasks

### Read with a filter

`find` and `findOne` take `filter.where`, plus `order` and `limit` for paging.

```typescript
const users = await userRepository.find({
  filter: {
    where: { status: 'active' },
    order: ['createdAt DESC'],
    limit: 20,
  },
});
```

See [Filter System](/references/base/filter-system/) for every operator (`gte`, `like`, `inq`, JSON paths, `and`/`or`).

### Create a record

`create` returns `{ count, data }`, not the bare record - `count` is `1` on success, `data` is the inserted row (or `null` if `options.shouldReturn: false`).

```typescript
const { count, data } = await userRepository.create({
  data: { email: 'jane@example.com' },
});
```

### Update by id

`updateById` returns the same `{ count, data }` shape, with `data` set to the updated row.

```typescript
const { data: updated } = await userRepository.updateById({
  id: '123',
  data: { email: 'new@example.com' },
});
```

### Soft delete

Extend `SoftDeletableRepository` instead of `DefaultCRUDRepository` on a model with a `deletedAt` column - `deleteById` sets the timestamp instead of removing the row, and `restoreById` clears it.

```typescript
@repository({ model: Category, dataSource: PostgresDataSource })
export class CategoryRepository extends SoftDeletableRepository<typeof Category.schema> {}

await categoryRepository.deleteById({ id: '123' }); // sets deletedAt
await categoryRepository.restoreById({ id: '123' }); // clears deletedAt
```

See [SoftDeletableRepository](./soft-deletable) for hard delete and bulk restore.

### Include relations

Pass `include` in the filter to eager-load related rows, with an optional nested `scope` filter.

```typescript
await userRepository.find({
  filter: {
    include: [{ relation: 'posts', scope: { where: { published: true } } }],
  },
});
```

See [Relations & Includes](./relations) for one-to-many, many-to-many, and nested includes.

### Run inside a transaction

`beginTransaction()` delegates to the datasource; pass the handle as `options.transaction` on any repository call to run it inside that transaction.

```typescript
const transaction = await userRepository.beginTransaction();

try {
  await userRepository.create({ data: { email: 'a@example.com' }, options: { transaction } });
  await transaction.commit();
} catch (error) {
  await transaction.rollback();
  throw error;
}
```

See [DataSources](/references/base/datasources) for the rollback-safe pattern (`rollback()` itself can throw). See [Advanced Features](./advanced) for isolation levels and other transaction options.

`runInTransaction({ transaction?, transactionOptions?, execute })` writes the try/catch above for
you - see [Transactions - runInTransaction](/guides/core-concepts/persistent/transactions#runintransaction).

### Retry a read behind a replicated pool

A read right after a write can hit a replica that has not caught up. Pass `retry` to re-read until the result is fresh:

```typescript
const user = await userRepository.findById({
  id,
  options: { retry: { maxAttempts: 4 } },
});
```

Full options and rules: [Advanced Features - Read Retry](./advanced#read-retry-replica-lag).

### Run the datasource's own queries

A repository of type `RepositoryTypes.RAW` has a datasource and no model. It runs the datasource's own queries, such as SQL on an engine that only runs SQL.

```typescript
import { repository, RepositoryTypes } from '@venizia/ignis';

@repository({ type: RepositoryTypes.RAW, dataSource: AnalyticsDataSource })
export class RevenueRepository {
  constructor(readonly dataSource: AnalyticsDataSource) {}

  readDaily() {
    return this.dataSource.getConnector().execute({ statement: 'select day, sum(total) from revenue group by day' });
  }
}
```

To write a datasource that runs its own queries for a raw repository, see [Run raw SQL](/guides/core-concepts/persistent/raw-sql).

The datasource is injected at constructor parameter 0 by its class. No model binding is registered, so the datasource discovers no schema through the repository. A `model` is refused: a type error in TypeScript, and an error at decoration for a JavaScript caller.

### Read and write another service's API

Data behind another service has no local model, so `@repository` would have nothing to put in `model`. Declare the repository `RepositoryTypes.REMOTE` and give it the datasource only:

```typescript
import { HttpDataSource, HttpRepository } from '@venizia/ignis-connectors/http';
import { datasource, repository, RepositoryTypes } from '@venizia/ignis';

type TProduct = { id: string; name: string };

@datasource()
export class CatalogDataSource extends HttpDataSource {
  constructor() {
    super({ name: 'catalog', baseUrl: 'https://catalog.internal/api' });
  }
}

@repository({ type: RepositoryTypes.REMOTE, dataSource: CatalogDataSource })
export class ProductRepository extends HttpRepository<TProduct> {
  constructor(dataSource: CatalogDataSource) {
    super({ dataSource, resource: 'products' });
  }
}
```

The datasource is still injected at constructor param[0] - by its class, so a datasource pinned to its own key (`@datasource({ binding })`) is found even after a minified build renames it. No model binding is registered, so the datasource discovers no schema through this repository.

| `type` | Value | `model` | Registers |
|---|---|---|---|
| `RepositoryTypes.MODEL` (default) | `'model'` | Required | Model binding + datasource injection |
| `RepositoryTypes.REMOTE` | `'remote'` | Refused | Datasource injection only |
| `RepositoryTypes.RAW` | `'raw'` | Refused | Datasource injection only |

TypeScript rejects a `MODEL` repository without `model` and a `REMOTE` or `RAW` one with it. A JavaScript caller gets the same answer at decoration time, as does an unknown `type`.

`findOne` asks the list route for one row. Pass `paths: { findOne: 'find-one' }` to the constructor to call `GET /products/find-one` instead, the route `CrudControllerFactory.build` generates when `findOne` is listed; it answers a missing row with HTTP 200 and no row, so `findOne` returns `null`. `paths.count` does the same for the count route, and `paths.search` renames the search route (`'search'` by default).

The same repository writes through the IGNIS CRUD routes the other service generates:

| Method | Request |
|---|---|
| `create({ data })` | `POST /products` |
| `updateById({ id, data })` | `PATCH /products/:id` |
| `updateBy({ where, data })` / `updateBy` | `PATCH /products`, `where` in the body beside the data |
| `deleteById({ id })` | `DELETE /products/:id` |
| `deleteBy({ where })` / `deleteBy` | `DELETE /products`, `where` in the body |

```typescript
const { data: product } = await productRepository.create({ data: { name: 'Lamp' } });
await productRepository.updateById({ id: product.id, data: { name: 'Desk lamp' } });
await productRepository.deleteBy({ where: { id: { inq: staleIds } } });
```

- A write sends a partial row by default (`HttpRepository<TRow, TWrite = Partial<TRow>>`), since the server fills ids and defaults.
- A list read takes a bare array or a `{ count, data }` answer whose `data` is an array; anything else is a `500`. `dataSource.read()` reads a list unless you pass `shape: 'one'`, which returns the whole body.
- The id is URL-encoded. A bulk `where` travels in the body, so a long id list does not hit the URL limit.
- A **read** filter travels in the GET query string, so a long `inq` does hit it: about 170 UUIDs fit behind an 8 KB proxy buffer and about 400 behind 16 KB, after which the server or proxy answers 414 or 431, and the error says the URL is too long. The generated routes take no body filter. Split the id list into reads that fit (a split read has no single `total`), or call a `POST` route the other service wrote by hand through `dataSource.read({ paths, method: 'POST', body: { filter } })`.
- An empty bulk `where` is refused before any request, as the server would refuse it; `force` cannot cross HTTP.
- `shouldReturn: false` answers the count with `data: null`. The count is the server's `x-response-count`.
- A failed write - or read - throws the `ApplicationError` the server threw: its status, `normalized` code, args and text, and its `extra` with the `requestId` added. The message names the verb, status and path - never the host or the query. A 422's per-field issues (`{ path, message, code }`) are the error's `cause`.
- An empty, `.` or `..` id is refused before any request: a URL resolves those to the list or the parent route.
- A request path stays under the base path. `paths` on `request`, `read` and `write` is refused with a 400 when a segment is `.` or `..` (plain, `%2e`-encoded, or ended by `?`, `#` or a space), or holds a backslash (`\` or `%5c`) or a control character. Encode a value you put in a path with `encodeURIComponent`: a `?` in it would start the query. An id that really contains a backslash is refused too, because some servers decode `%5c` into a separator.
- There is no `createAll`: the IGNIS REST contract has no bulk-create route.

For a route beside the CRUD ones (`POST auth/sign-up`), a subclass calls `this.execute(...)`: it sends through the datasource, throws the way every repository call does, and types the answer by a zod schema, with no type argument to write:

```typescript
import { z } from 'zod';

const SignUpAnswer = z.object({ id: z.string(), email: z.string() });

@repository({ type: RepositoryTypes.REMOTE, dataSource: AuthDataSource })
export class AuthRepository extends HttpRepository {
  constructor(dataSource: AuthDataSource) {
    super({ dataSource, resource: 'auth' });
  }

  // Returns { id: string; email: string }, parsed.
  signUp(opts: { email: string; password: string }) {
    return this.execute({ paths: ['auth', 'sign-up'], body: opts, schema: SignUpAnswer });
  }

  // No schema: the answer is not returned and the call returns void (a body must be empty or JSON).
  requestReset(opts: { email: string }) {
    return this.execute({ paths: ['auth', 'forgot-password', 'request'], body: opts });
  }
}
```

| Option | Meaning |
|---|---|
| `paths` | The route, in full (`['auth', 'sign-up']`), as `write` takes it |
| `method` | POST unless given |
| `body` | Sent as JSON for an object or array; other bodies as they are |
| `query` | Extra query parameters on the URL, as on `search` |
| `schema` | A zod schema: the call returns `z.output` of it. An answer it refuses throws a `FetchSchemaError` (502) that names paths and rules, never the value |
| `options` | `headers` and `signal`, as on every repository call |

Without a `schema` the call returns `void`; the body must still be empty or JSON, as for `write`. When the route marks an `x-response-extra` answer, the schema is checked against `body.data`, the rows beside the extra. Use `dataSource.write` when you need the `count` or the `extra` the route answers, or `request` for the raw `Response`.

For a route the verbs and `action` do not cover - a `PUT` with a count, an upload - call the datasource:

```typescript
// A plain object or array is sent as JSON; FormData, Blob, a string or binary goes as it is.
await catalogDataSource.write({ paths: ['products', id], method: 'PUT', body: replacement });

const response = await catalogDataSource.request({
  paths: ['products', 'import'],
  method: 'POST',
  body: formData,
  headers: { 'idempotency-key': key },
});
```

`write` answers `{ data, count, status }` and throws on a non-2xx; `request` answers the raw `Response`. Both carry the auth token, and the 401 retry resends the same body.

### Settings that follow the session

A browser app's headers and token change while it runs. Give the datasource hooks, not values. `resolvers.headers` and `resolvers.authToken` run on every send, the 401 retry included; `onUnauthorized` runs on a 401. All three are told which request they serve (`{ paths, method, url, signal }`):

```typescript
new HttpDataSource({
  baseUrl: '/api',
  errorRootKey: 'error',
  resolvers: {
    headers: () => ({ 'x-locale': session.locale }),
    authToken: ({ paths }) => (paths[0] === 'auth' ? undefined : session.token),
  },
  onUnauthorized: ({ paths }) => (paths[0] === 'auth' ? false : session.refresh()),
});
```

| Setting | Meaning |
|---|---|
| `baseUrl` | An absolute URL, or a path from the page origin (`/api`) |
| `errorRootKey` | The server's `error.rootKey`. Without it, a wrapped error envelope reads as `core.system_error`. |
| `headers` | Sent on every request. |
| `resolvers.headers` | Headers for this request. Wins over `headers`. |
| `authToken` / `resolvers.authToken` | The token. A fixed `authToken` wins and goes on every request; the resolver answering `undefined` sends none. |
| `onUnauthorized` | Runs on a 401; `true` retries once, `false` lets it stand. It gets the call's `context` (the same object the resolvers got, for every send of the call, so a session map may key on it) and `{ attempt }` as a second argument: 1, or 2 for the retry's own 401, when its answer is ignored and the 401 stands. A call whose `signal` aborted meanwhile is not retried. |
| `fetch` | What sends a request: `(url, init) => Promise<Response>` |

A path-relative `baseUrl` (`api`) is refused: it would follow the current route. So is one with a `?` or `#`: the request paths would end up inside the query.

`fetch` is the platform `fetch` when unset, looked up on each call. Name one to route through a test double, a proxy or an instrumented client.

One call adds its own headers and an abort signal through `options`, on every verb:

```typescript
const controller = new AbortController();
await productRepository.find({ filter, options: { headers: { 'x-trace': id }, signal: controller.signal } });
```

Header precedence, weakest first: `headers`, `resolvers.headers`, the call's own, then the connector's (`x-request-count`, `authorization`). A `FormData` body always carries the multipart content-type `fetch` writes, boundary included.

> [!WARNING]
> Cross-origin, `count()` and `find({ options: { shouldQueryRange: true } })` read `Content-Range`, which a browser hides unless the server lists it in `Access-Control-Expose-Headers` (with `x-response-count` for writes).

A list route that offers extras (see [Extras beside the rows](/references/base/controllers#extras-beside-the-rows)) answers the ones the call names - `true` for a plain one, a list of keys for a group, `false` to switch a default off:

```typescript
const { data, range, extra } = await productRepository.find({
  filter,
  options: { shouldQueryRange: true, extra: { facets: ['status', 'category'], counts: false } },
});
extra.facets.status; // keys typed from what was asked for
```

Without `shouldQueryRange`, `find` with `extra` answers `{ data, extra }`; asked for, `extra` is always present, and each entry is optional. `read({ extra })` and `write({ extra })` take the same request. The connector unwraps `{ data, extra }` only when the response carries `x-response-extra`. `count`, `existsWith` and `findOne` ask for the rows alone (`-*`), so no default is computed for them. A client without the connector builds the header with `HttpExtraRequest.toHeader` from `@venizia/ignis-kernel/repository` and reads the body with `HttpResponseReader.readExtra` from `@venizia/ignis-helpers`.

The connector's readers are exported for a client that talks to the same server, from `@venizia/ignis-helpers`, so that client needs no connector: `HttpResponseReader.parseContentRange({ header })`, `HttpResponseReader.readErrorEnvelope({ body, rootKey })`, `HttpResponseReader.readError({ response, rootKey })` and `HttpResponseReader.toApplicationError({ response, context, rootKey })`. The last one is the connector's own error mapping: the status, the normalized code, args and text (`HTTP <status>` when the server sent none), `extra` with `requestId` and the relayed `upstreamRequestIds`, and `details.cause` as `cause`. `context` is your log prefix, for example `[Client][read] 404 | /tickets`; it leads `message` (`context | server text`). Leave `context` out and `message` is the server's own text alone (`HTTP <status>` when it sent none), for a client that shows `message` to users.

The same class reads a success body (`readBody` and `readJson` answer a `TJsonValue`, never `any`):

- `HttpResponseReader.readText({ response, maxBytes? })`: the text, `''` for a 204, an empty body or no body; the read fails at `maxBytes` (the one reader the fetchers use too).
- `HttpResponseReader.fromFetchError({ error, context?, rootKey })`: `toApplicationError` for a fetcher's refused answer; it reads the body the `UrlFetchError` kept.
- `HttpResponseReader.readBody({ response, context })`: reads by content type. `null` for a 204 or an empty body; the parsed value when the type names JSON (`application/json`, `application/problem+json`); the text for any other type (`text/plain`, `text/csv`).
- `HttpResponseReader.readFile({ response })`: a download as `{ blob, filename?, contentType? }`, the filename from `Content-Disposition` (`filename*` first). A non-2xx answer throws the server's `ApplicationError` (message = its own text), so an error page is never saved as a file: `HttpResponseReader.readFile({ response: await dataSource.request({ paths }) })`.
- `HttpResponseReader.readJson({ response, context })`: `null` for a 204 or an empty body, else the parsed value whatever the content type says. `HttpDataSource` reads through it.

A body that claims JSON and is not is a `502` whose message is `context`, the size of the body and its content type, never its content (a relaying server may pass the message on). `context` is where it happened, as for `toApplicationError`. Turning `null` into `[]` for a list stays with the client.

## See also

- [Relations & Includes](./relations) - eager loading, nested `scope` filters, many-to-many
- [Advanced Features](./advanced) - transactions, hidden properties, `shouldQueryRange`, performance, read retry
- [SoftDeletableRepository](./soft-deletable) - soft delete, restore, hard delete
- [Filter System](/references/base/filter-system/) - every `where` operator, ordering, pagination
- [Repositories Guide](/guides/core-concepts/persistent/repositories) - creating repositories step by step

**Files:**

- [`packages/kernel/src/base/repositories/core/abstract.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/kernel/src/base/repositories/core/abstract.ts) - neutral `AbstractRepository`
- [`packages/connectors/src/relational/core/repositories/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/core/repositories) - the engine-neutral relational ladder, where every verb is implemented
- [`packages/connectors/src/relational/postgres/repositories/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/relational/postgres/repositories) - the Postgres bindings, one subclass per neutral class
