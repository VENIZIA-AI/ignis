# Base Abstractions

Core classes that power every IGNIS application - from the application container to repositories and datasources.

> [!IMPORTANT] Persistence aliases on the root barrel
> `@venizia/ignis` re-exports the PostgreSQL connector for convenience: `BaseDataSource` aliases `BasePostgresDataSource`, and `BaseEntity` / `BasePostgresEntity` alias `BaseRelationalEntity`. Other engines (`sqlite`, `typesense`, `meilisearch`, `http`) and the neutral relational/search tiers live on `@venizia/ignis-connectors/*` subpaths - see [Connectors](./connectors).

## Core classes

| Class | Purpose | Extends |
|---|---|---|
| `BaseApplication` | Server entry point, DI container, boot lifecycle | `ServerApplication` -> `RESTApplication` -> `AbstractApplication` -> `ArtifactApplication` |
| `BaseRESTController` | REST/HTTP route handlers | `AbstractRESTController` |
| `BaseGRPCController` | ConnectRPC / gRPC route handlers (`@venizia/ignis/grpc`) | `AbstractGRPCController` |
| `BaseService` | Injectable business logic | `BaseHelper` |
| `BaseProvider` | Factory for runtime instantiation | `BaseHelper` |
| `BaseComponent` | Pluggable feature modules | `BaseHelper` |
| `BaseDataSource` (`BasePostgresDataSource`) | PostgreSQL connection ownership | `AbstractPostgresDataSource` -> `BaseRelationalDataSource` -> `AbstractRelationalDataSource` -> `AbstractDataSource` |
| `BaseEntity` (`BaseRelationalEntity`) | Drizzle table model definition | `AbstractEntity` |
| `DefaultCRUDRepository` | Full PostgreSQL CRUD operations | `DefaultRelationalRepository` -> ... -> `AbstractRepository` |
| `ReadableRepository` | Read-only PostgreSQL operations | `ReadableRelationalRepository` -> `RelationalBaseRepository` -> `AbstractRepository` |

## Section index

- **Application & DI:** [Application](./application) | [Bootstrapping](./bootstrapping) | [Dependency Injection](./dependency-injection) | [Providers](./providers) | [Components](./components) | [Secrets & Vault](./secrets)
- **Transport & Logic:** [REST Controllers](./controllers) | [gRPC Controllers](./grpc-controllers) | [Middlewares](./middlewares) | [Services](./services)
- **Persistence:** [Connectors](./connectors) | [Models & Enrichers](./models) | [DataSources](./datasources) | [Repositories](./repositories/) | [Filter System](./filter-system/)

## `@venizia/ignis-kernel` entry points

Server applications normally import from `@venizia/ignis`. Browser bundles and tools that do not serve HTTP or OpenAPI import from a lightweight `@venizia/ignis-kernel` subpath instead - none of these subpaths require `hono`, `@hono/zod-openapi`, `zod`, or `drizzle-orm`:

| Subpath | Exports |
|---|---|
| `@venizia/ignis-kernel` | Full runtime-neutral kernel including `RESTApplication`, controllers, and repositories |
| `@venizia/ignis-kernel/metadata` | Stereotype decorators (`service`, `component`, `configuration`, `injectable`, `provide`, `model`, `datasource`, `repository`, `controller`, `inject`), `ControllerTransports`, `ArtifactGroup`, `BindingNamespaces`, `ArtifactNamespaces`, `ArtifactTypes`, `BindingKey`, `MetadataRegistry` |
| `@venizia/ignis-kernel/repository` | `AbstractRepository`, `AbstractDataSource`, `DataSourceRoot`, `AbstractEntity`, CRUD contract interfaces, `DataRange`, `HTTPExtraRequest`, `DEFAULT_LIMIT`, `DEFAULT_MAX_LIMIT`, `RepositoryOperationScopes`, `RepositoryTypes`, `SearchErrorCodes`, `SchemaTypes`, `RequestFilterParts`, filter types |
| `@venizia/ignis-kernel/application` | `ArtifactApplication` |
| `@venizia/ignis-kernel/component` | `BaseComponent` |
| `@venizia/ignis-kernel/provider` | `BaseProvider` |
| `@venizia/ignis-kernel/service` | `BaseService` |
| `@venizia/ignis-kernel/statuses` | `Statuses`, `CommonStatuses` |

`CoreBindings` is intentionally excluded from `/metadata` (it stays on the root barrel) so consumers with their own application binding dictionary never collide on key names.

## Class hierarchy

```text
ArtifactApplication (@venizia/ignis-kernel/application)
└── AbstractApplication
    └── RESTApplication
        ├── ServerApplication -> BaseApplication (@venizia/ignis)
        └── WorkerApplication (@venizia/ignis-worker)

AbstractDataSource (@venizia/ignis-kernel/repository)
├── AbstractRelationalDataSource -> BaseRelationalDataSource
│   ├── AbstractPostgresDataSource -> BasePostgresDataSource (alias: BaseDataSource)
│   └── AbstractSqliteDataSource -> BaseSqliteDataSource
├── AbstractSearchDataSource -> BaseSearchDataSource
│   ├── TypesenseDataSource
│   └── MeilisearchDataSource
└── DataSourceRoot -> HTTPDataSource (@venizia/ignis-connectors/http)

AbstractEntity (@venizia/ignis-kernel/repository)
└── BaseRelationalEntity (aliases: BaseEntity, BasePostgresEntity)
    └── BaseSqliteEntity

AbstractRepository (@venizia/ignis-kernel/repository)
├── RelationalBaseRepository -> Readable -> Persistable -> Default -> SoftDeletable
├── SearchBaseRepository -> ReadableSearchRepository -> ... -> DefaultSearchRepository
└── HTTPRepository (@venizia/ignis-connectors/http)
```

### Relational repository bindings

Each SQL engine binds every rung with a sibling subclass (`DefaultCRUDRepository` extends `DefaultRelationalRepository`, not `PersistableRepository`):

| Neutral (`@venizia/ignis-connectors/relational`) | PostgreSQL (`@venizia/ignis` or `/postgres`) | SQLite (`/sqlite`) |
|---|---|---|
| `RelationalBaseRepository` | `PostgresBaseRepository` | `SqliteBaseRepository` |
| `ReadableRelationalRepository` | `ReadableRepository` | `ReadableSqliteRepository` |
| `PersistableRelationalRepository` | `PersistableRepository` | `PersistableSqliteRepository` |
| `DefaultRelationalRepository` | `DefaultCRUDRepository` | `DefaultSqliteRepository` |
| `SoftDeletableRelationalRepository` | `SoftDeletableRepository` | `SoftDeletableSqliteRepository` |

`BaseRelationalDataSource` and `RelationalBaseRepository` resolve only from `@venizia/ignis-connectors/relational` (never from `@venizia/ignis` or `@venizia/ignis-connectors/postgres`). `BaseRelationalEntity` is also re-exported from the PostgreSQL subpath alongside its `BaseEntity` and `BasePostgresEntity` aliases.

## See also

- [Connectors](./connectors) - Multi-engine architecture and subpaths
- [Application Guide](/guides/core-concepts/application/) - Building and booting an app
- [Persistent Layer](/guides/core-concepts/persistent/) - Data modeling and queries
