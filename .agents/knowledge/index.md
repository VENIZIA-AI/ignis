---
okf_version: "0.2"
---

# IGNIS knowledge

<!-- okf:generated:contents start -->
**Contents**

- [Start here](#start-here)
- [Packages](#packages)
- [Architecture](#architecture)
- [Conventions](#conventions)
- [Process](#process)
- [Examples](#examples)
- [Reference](#reference)
- [Maintaining this bundle](#maintaining-this-bundle)
<!-- okf:generated:contents end -->

Curated knowledge about the IGNIS framework, for agents and for humans. Start here rather than
re-deriving the project from the source each session.

**The code is ground truth.** These concepts are curated prose over the code. When the two disagree,
the code wins and the concept is a bug - fix it.

Served over MCP by `atlas`, which `vulcan project sync` registers in each machine's `.mcp.json`; it runs VULCAN's atlas
(`bun node_modules/.bin/vulcan atlas mcp --root .`). `search` with `corpus: "knowledge"` finds a concept,
`get` reads one by the id a search hit returned. Outside this repo the same server is `@venizia/vulcan-atlas`.

## Start here

| Concept | What it answers |
|---|---|
| [What is IGNIS](/overview/what-is-ignis.md) | What this is and why it exists |
| [Onboarding](/overview/onboarding.md) | First day here, in order |
| [Monorepo layout](/overview/monorepo-layout.md) | What lives where |
| [Build, run, test](/overview/build-run-test.md) | How to actually run things |
| [Design decisions](/overview/design-decisions.md) | The non-obvious choices, and why |
| [Gotchas](/conventions/gotchas.md) | The traps that cost real time |

## Packages

The framework ships nine packages, built in dependency order.

| Package | Role |
|---|---|
| [core-server](/packages/core-server.md) | The server framework, published as `@venizia/ignis` |
| [core-worker](/packages/core-worker.md) | The browser BFF: an IGNIS application inside a dedicated Worker |
| [kernel](/packages/kernel.md) | The browser-pure half: DI, lifecycle, controllers, repositories, auth seams |
| [connectors](/packages/connectors.md) | Relational and search tiers, with engines behind sub-paths |
| [boot](/packages/boot.md) | The artifact scanner, `AutoArtifacts`, the Bun and Vite plugins and the build stamp |
| [filter](/packages/filter.md) | The query filter language and its schemas |
| [inversion](/packages/inversion.md) | The standalone IoC container |
| [helpers](/packages/helpers.md) | Production utility modules |
| [dev-configs](/packages/dev-configs.md) | Lint presets for bun lint, house rules, and TypeScript config |

## Architecture

How the pieces fit.

- [DI container](/architecture/di-container.md) - bindings, scopes, injection rules
- [Application lifecycle](/architecture/application-lifecycle.md) - the startup sequence
- [Artifact registration](/architecture/boot-lifecycle.md) - stereotype -> generated index -> configs.artifacts -> registerArtifacts step
- [Component model](/architecture/component-model.md) - what a component is and how it wires
- [Server info component](/architecture/server-info.md) - the public server-time route and the rule that keeps it safe to publish
- [Controller system](/architecture/controller-system.md) - the route APIs over Hono
- [gRPC request path](/architecture/grpc-request-path.md) - one RPC from either port to the controller
- [gRPC native port](/architecture/grpc-native-port.md) - the node:http2 listener
- [gRPC errors](/architecture/grpc-errors.md) - which errors keep their code over RPC
- [gRPC timeouts and shutdown](/architecture/grpc-timeouts-and-shutdown.md) - idle lifting, the Bun limit, stop order
- [Repository hierarchy](/architecture/repository-hierarchy.md) - abstract to CRUD, plus mixins
- [DataSource hierarchy](/architecture/datasource-hierarchy.md) - the connector and driver seams
- [Transactions](/architecture/transactions.md) - commit, rollback, and connection safety
- [Filter system](/architecture/filter-system.md) - operators, JSON paths, the dual query API
- [Relational connector](/architecture/relational-connector.md) - the engine-neutral SQL tier
- [SQLite connector](/architecture/sqlite-connector.md) - the second SQL engine, and what it refuses
- [Typesense search connector](/architecture/search-typesense.md) - the search branch
- [Authentication](/architecture/authentication.md) - strategies and the token seam
- [Casbin authorization](/architecture/authorization-casbin.md) - scoped RBAC
- [Object storage](/architecture/object-storage.md) - what a signature covers, the three upload paths, and why a POST policy is not a presigned PUT
- [Error handling flow](/architecture/error-handling-flow.md) - throw to HTTP response

## Conventions

How the code is written. Read before writing any.

- [Options objects](/conventions/options-objects.md)
- [Callback dependencies](/conventions/callback-dependencies.md)
- [Coding style](/conventions/coding-style.md)
- [Error handling](/conventions/error-handling.md)
- [Const classes](/conventions/const-classes.md)
- [Async style](/conventions/async-style.md)
- [Narrowing authority](/conventions/narrowing-authority.md)
- [Binding key namespaces](/conventions/binding-key-namespaces.md)
- [Testing conventions](/conventions/testing-conventions.md)
- [Docs writing style](/conventions/docs-writing-style.md)
- [Gotchas](/conventions/gotchas.md)

## Process

How the work gets done.

- [Build system](/process/build-system.md)
- [Testing](/process/testing.md)
- [Debugging](/process/debugging.md)
- [Git workflow](/process/git-workflow.md)
- [Release and publish](/process/release-publish.md)
- [Adding a component](/process/adding-a-component.md)
- [Adding a helper](/process/adding-a-helper.md)
- [Splitting a hub file by topic](/process/splitting-a-hub-file.md)
- [Updating the wiki](/process/updating-the-wiki.md)

## Examples

Runnable apps. [vert](/examples/vert.md) is the production-grade reference implementation;
[5-mins-qs](/examples/5-mins-qs.md) is the smallest thing that runs.

[vert](/examples/vert.md) ·
[rpc-api-server](/examples/rpc-api-server.md) ·
[rpc-client-app](/examples/rpc-client-app.md) ·
[5-mins-qs](/examples/5-mins-qs.md) ·
[grpc-test](/examples/grpc-test.md) ·
[socket-io-test](/examples/socket-io-test.md) ·
[websocket-test](/examples/websocket-test.md) ·
[supabase](/examples/supabase.md) ·
[typesense-search](/examples/typesense-search.md) ·
[pglite-quickstart](/examples/pglite-quickstart.md) ·
[sqlite-quickstart](/examples/sqlite-quickstart.md) ·
[browser-bff](/examples/browser-bff.md)

## Reference

Curated lookups:

- [Glossary](/reference/glossary.md) - the vocabulary
- [Key source files](/reference/key-source-files.md) - where to look first
- [External links](/reference/external-links.md) - npm, wiki, upstream docs

Generated from source - never hand-edited, run `make okf-gen`:

- [Source map](/reference/source-map.md) - subsystems and file counts
- [Components catalog](/reference/components.md)
- [Helpers catalog](/reference/helpers.md)
- [Binding keys](/reference/binding-keys.md)
- [Makefile targets](/reference/makefile-targets.md)

## Maintaining this bundle

Change a fact in the code and update its concept in the same change.
A bundle that drifts is worse than none, because it is believed.

`make okf-check-strict` validates it: frontmatter, links, docs style, one concept per package and example,
and freshness of everything generated. `make okf-coverage` reports the gaps. Neither is a commit
gate - the bundle is re-verified against the code by running knowledge sync periodically.
