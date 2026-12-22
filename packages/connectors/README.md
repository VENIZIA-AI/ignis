<h1 align="center"><a href="https://ignis.venizia.ai"><img src="https://ignis.venizia.ai/readme/ignis-connectors.webp" alt="@venizia/ignis-connectors - One repository contract over PostgreSQL, SQLite, search engines and HTTP."></a></h1>

Read and write your data in one way, whatever stores it. This package puts PostgreSQL, SQLite, the
search engines Typesense and Meilisearch, and other IGNIS servers behind the same repository classes
and the same filters. SQL goes through Drizzle.

It is part of the IGNIS framework. `@venizia/ignis` already gives you the PostgreSQL part; import
every other part from this package. Install it alone when you want the connectors without the server,
for example in a browser Worker.

## Install

For Postgres through `pg`:

```bash
bun add \
  @venizia/ignis-connectors \
  @venizia/ignis-kernel \
  drizzle-orm \
  drizzle-zod \
  hono \
  @hono/zod-openapi \
  pg
```

Every peer is optional. Each entry point needs its own set - see the list in
[Entry points](#entry-points).

## Example

Declare the tables with Drizzle first. `ModelFactory.defineEntity` turns each table into an entity,
and a relation points at a table, not at another entity class:

```typescript
import {
  datasource,
  model,
  repository,
} from '@venizia/ignis-kernel';
import {
  BasePostgresDataSource,
  DefaultCRUDRepository,
  PostgresIdEnricher,
  many,
  ModelFactory,
  one,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import {
  NodePostgresDriver,
} from '@venizia/ignis-connectors/postgres/node-postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

export const authorTable = pgTable('Author', {
  ...PostgresIdEnricher.generateColumnDefs({
    id: { dataType: 'string' },
  }),
  name: text('name').notNull(),
});

export const postTable = pgTable('Post', {
  ...PostgresIdEnricher.generateColumnDefs({
    id: { dataType: 'string' },
  }),
  authorId: text('author_id')
    .notNull()
    .references(() => authorTable.id),
  title: text('title').notNull(),
});

@model()
export class Author extends ModelFactory.defineEntity({
  table: authorTable,
  relations: () => ({
    posts: many(postTable, { relationName: 'author' }),
  }),
}) {}

@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => ({ author: one(authorTable) }),
}) {}

@datasource({ driver: NodePostgresDriver })
export class BlogDataSource
  extends BasePostgresDataSource<{
  connectionString: string;
}> {
  constructor() {
    super({
      name: BlogDataSource.name,
      config: {
        connectionString: 'postgres://localhost/blog',
      },
    });
  }

  override configure(): void {
    this.client = new Pool(this.settings);
  }

  override getConnectionString(): string {
    return this.settings.connectionString;
  }
}

@repository({ model: Author, dataSource: BlogDataSource })
export class AuthorRepository extends DefaultCRUDRepository<
  typeof authorTable
> {}

@repository({ model: Post, dataSource: BlogDataSource })
export class PostRepository extends DefaultCRUDRepository<
  typeof postTable
> {}

const dataSource = new BlogDataSource();
dataSource.configure();

const authors = new AuthorRepository(dataSource);
const found = await authors.find<
  TEntityObject<typeof Author>
>({
  filter: {
    where: { name: 'Ada' },
    include: [{ relation: 'posts' }],
  },
});
console.log(found[0]?.posts?.map((post) => post.title));
```

Notice what you did not write:

- `one(authorTable)` has no `fields` or `references`. It reads them off the one foreign key from
  `Post` to `Author`. With two keys to the same table, it throws and names them, so you write
  `fields`/`references` for that relation.
- `many(postTable, { relationName: 'author' })` pairs with the `one()` named `author` on `Post`.
- The datasource has no schema. It collects the tables from every `@repository` bound to it.
- `PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } })` gives a text primary key filled with a UUID v7. The enrichers are classes (`Postgres*Enricher`, `Sqlite*Enricher`); the old function names (`generateIdColumnDefs`, ...) are removed.

A class that extends `BaseRelationalEntity` with a hand-written static `schema` still works. Both
styles can live in one application.

## Entry points

- `@venizia/ignis-connectors`: The engine-neutral tiers: `BaseRelationalDataSource`, `BaseRelationalEntity`, `ModelFactory`, the relational repository chain, `RelationalMigrationRunner`, `RecursiveTreeSQL`, and the search tier. Peers: `drizzle-orm`, `drizzle-zod`, `hono`, `@hono/zod-openapi`.
- `/relational`: The engine-neutral SQL tier alone; a datasource for an engine that only runs SQL extends its `AbstractRelationalDataSource`. Peers: `drizzle-orm`, `drizzle-zod`, `hono`, `@hono/zod-openapi`.
- `/postgres`: `BasePostgresDataSource`, `DefaultCRUDRepository` and its chain, `ModelFactory`, `one`, `many`, the column helpers, `IsolationLevels`, `RecursiveTreeSQL`. Peers: `drizzle-orm`, `drizzle-zod`, `hono`, `@hono/zod-openapi`.
- `/postgres/node-postgres`: `NodePostgresDriver`. Peers: `drizzle-orm`, `pg`.
- `/postgres/postgres-js`: `PostgresJsDriver`. Peers: `drizzle-orm`, `postgres`.
- `/postgres/pglite`: `PGliteDriver` - Postgres in WASM, in memory or in the browser's OPFS. Peers: `drizzle-orm`, `@electric-sql/pglite`.
- `/postgres/supabase`: `SupabaseRLS`, `PoolerModes`, `SupabasePooler`, and the Supabase role and table helpers. Peers: `drizzle-orm`.
- `/sqlite`: `BaseSqliteDataSource`, `DefaultSqliteRepository` and its chain, `ModelFactory`, `RecursiveTreeSQL`. Peers: `drizzle-orm`, `drizzle-zod`, `hono`, `@hono/zod-openapi`.
- `/sqlite/libsql`: `LibSQLDriver`. Peers: `drizzle-orm`, `drizzle-zod`, `hono`, `@hono/zod-openapi`, `@libsql/client`.
- `/search`: The engine-neutral search tier: `BaseSearchDataSource`, `BaseSearchEntity`, `DefaultSearchRepository` and its chain.
- `/search/controllers`: `AbstractSearchController`, `SearchControllerFactory`. Peers: `hono`, `@hono/zod-openapi`.
- `/typesense`: `TypesenseDataSource`, `TypesenseConnector`, `TypesenseQueryDialect`, plus everything in `/search`. Peers: `typesense`.
- `/typesense/controllers`: The same search controllers as `/search/controllers`. Peers: `hono`, `@hono/zod-openapi`.
- `/meilisearch`: `MeilisearchDataSource`, `MeilisearchConnector`, `MeilisearchQueryDialect`. Peers: `meilisearch`.
- `/http`: `HTTPDataSource` and `HTTPRepository` - read another IGNIS server's REST routes with the same filter vocabulary.
- `/testing`: Test-only: `RepositoryDouble`, `TransactionDouble`, `PostgresTransactionDouble`, `SqliteTransactionDouble`; never imported from a production barrel.

The root entry imports no driver and no engine client. A driver loads only when you import its
entry and name its class in `@datasource({ driver })`.

### Search controllers

`SearchControllerFactory.build` generates `POST /search` and `POST /multi-search`. It needs `authenticate`
(a config with no strategy and no `skip` throws when the controller is built), and each route you list is a
toggle:

```typescript
import { Authentication } from '@venizia/ignis-kernel';
import {
  SearchControllerFactory,
} from '@venizia/ignis-connectors/typesense/controllers';

const BaseSearchController =
  SearchControllerFactory.build({
    repository: ArticleRepository,
    // or { skip: true } to open the routes
    authenticate: {
      strategies: [Authentication.STRATEGY_JWT],
    },
    // a route that is absent or off is not served
    routes: { search: { use: true } },
    query: {
      fixed: { queryBy: ['title'] },
      allow: { tuning: ['typoTokensThreshold'] },
    },
  });
```

`modes: { raw: { use: true } }` serves `mode: 'raw'` and multi-search over HTTP. `query` sets what the server
decides for a query, and `response` reshapes the hits. See the
[Typesense guide](https://ignis.venizia.ai/guides/core-concepts/persistent/search-typesense) for each option.

## Where it sits

Depends on `@venizia/ignis-kernel`, `@venizia/ignis-filter`, `@venizia/ignis-helpers` and
`@venizia/ignis-inversion`. Used by `@venizia/ignis`, whose root re-exports `/postgres`. Every other sub-path is imported from this
package, so an app that uses one lists `@venizia/ignis-connectors` as a dependency.

## Links

- [Connectors](https://ignis.venizia.ai/references/base/connectors)
- [Models](https://ignis.venizia.ai/guides/core-concepts/persistent/models) and [relations](https://ignis.venizia.ai/references/base/repositories/relations)
- [Postgres drivers and Supabase](https://ignis.venizia.ai/guides/core-concepts/persistent/postgres-drivers), [PGlite](https://ignis.venizia.ai/guides/core-concepts/persistent/pglite), [SQLite](https://ignis.venizia.ai/guides/core-concepts/persistent/sqlite)
- [Typesense](https://ignis.venizia.ai/guides/core-concepts/persistent/search-typesense), [Meilisearch](https://ignis.venizia.ai/guides/core-concepts/persistent/search-meilisearch)
- [Changelog: define an entity from its table](https://ignis.venizia.ai/changelogs/2026-09-19-define-entity)
- [Changelog: an HTTP connector](https://ignis.venizia.ai/changelogs/2026-09-17-an-http-connector)
- [All changelogs](https://ignis.venizia.ai/changelogs/)

MIT licensed - see [LICENSE.md](https://github.com/VENIZIA-AI/ignis/blob/main/LICENSE.md).

---

<p align="center">
  <a href="https://venizia.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://venizia.ai/assets/logo-white.svg">
      <img src="https://venizia.ai/assets/logo.svg" alt="VENIZIA" height="28">
    </picture>
  </a>
  <br>
  <sub>@venizia/ignis-connectors is part of IGNIS, built and maintained by <a href="https://venizia.ai">VENIZIA</a>.</sub>
</p>
