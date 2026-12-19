# Philosophy

A REST API that grows past a handful of endpoints needs somewhere for its code to live: how
classes find each other, where data access sits, how a route is validated and documented. IGNIS
provides that on top of Hono. The structure is part of the framework (dependency injection, a layered shape,
generated OpenAPI docs), so each team doesn't invent its own.

## What IGNIS gives you

- A standalone dependency injection container (`@venizia/ignis-inversion`), with `@inject`,
  singleton and transient scopes, and constructor injection. It is a small package with one
  dependency, `reflect-metadata`, and it imports nothing else from IGNIS.
- A layered shape: Controller -> Service (optional) -> Repository -> DataSource -> a database. The
  database is PostgreSQL (three drivers, PGlite included) or SQLite. Search engines (Typesense,
  Meilisearch) and a browser-side HTTP connector plug in behind the same repository contract.
- Request validation and OpenAPI docs generated from the same Zod schema, so they can't drift
  apart.
- A decorator-driven artifact system. `@controller`, `@service`, `@repository` and `@datasource`
  mark your classes, and the application registers them at boot, before `preConfigure()`. You pick
  how the list is built:
  - `ignis-artifacts generate` writes an index file at build time. It needs no plugin, and
    `ignis-artifacts check` fails CI when the file is stale.
  - `@venizia/ignis-boot/auto` needs no file. A Bun plugin scans `src` when the application starts
    (the first start parses the sources; the result is cached, so later starts skip the scan) and
    inlines the list when you build a binary.

  Neither mode enforces a file-naming convention. See [Bootstrapping](../core-concepts/application/bootstrapping).
- Access control in the repository, not in each route: a row scope with a write guard, query
  defaults, and a CRUD controller that refuses to boot when a write route would inherit a read-only
  authorize. See [What IGNIS offers today](#what-ignis-offers-today).

IGNIS aims for guided flexibility: sensible conventions, with an override for every one of them.

## Performance

IGNIS runs on Hono, so routing and middleware are Hono's. The repository holds no benchmark, so
this page states no throughput, startup or memory figures. Measure your own workload before you
decide; the layers above Hono (injection, validation, repositories) cost something that depends on
what your endpoints do.

## What IGNIS is built on

| Project | What IGNIS uses it for |
|---|---|
| [Hono](https://hono.dev/) | The HTTP engine: routing, middleware, `Context`, request IDs; served by `Bun.serve` |
| [@hono/zod-openapi](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and [Zod](https://zod.dev/) | Route definitions, request validation, the OpenAPI document |
| [Drizzle ORM](https://orm.drizzle.team/) | Table schemas, SQL, relations, and Zod schemas from tables (`drizzle-zod`) |
| [Casbin](https://casbin.org/) | Policy enforcement for authorization (optional peer) |
| [jose](https://github.com/panva/jose) | JWT signing and verification, JWKS |
| [Scalar](https://scalar.com/) and [Swagger UI](https://swagger.io/tools/swagger-ui/) | The API reference page (optional peers) |

## Runtimes

| Where | Runtime |
|---|---|
| Server (`@venizia/ignis`) | Bun >= 1.5 |
| `inversion`, `filter`, `kernel`, `worker`, and the `connectors` entries that need no wire-protocol client (not `node-postgres`, `postgres-js` or `typesense`) | Also a browser or Web Worker |
| `helpers` | The root is server-only; `/core`, `/common`, `/uuid`, `/numeric`, `/temporal` and `/socket-io/client` run in a browser |

A browser entry bundles with plain `vite build`, no Node polyfill. The CI purity gate fails when an
entry reaches a Node builtin. See [Using IGNIS in a Browser or Web Worker](../core-concepts/browser-and-web-worker).

## What IGNIS offers today

These are the pieces a multi-tenant API needs.

| Need | What IGNIS gives you |
|---|---|
| Keep a caller inside its own rows | An `access` scope on the model; creates and updates are checked against it |
| Write to shared rows | `write.sharedRows` in the model's `access` scope |
| Default filters and limits per model | `query.filter` and `query.limit` in the model settings |
| Safe CRUD controllers | `CRUDControllerFactory.build` refuses to boot when a listed write route would inherit a read-only `authorize` |
| Scoped search | `SearchControllerFactory.build({ scope })` applies the scope on the server |
| Closed search routes | `SearchControllerFactory.build` requires `authenticate`; `modes.raw` is off until `{ use: true }` |
| Clean shutdown | `installShutdownSignals()` stops the application on SIGTERM and SIGINT |
| Code in a browser or worker | The browser-pure entries and the `worker` package |

The `access` scope is described in [Model settings](../core-concepts/persistent/model-settings).

## Maturity, honestly

| Aspect | State |
|---|---|
| Version line | 0.5, pre-1.0: a patch release can carry a breaking change, labeled in the [changelog](/changelogs/) with how to migrate |
| Production ready | Early stage |
| Backing | Independent |
| Components | Built in: authentication, authorization, API reference, gRPC, health check, mail, request tracker, server info, Socket.IO, static assets, WebSocket |
| Community packages | Few |
| LTS | None yet |

The framework is young. Choosing it today trades a mature ecosystem for a structured server framework that compiles to a single Bun executable. You don't get a large plugin ecosystem, many community packages or an LTS release yet, and the API keeps moving until 1.0.

## When to use IGNIS, and when not to

| Situation | Verdict | Why |
|---|---|---|
| Medium API, 10-100 endpoints | Yes | Structure prevents spaghetti code |
| Any team size, solo to large | Yes | The same patterns scale either way |
| Want dependency injection with a small container | Yes | `@venizia/ignis-inversion` stands alone |
| Need a database, auth, and OpenAPI docs | Yes | All built in, ready to use |
| Bun-first development | Yes | Native Bun support, single-binary builds |
| Growing out of a plain Hono project | Yes | Same foundation, incremental migration |
| 3-5 endpoints, solo developer | Maybe | Start with Hono; migrate later if it grows |
| Quick prototype or MVP | No | Plain Hono gets you to a first endpoint faster |
| Simple proxy or webhook handler | No | The structure is overhead you don't need |

Plain Hono is also the better fit when you're learning web development from scratch or deploying to
the edge, where every millisecond of cold start counts.

## Next steps

1. [Set up your machine](./setup): install Bun and, if you want one, a database.
2. [5-minute quickstart](./5-minute-quickstart): generate a project and run it.
3. [Complete installation](../tutorials/complete-installation): build the same project by hand.
4. [Build a CRUD API](../tutorials/building-a-crud-api): add a database and a full resource.
