---
title: Philosophy
description: What IGNIS provides on top of Hono, which runtimes it targets, and when to use it.
difficulty: beginner
---

# Philosophy

Once an API grows past a handful of routes, every team answers the same questions: how classes find each other, where database queries live, and how validation stays in sync with API docs. IGNIS adds one consistent structure on top of Hono so you do not invent it per project.

Think of Hono as a fast engine and chassis, and IGNIS as the wiring harness and dashboard built around it. You keep Hono's routing and middleware, and gain dependency injection, typed repositories, and OpenAPI generation.

## What IGNIS gives you

- **Standalone DI**: `@venizia/ignis-inversion` needs only `reflect-metadata`.
- **Clear layers**: Controller -> Service (optional) -> Repository -> DataSource (PostgreSQL, SQLite, Typesense, Meilisearch, or browser HTTP).
- **One schema**: Zod schemas drive both request validation and OpenAPI docs.
- **Artifact boot**: `@venizia/ignis-boot/auto` discovers decorated classes (`@controller`, `@service`, `@repository`, `@datasource`, `@component`, `@configuration`) and inlines them into single-file binaries.
- **Built-in guardrails**: Row-level `access` scopes, CRUD write-route checks, server-scoped search, and graceful shutdown signals.

## Built on

| Library | Role |
|---|---|
| [Hono](https://hono.dev/) | HTTP routing, middleware, `Context`, request IDs on `Bun.serve` |
| [@hono/zod-openapi](https://github.com/honojs/middleware/tree/main/packages/zod-openapi) and [Zod](https://zod.dev/) | Route definitions, request validation, OpenAPI |
| [Drizzle ORM](https://orm.drizzle.team/) | Table schemas, SQL queries, Zod schemas via `drizzle-zod` |
| [Casbin](https://casbin.org/) | Authorization policy enforcement (optional peer) |
| [jose](https://github.com/panva/jose) | JWT signing, verification, and JWKS |
| [Scalar](https://scalar.com/) and [Swagger UI](https://swagger.io/tools/swagger-ui/) | API reference UI (optional peers) |

## Runtimes

`@venizia/ignis` runs on **Bun >= 1.5 only**. `@venizia/ignis-inversion`, `@venizia/ignis-filter`, `@venizia/ignis-kernel`, `@venizia/ignis-worker`, browser-pure `@venizia/ignis-helpers` subpaths (`/core`, `/common`, `/uuid`, `/numeric`, `/temporal`, `/socket-io/client`), and connector entries without wire-protocol clients also run in browsers and Web Workers. See [Browser and Web Worker](../core-concepts/browser-and-web-worker).

## Maturity and fit

IGNIS is on the **0.5 (pre-1.0)** line: early stage, independent, with few community packages and no LTS releases. Expect breaking changes documented in the [changelog](/changelogs/) until 1.0.

Use IGNIS for medium or large Bun APIs (10+ endpoints) that want DI, typed repositories, auth, and OpenAPI together, or single-binary deploys. For a tiny 3-5 endpoint service, thin proxy, or webhook handler, plain Hono needs less setup.

## Next steps

- [Setup](./setup)
- [5-Minute Quickstart](./5-minute-quickstart)
- [Building a CRUD API](../tutorials/building-a-crud-api)
