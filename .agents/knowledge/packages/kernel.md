---
type: Package
title: kernel
description: The browser-pure half of the IGNIS framework - DI container, application lifecycle, REST controllers, the repository and datasource abstractions, and the authentication and authorization seams.
resource: packages/kernel
tags: [packages, kernel, browser, isomorphic, di]
---

<!-- okf:generated:contents start -->
**Contents**

- [What it owns](#what-it-owns)
- [Browser purity is the design constraint, and it is measured](#browser-purity-is-the-design-constraint-and-it-is-measured)
- [The seams core fills in](#the-seams-core-fills-in)
- [One default middleware stack](#one-default-middleware-stack)
- [Container and MetadataRegistry](#container-and-metadataregistry)
- [Typed route context](#typed-route-context)
- [Generated bulk routes take `where` in the query or the body](#generated-bulk-routes-take-where-in-the-query-or-the-body)
- [TEntityId (`base/models/`)](#tentityid-basemodels)
- [Repositories, datasources, and the query schemas](#repositories-datasources-and-the-query-schemas)
- [Recursive tree SQL moved to connectors](#recursive-tree-sql-moved-to-connectors)
- [EventBus (`base/events/`)](#eventbus-baseevents)
- [Auth seams](#auth-seams)
- [Gotchas](#gotchas)
- [Related](#related)
<!-- okf:generated:contents end -->

`@venizia/ignis-kernel` holds everything in the framework that needs neither a node builtin nor a
server-only peer, so the same kernel serves a Bun server and a browser Worker. It sits beside `boot`
in the dependency chain (`dev-configs -> inversion -> {filter, helpers} -> kernel -> core`)
and depends on `filter`, `helpers`, and `inversion`. `boot` is a sibling, not a link - neither
package depends on the other, and only `kernel` feeds `core` (`make core` needs `connectors`; `boot` is a devDependency an application declares for `AutoArtifacts`). Sitting
beside `boot` rather than after it is what keeps boot's node-only glob discovery out of the kernel
graph.

It ships **ES modules only** (`dist/esm/index.js`, one `exports` entry with `types` and `default`),
like `inversion`, `filter`, and `boot`. The browser-purity claim rests on it: a browser bundler takes
the ES build without a per-consumer pre-bundling workaround. `packages/core-server/src/index.ts` re-exports
the kernel barrel wholesale, so `@venizia/ignis` keeps its published name and its full public
surface: no consumer import changed when this package was carved out of core.

The package also has four browser-safe subpaths, one per role: `./component` (`BaseComponent`), `./provider` (`BaseProvider`), `./service` (`BaseService`, the `IService` type) and `./application` (`ArtifactApplication`, `IArtifactApplicationConfigs`). The root exports the same classes. None of them has `hono`, `@hono` or `drizzle-orm` in its bundle or its type declarations. A browser app imports from them and extends `ArtifactApplication` (no router, no Hono) instead of `RESTApplication`. `./metadata` is runtime-clean, but its TYPE declarations are leaky: type checking needs `hono`, `@hono/zod-openapi`, `drizzle-orm`, `jose` and `casbin` installed.

The package has more than one entry. The root barrel is 161 KB gzipped in a browser bundle and correctly so - it
carries the REST surface, and `base/controllers` needs zod. `./metadata` is 13.9 KB for the whole surface, 11.0 KB when a consumer names two symbols: the stereotypes,
the binding namespaces, `ArtifactTypes`/`BindingKey`/`MetadataRegistry`, for a consumer that
registers and resolves classes and never serves HTTP. `CoreBindings` is deliberately absent - the
namespaces are the GRAMMAR of a key, `CoreBindings` is one application's DICTIONARY, and a sibling
framework ships a class of the same name whose `APPLICATION_INSTANCE` is a different string.
`./repository` is 14.7 KB against `base/repositories`' 105.3 KB: `AbstractRepository`,
`AbstractDataSource`, `AbstractEntity`, the CRUD contract and the filter vocabulary, plus what a
repository on any transport raises and bounds itself by - `DEFAULT_LIMIT`, `DEFAULT_MAX_LIMIT`,
`RepositoryOperationScopes`, `SearchErrorCodes`,
`SchemaTypes` - without the OpenAPI layer. It loads with neither `hono` nor `@hono/zod-openapi`
installed (it used to reach `@hono/zod-openapi` through a barrel; the clean-install gate,
`make clean-install-kernel`, is what proves it now). It
exists because `AbstractDataSource` is engine-neutral - only `configure()` is required - so an HTTP
request to another server is a datasource in the same sense Drizzle-over-Postgres is one. It is listed export by export rather than
re-exporting `base/metadata`, because a sub-path is a surface someone decided on, not whatever a
directory grows into.

Weight is not purity: zod is browser-PURE, so the purity gate had nothing to say while one
`z.object()` at module load cost every consumer of `Container` 423 KB.
`src/__tests__/bundle/browser-weight.test.ts` bundles both entries and fails over 120 KB; it also fails when zod or zod-to-openapi reach `applications/rest.ts`. `RESTApplication` takes its routers from the internal `RouterFactories` (`applications/router-factory.ts`): plain `Hono` by default, `OpenAPIHono` once `controllers/rest/abstract.ts` has loaded and registered it; `ServerApplication` overrides the protected `createRouter()` to always build one.

## What it owns

Everything under `src/` was the engine-neutral half of `packages/core-server/src/base`:

| Subsystem | What lives there |
|---|---|
| `applications/` | `AbstractApplication` (container, config, lifecycle hooks), `RESTApplication` (adds the router, `registerArtifacts` - the index resolution behind it lives in `ArtifactIndexHelper`, `applications/artifact-index.ts`, internal - and the opt-in `configs.bootChecks.binding`: `doVerify` resolves every service and repository at the `verifyBindings` step and fails the boot with every broken key, `allowManual: false` rejects a hand registration inside `preConfigure`/`postConfigure` while `configs.artifacts` is set, `allowOverride: false` makes every artifact registration refuse an already-bound key) |
| `auth/` | The authentication and authorization seams - registries, middlewares, providers, policy builders |
| `components/` | `BaseComponent` and its `binding()` contract |
| `configurations/` | `BaseConfiguration` and the `@configuration({ after? })` artifact kind, drained at the `registerConfigurations` boot step - between `registerDefaultMiddlewares` and `registerDataSources`, so it is where a datasource or a component's inputs get settled. `ArtifactIndexHelper.sortConfigurationsTopologically` orders them by their declared `after` - the graph keyed by the class itself, so two same-named (minified) configurations are both kept - ties broken by class name, so an order that must survive minification belongs in `after`; an `after` naming a class that is not itself a registered configuration, and a dependency cycle, each throw naming what they found. `@provide` binds off a configuration the same as off a component, and lazily, so a provided key can be read long before the configuration's own turn |
| `controllers/` | `AbstractRESTController`, `BaseRESTController` (route helpers and the response helpers `respond({ context, format, payload, range? })` and `setListHeaders({ context, count } & ({ range } | { offset, total }))`, plus the exported `DataRange.toContentRange` - the one home of the `Content-Range` / `X-Response-Count` / `X-Response-Format` contract; `respond({ extra })` offers figures beside a list's rows (`ResponseExtra` in `rest/extras.ts` parses and resolves): plain `() => v` when named, `{ isDefault, compute }` always unless `-name`/`-*`, `{ keys, compute({ keys }) }` a group named `name(k,k)` - keys required, never "all", never a default (the union forbids `isDefault` on it, and resolve skips groups), matched against the declared list, never evaluated; `-name(keys)` is a 400. The client half - `HTTPExtraRequest.toHeader`, `TExtraRequest`/`TExtraResult` - lives in `/repository`; `HTTPResponseReader.readExtra` lives in `@venizia/ignis-helpers`. `readExtra` strips only `extra`: `body` is `{ count, data }` when the count was asked for in the body, the rows otherwise. Answers `{ data, extra }` (+`count`) and `x-response-extra` when anything ran, the unchanged body when nothing did, 400 on anything unknown or malformed; with `extra` it returns a promise, and every extra runs through an async wrapper so a synchronous throw beside a running one leaves no unhandled rejection; `format` is the `ResponseFormats` const class), `CRUDControllerFactory`, and `ReadableCRUDController.getBaseWhere({ context })` - the per-controller scope every read verb ANDs into the request filter as `{ and: [baseWhere, requestWhere] }`, public rather than protected because a generated controller's declaration cannot carry a protected member (TS4094) |
| `datasources/` | `AbstractDataSource` - the engine-neutral root with no SQL members |
| `events/` | `EventBus` - in-process, fire-and-forget domain event bus with per-registration retry |
| `metadata/` | The decorator layer: `@controller`, `@model`, `@datasource`, `@repository`, `@configuration`, `@inject`, the REST verbs, the RPC verbs |
| `middlewares/` | `EmojiFaviconMiddleware.create`, the not-found handler, and `RequestErrors` |
| `mixins/` | The mixin contracts (`IComponentMixin`, `IControllerMixin`, `IRepositoryMixin`, ...) that compose onto an application |
| `models/` | `AbstractEntity`, the model settings shape, and the `TEntityId` brand |
| `providers/` | `BaseProvider` |
| `repositories/` | `AbstractRepository`, the repository error codes, and the decorated query schemas |
| `request-context/` | `RequestContextRegistry` - the seam a server layer installs `hono/context-storage` into |
| `services/` | `BaseService` and the CRUD service base |

Alongside it: `src/common/` carries `BindingNamespaces`, `CoreBindings`, the kernel's error codes,
and `Statuses`; `src/helpers/inversion/` carries the kernel `Container` and `MetadataRegistry`;
`CoreErrorCodes`, `throwNotSupported` and the toggle reader are not the kernel's: see [inversion](/packages/inversion.md) and [helpers](/packages/helpers.md). The JSX and schema builders live in `base/controllers/common/` because they call `z.object()` at module load, which in a barrel pulls zod into any bundle that touches it.

## Browser purity is the design constraint, and it is measured

`scripts/checks/purity/manifest.ts` claims this package's whole published surface and derives its rows from
the `exports` map, so today the map resolves to `dist/esm/index.js` inside this package, and
whatever is added next. `make purity-kernel`
bundles it for `target: 'browser'` and fails on any node builtin or node global. Purity is a property
of the resolved graph, so the rule is about how peers are reached, not which peers are declared:
`drizzle-orm`, `casbin`, and `jose` are reached through `import type` only and never survive into the
bundle. `hono` and `@hono/zod-openapi` are real value imports and browser-safe, but only the ROOT
barrel reaches them - so every peer is declared optional in `peerDependenciesMeta`, including those
two. A non-optional peer the package never requires would force a `./metadata` consumer under npm 7+
or pnpm strict peers to install a server HTTP framework for decorators. Nothing is lost at install
time: `@venizia/ignis` declares `hono` and `@hono/zod-openapi` as REQUIRED peers, so a REST
application is still warned by the package it actually depends on. The gate reads `dist/`, so build before running it.

The probe grades a node-global read by whether it can throw, not by whether it uses optional
chaining. `globalThis.process?.env?.X` is a property read on an object that always exists, so it is
reported as `guarded` and stays green; `globalThis.process.env.X` and bare `process.env.X` are fatal.
Bare `process?.X` is only reported, because the probe matches bundled text and cannot see scope -
hono's `getColorEnabled` destructures `const { process } = globalThis` first, which is safe.

## The seams core fills in

`AbstractApplication` leaves one method deliberately inert, because a browser Worker has no `process` and no working
directory: `getProjectRoot()` returns an empty string and binds it. `ServerApplication` in core overrides it with the real
cwd. It stays a plain overridable method, so an application that overrides it keeps working.

`host` and `port` are NOT seams - they left the kernel entirely. `IApplicationConfigs` here declares
neither, `ServerApplication` resolves both in its own constructor, and `@venizia/ignis` re-exports
the widened `IServerApplicationConfigs` under the name `IApplicationConfigs` so a server application
still sees them. The kernel used to write `localhost:3000` into every Worker application's config.

The same split runs through the contracts: kernel `IApplication` declares only what EVERY host
implements, and `getServerHost`/`getServerPort`/`getServerAddress`/`start`/`stop` sit on
`@venizia/ignis`'s `IServerApplication`. `RESTApplication.server` is `{ hono }` alone - which runtime
is underneath and which socket is bound belong to `ServerApplication`.

## One default middleware stack

`RESTApplication.registerDefaultMiddlewares()` installs the registrations every host shares:
`requestId()` fed by `RequestIdGenerator`, the body limit (`configs.middlewares.bodyLimit`, 5 MiB when unset), the framework
error handler, and `notFoundHandler`. `WorkerApplication` inherits it untouched; `BaseApplication`
mounts the request frame BEFORE `super()` (`Bun.serve` carries the starter's async context into each request, so nothing may run ahead of it) and on the root router, for a request sent straight to it (a request already in its own frame keeps it), then adds `RequestTrackerComponent` and the favicon.
`buildErrorMiddleware()` is the one seam inside it, which core overrides to swap in the
`ErrorPrettier`-backed formatter; it feeds `config.error.environment` through as the middleware's
`environment` option, which is how a browser application declares the ambient environment it has no
`process.env` to read.

**The body limit is on by default.** Unset, `registerDefaultMiddlewares()` installs `BodyLimits.limiter` with `BodyLimits.DEFAULT_MAX_SIZE` (5 MiB) on every route; a configured `bodyLimit` replaces it, `enable: false` removes it, and the drift check (`assertBodyLimitUnchanged`) compares against the resolved default too. A route that takes larger bodies puts `BodyLimits.route({ maxSize })` in its `middleware`: the limiter is tagged with a registry symbol, the default limiter reads the tags of `context.req.matchedRoutes` and stands aside for a tagged route. The static-asset upload route tags itself (`maxFiles` files of `maxSize` plus framing). Bun's own `maxRequestBodySize` (128 MiB by default) still answers first when it is lower.

A route marked `BodyLimits.stream()` also skips the default limit, and `RequestSpyMiddleware` leaves its body unread
(`BodyLimits.isStreamed`). The marker bounds nothing: the route does. Every gRPC route carries it and limits each
message (`limits.maxMessageSize`, an `ISize`, default `BodyLimits.DEFAULT_MAX_SIZE`).

`configs.middlewares.bodyLimit` (`IMiddlewareConfigs`, `IBodyLimitOptions`) is the only middleware
config the framework installs by itself - every other key in `IMiddlewareConfigs` is a type only,
for an application's own `setupMiddlewares()`. Set and `enable !== false` (a missing `enable` still
applies it, fail-closed) installs `hono/body-limit` right after `requestId()`, ahead of every
middleware a host adds afterward, the request spy included. `maxSize` is an `ISize`; a size that is not finite, is negative or has an unknown unit throws at boot. `BodyLimits.route({ maxSize })` also takes a function of the request, resolved once before the body is read; a size it answers that is not one is a 500. Over the limit answers `RequestErrors.BODY_TOO_LARGE`
(`413 core.request.body_too_large`) unless `onError` is given.

A route whose `request.body.content` declares `multipart/form-data` or
`application/x-www-form-urlencoded` gets `FormBodyMiddleware.read` (`base/middlewares/form-body/`, not on any
barrel) appended LAST to its middleware chain, in `AbstractRESTController.buildRouteMiddlewares` -
after authenticate, authorize, and every application middleware. It parses the form through helpers'
`RequestReader.readForm` and caches the result, so the route's own validator reads the same `FormData` instead
of the stream, and never gets a chance to throw its own generic parse failure. Read here, a malformed
form is `RequestErrors.BODY_MALFORMED` - `400 core.request.body_malformed` - the same object as
helpers' `RequestBodyErrors.BODY_MALFORMED`, so every form parser in the stack throws one definition.

The error middleware's `classify()` reads `'statusCode' in error` to decide `INTENTIONAL` vs.
`UNEXPECTED` - a Hono `HTTPException` (from `@hono/zod-openapi`'s own validator, or thrown by hand)
carries its status on `.status`, which that check reads too, so a 4xx `HTTPException` renders as its
own status instead of a generic `500`.

`RequestContextRegistry` (`base/request-context/`) is the same idea for code that only wants to READ the request.
`resolve()` answers the request of the current execution frame (`Execution.current()` from helpers): inside a frame the
frame alone answers, so a job or a root frame has none. Outside every frame it calls the resolver a host set with
`setResolver` (`clearResolver` removes it). core-server sets none: it opens a frame per request.

`undefined` means THERE IS NO REQUEST CONTEXT - deliberately distinct from a context that carries no
user, which is what the caller reads off that context's own variables. The user-audit enrichers in
`connectors` are the reason: they raise a different error for each of the two, so a resolver that
collapsed them would change behaviour on a security-adjacent path. Same shape as
`RelationBuilderRegistry`, and the same motivation: one value import of the concrete implementation
would drag a node-only module into every graph that touches the kernel.

Port resolution rejects candidates on **validity, not falsiness** - `0` legitimately asks the
operating system for an ephemeral port.

## Container and MetadataRegistry

The kernel's `Container` extends the one from `inversion` and overrides `getMetadataRegistry()` to
return the kernel `MetadataRegistry` singleton, which is `inversion`'s registry plus five namespace
objects: `artifacts`, `models`, `datasources`, `repositories` and `controllers`. That is where the
model registry, the repository bindings, and datasource auto-discovery live.

| Namespace | Class | Members | Notes |
|---|---|---|---|
| `artifacts` | `ArtifactRegistry` (`src/helpers/inversion/registries/artifact.registry.ts`) | `register`, `get`, `has`, `list({ type?, namespace? })`, `provides`, `addProvide`, `types`, `reset` | Holds the discovery list, the registration options and the `@provide` methods, for built-in and `ArtifactTypes.define` types alike. `list({ namespace })` matches the namespace a class binds under (its own `binding.namespace`, else its type's). The decorators and `ArtifactIndexHelper` read it. A class is discovered when `register` records its options; there is no separate discover step. |
| `models` | `ModelRegistry` (`registries/model.registry.ts`) | `register`, `get({ name })`, `getBySchema`, `isShared`, `list`, `metadata({ target })`, `setMetadata`, `keyOf`, `relations({ entry })`, `authorize.principals`, `authorize.settings`, `remove`, `reset` | Holds the entry of each name, the entry of each table schema and the schemas two classes share. `list()` is a `ReadonlyMap`; `register` refuses a target that is not a class. `remove` and `reset` are for tests. |
| `datasources` | `DatasourceRegistry` (`registries/datasource.registry.ts`) | `attach`, `modelClasses`, `has`, `models`, `schema`, `setMetadata`, `metadata`, `reset` | Holds the model classes each datasource owns and what `@datasource` declared. `schema` is the old `buildSchema`. `reset` is for tests. |
| `repositories` | `RepositoryRegistry` (`registries/repository.registry.ts`) | `bind`, `binding({ target } \| { name })`, `setMetadata`, `metadata`, `reset` | Holds each repository's binding, by class and by name, and what `@repository` declared. `bind` also attaches the model to its datasource. |
| `controllers` | `ControllerRegistry` (`registries/controller.registry.ts`) | `setMetadata`, `metadata({ target })` | Holds what `@controller` declared. `setMetadata` merges over what the class already reads, parent included; `metadata` reads along the prototype chain. |
| `controllers.rest` | `RESTControllerRegistry` | `metadata`, `routes`, `route`, `has`, `addRoute` | `metadata` covers REST or transport-less controllers, `undefined` for gRPC. |
| `controllers.grpc` | `GRPCControllerRegistry` | `metadata`, `rpcs`, `rpc`, `has`, `addRPC` | `metadata` covers gRPC only. |

- Every registry is reached as `MetadataRegistry.getInstance().<namespace>`; there is one home per kind, no flat helpers.
- `addRoute` and `addRPC` copy the inherited Map before they write, so a subclass never changes its base.
- `modelClasses` returns a copy as an array.
- Removed flat helpers: `getArtifactMetadata`, `getDiscoveredArtifacts` and their kin; `getModelEntry`, `getAllModels`, `resolveModelKey` and the rest; `registerRepositoryBinding`, `getRepositoryBinding`, `getModels`, `buildSchema` and the rest; `getControllerMetadata`, `getRoutes`, `addRPC` and the rest.
- Removed stores: `modelRegistry`, `modelsBySchema`, `ambiguousSchemas`, `repositoryBindings`, `repositoryBindingsByClass`, `datasourceModels`.

`ArtifactTypes.define({ type, namespace, scope })` declares an application's own artifact type and returns its decorator (`(registration?) => injectable({ type, ...registration })`). Definitions live in a map anchored with `SingletonRealm` (key `artifact-type-definitions`, read through a true private static method of `ArtifactTypes`, so two kernel copies share them like the metadata registry), so `values()` and `isValid` keep answering for the seven built-in types; `definitionOf({ type })` reads one. It refuses a built-in type name and a built-in namespace (`BindingNamespaces.isBuiltIn`), a second definition of the same type with another namespace or scope, and two types in one namespace (`findByTag` could not tell them apart). `injectable` accepts a built-in or a defined type; `ArtifactNamespaces.resolve` falls back to the definition. `IArtifactIndex.custom` is `Record<type, classes>`: `ArtifactIndexHelper` chooses each type like a built-in field (`when`, `order`, de-duplication), `registerArtifacts` registers custom types after the services and before the controllers through the same private `registerArtifact` (namespace and default scope from the definition) and includes them in the collision check, and a type with no loaded definition throws naming the class. `ArtifactGroup.pick` takes `custom` as one kind. V1 is DI only: no start or stop hook per type.

| Item | Rule or fact |
|---|---|
| Key derivation | `ArtifactBindingKey` (exported from `/metadata`) is the one derivation of an artifact key: a pinned `binding`, or `<namespace>.<ClassName>` (`isDerived`). |
| Collision check | `registerArtifacts` runs `findDerivedCollisions` over every kind of ONE call: two DIFFERENT classes that derive one key throw - a minified build gives classes in different chunks one short name and the second binding would silently replace the first. |
| Where it does not run | Not at decoration and never in `Container.bind` (a deliberate rebind). |
| Not cross-checked | A hand registration after the call, or a second call, is not cross-checked. |
| Subclass override | A subclass registered AFTER its same-named parent is exempt - the override pattern (a service package extending a core repository under the core name, listed after it) - while a parent after its subclass still throws, since it would replace the subclass. |
| Hot reload | A hot reload that re-registers in the same process (a discovery app re-booting in a Vite Worker) re-decorates a same-named class and looks identical to a real collision - `bootChecks.allowDerivedKeyCollision: true` turns the failure into a warning there. |
| Hot reload flag | `bootChecks.allowHotReload` (default `false`) is for a development setup that re-evaluates modules. A class declared again with the same name and the same source text on the same key registers again even with `allowOverride: false`; two different classes ending on one key throw when at least one pinned it (a subclass pinning its parent's key passes). Off: no change. |
| Example flag | `examples/browser-bff` sets it from `import.meta.hot`. |
| Keyed by class | The repository->binding map and the datasource->models map are keyed by class (`repositories.binding({ target })` walks the prototype chain); the by-name API stays for name holders. |

The model registry is keyed by registered name (`@model({ name })`, else the class name; `ModelName.of`. `tableName` and a static `TABLE_NAME` are refused at decoration by `ModelName.assertCurrent`). The entry carries `table: { name, schema? }`, read from the entity's Drizzle table once
AND by schema object (`models.getBySchema`, a WeakMap). A schema claimed by a SECOND model drops
out of that map rather than answering with whichever registered last - two models over one drizzle
table would otherwise apply the wrong `properties.hidden`/`access`. A relation carries only its schema, and
a lookup by SQL table name missed every model whose name differed from its table name -
`include` then dropped its `properties.hidden` and `access`.

## Typed route context

`TContextOf<typeof CONFIG, Env?>` types `req.valid()` from a route config; `defineRoute` and `bindRoute().to` handlers
need no annotation. The helper types live in `base/controllers/common/types/context.internal.ts`, which no barrel
re-exports. Public signatures write the handler inline with `TContextOf`: naming an internal alias there breaks
declaration emit downstream (TS2883). An undeclared part, a wide config and an array of header schemas answer
`unknown`. `valid<T>()` stays as an overload; the lint rule `@venizia/typed-route-context` reports it where the
context is typed. `json()` is not typed against response schemas.

## Generated bulk routes take `where` in the query or the body

`PATCH /` (`updateBy`) and `DELETE /` (`deleteBy`) read `where` from the query or the JSON body -
a few hundred ids outgrow a URL (431 past ~16 KB). `resolveBulkWhere` answers 400 for both or
neither; in a `PATCH /` body `where` is reserved and stripped from a COPY of the validated data (hono
hands an override the same object). A model with a real `where` column keeps it - the body reserves
the name only when it is free. `DELETE /` declares NO body schema: declaring one makes
`@hono/zod-openapi` gate the media type, so a client sending `content-type: application/json` with no
body got 400 where it used to get 200 (measured). The handler reads the body itself; an application
that wants the Swagger editor names its own `routes.deleteBy.request.body`. Query schemas allow
`where` absent, so an override that reads only `valid('query')` gets `undefined` for a body-only
request - the repository refuses an empty `where` without `force` (400).

The `Container` constructor takes its logger through `BaseHelper`, which calls `LoggerFactory` from
`@venizia/ignis-helpers/core`. That factory is browser-pure and its default provider is the console,
which is what keeps the constructor - and everything extending it, which is every application -
browser-pure. A server host gets the provider the application chose, or Winston when `@venizia/ignis`
selects it at `initialize()`; a logger taken before that re-points on its next call.

## TEntityId (`base/models/`)

`TEntityId` is `string & { readonly [entityIdBrand]: never }` - a string a plain `string` will not
assign to, so passing a name, code or slug where an id belongs is a compile error rather than a
lookup that silently returns nothing. `EntityId.from({ value })` is the only way in.

- **It validates nothing.** `EntityId.from` is a cast plus a non-empty check; it does not verify the
  row exists or match a format. The value is making the conversion VISIBLE at each boundary. An
  empty string is refused because an id of `''` collapses a `where` clause to no condition.
- **It is opt-in per column** (`.$type<TEntityId>()`), never applied framework-wide, because Drizzle
  derives `$inferInsert` and `$inferSelect` from the same field: branding a column rejects every
  literal written against it - seeds, fixtures, path params - until each one converts.
- **`TEntityId | string` does not work, and this was measured.** A union restores the literals but
  makes a plain `string` assignable again, erasing the guarantee. This is the opposite of the
  `TIsoTimestamp` case in filter, where the union with `Date` is deliberate and correct.
- The brand key is a module-local `unique symbol` typed `never`, so no object satisfies the shape
  by accident or by hand - only the cast inside `EntityId.from` produces one.

## Repositories, datasources, and the query schemas

`AbstractRepository` extends `BaseHelper`, declares every verb abstract, and resolves its datasource
and entity lazily: the datasource comes from the constructor or a setter, the entity from
`@repository` metadata on first access, and the `@model` settings are memoized with `null` as the
not-yet-resolved marker because `undefined` is itself a valid resolved value. Every connector chain
in core descends from it - see [repository hierarchy](/architecture/repository-hierarchy.md).

`@repository` takes a `type` from `RepositoryTypes` (`base/repositories/common/constants.ts`), and the
metadata type is a union discriminated on it (`TRepositoryMetadata`):

- `MODEL` is the default when `type` is omitted. `model` is required at decoration, and both the model
  binding and the datasource injection are registered.
- `REMOTE` refuses `model`. Only the datasource injection is registered, so no model binding
  exists and the datasource discovers no schema through it. `HTTPRepository` subclasses use it.
- `RAW` takes the same path as `REMOTE`, for a repository that runs the datasource's own queries
  (SQL on a SQL-only engine). A model-less repository only needs `IBaseRepository` (`{ dataSource }`),
  which `application.repository()` and `artifacts.repositories` accept and the capability contracts (`IReadableRepository` and the other single-capability interfaces) extend; `IRepository` extends it too.
- `validateRepositoryMetadata` (`base/metadata/persistents/repository/validate.ts`) mirrors the union for JavaScript
  callers, unknown `type` included. A bare `@repository()` on a subclass inherits the parent's `type`.
- Keep the values only in `RepositoryTypes`. Tests and messages reference the constant, never
  the literal.

`CRUDControllerFactory.registerRepositoryInjection({ target, factoryName, repositoryName })`
(`base/controllers/factory/controller.ts`, kernel root and `@venizia/ignis`) is the one home
of the factory injection: `repositories.<repositoryName>` at constructor parameter 0, `isOptional:
false`, recorded through `MetadataRegistry.setInjectMetadata` because Bun drops parameter decorators
in some configurations. An empty name throws `[<factoryName>] Invalid repository name`.
`CRUDControllerFactory.build` and connectors' `SearchControllerFactory.build` both call it. An own `@inject` at
parameter 0 in a subclass wins.

The CRUD factory's DEFAULT write bodies leave out the keys of the model's `settings.properties.stamped`
(`CRUDControllerFactory` reads it from the model metadata, like repositories read `properties.hidden`), and the two
update bodies also leave out `id` - `RouteConfigResolver.toWriteBodySchema` in
`base/controllers/factory/definition.ts`. Without `stamped` the list is `AuditFields.values()` (`createdBy`,
`modifiedBy`, `createdAt`, `modifiedAt`, `deletedAt`), whatever the engine; a search collection that keeps a
writable `createdAt` declares `stamped: []`. A key the schema does not hold is ignored.

- Nothing to leave out returns the entity schema by identity, so a refinement or an OpenAPI name
  survives. A refined or transformed schema that needs an omission throws, naming
  `routes.<route>.request.body`.
- Zod strips a left-out key, so a client gets no 422 - except on a `z.strictObject` schema, which
  `.omit()` keeps strict.
- The three write bodies are built for every controller, `readonly` ones included; the `updateBy`
  default is built only without a custom body.
- `deletedAt` stays writable on purpose: it is soft-delete state, not a stamp.

`PersistableCRUDController.assertNonEmptyUpdate({ scope, data })` refuses an update whose validated
body is empty - `{}`, a `where` alone, or only keys the body schema strips - with
`RequestErrors.NOTHING_TO_UPDATE` (400, `core.request.nothing_to_update`), before the repository runs.
`updateById` and `updateBy` call it; it applies to custom bodies too.

`OpenAPISchema.idParams<T>(opts: { idType: T })` and `AuthModelColumn.buildUser<T>` (core-server)
require `idType` and index a constant map by it, so the type follows the option with no cast. An
optional option with a default cannot be typed that way: `T | 'number'` does not index to the `T`
entry. Pinned by `kernel/src/__tests__/models/id-params-types.test.ts` and
`core-server/src/__tests__/models/auth-user-columns.test.ts`.

The public helper functions of the kernel are static methods of classes: `OpenAPIResponse`
(`jsonContent`, `jsonResponse`, `errorResponses`, `htmlContent`, `htmlResponse`), `OpenAPISchema`
(`requiredString`, `idParams`), `TypedContext.as`, `DataRange`
(`build`, `toContentRange`), `EntityId` (`from`),
`RequestDomainResolver` (`readDeclarative`, `resolveRequestDomain`),
`InjectableConfig.pickRegistrationOptions`, `EmojiFaviconMiddleware.create`,
`CRUDControllerFactory.registerRepositoryInjection`, and
`RouteConfigResolver` holds the route-config resolvers. The old function names are not exported:
`devz codemod namespace-functions --write` moves a caller to the class form, from the table in
`packages/dev-configs/src/cli/codemod/namespace-functions/mappings/kernel.ts`, and
`src/__tests__/package/namespace-mapping.test.ts` fails if an old name comes back. The decorators, the middleware DSL
(`authenticate`, `authorize`, `notFoundHandler`) and the mixin
factories stay functions. The datasource type guard is `DataSourceRoot.isDataSourceClass`.

`OpenAPIResponse.errors()` (`base/models/common/schemas.ts`) is the one home of the
`4XX`/`5XX` pair; `OpenAPIResponse.json`, `OpenAPIResponse.html` and core-server's
static-asset definitions spread it. `ErrorSchema`
carries the refId `ErrorResponse`: two copies of it (two installed copies) merge into one component, an
`.extend()` documents as `allOf`, and a consumer schema with the same refId silently resolves to the
framework's.

Inversion's `MetadataRegistry.setInjectMetadata` is copy-on-write: the first write to a class copies
the list it inherits. It used to write into the parent's list found through the prototype chain, so
a subclass's `@inject` rewrote its parent's list and every sibling subclass inherited the change.

`@repository` does not rely on that. `registerDataSourceInjection` (`base/metadata/persistents/repository/injection.ts`)
copies the inherited list itself before writing parameter 0, because the kernel's inversion range
still admits 0.2.0-23. Without the copy, a subclass naming its own `dataSource` moves its parent
repository onto that datasource. The CRUD and search factories do rely on inversion's copy, so
inversion releases with the kernel.

`base/repositories/query-schemas/` is where the filter schemas become server schemas. `filter` builds
them with plain `zod` so a browser can use them; this module imports `@hono/zod-openapi` for its
side effect (patching `.openapi()` onto the shared prototype) and calls
`QuerySchemaFactory.build({ decorate })` to re-export the documented versions under the original names.
Server code must import them from here, never from `@venizia/ignis-filter/schemas` - the undecorated
instances validate identically and document nothing.

`IModelSettings.access` (`helpers/inversion/common/types/model.ts`) is the model-settings surface for
a per-request row scope. `resolve()` returns one of three states, and the order they are checked in
is the whole safety property: a `TWhere` ANDs in; the exact symbol `ScopeFilters.UNRESTRICTED`
(`base/repositories/common/constants.ts`) applies no scope for THIS call, checked before the
null/undefined branch so a resolver that merely forgets a `return` cannot land there by accident;
null/undefined falls through to `onMissing` (default `deny`). `ScopeFilters.UNRESTRICTED` exists
because `onMissing` is declared once per MODEL and cannot express a per-USER bypass (an internal
operator) without also unscoping every ordinary user whose `resolve()` returns nothing - the same
reasoning `DATA_SOURCE_BRAND` uses for `Symbol.for`, so a caller cannot forge the value from a
request body, query string, or header. The kernel only declares the shape; `RelationalBaseRepository`
in `connectors` is what enforces it - see [connectors](/packages/connectors.md) for the enforcement,
the `restore()` interaction with `shouldSkipDefaultFilter`, the write-path boundary (filter-shaped
scope only, not per-row or polymorphic ownership), and the search-repository gap.

## Recursive tree SQL moved to connectors

`RecursiveTreeSQL`, `RecursiveTreeDirections`, `IRecursiveTreeOptions` and `TRecursiveTreeDirection`
are no longer in this package. They value-import `drizzle-orm` (`is`, `sql`, `PgTable`,
`SQLiteTable`), which the kernel reaches through `import type` only, so they live in
`@venizia/ignis-connectors` beside the relational tier - see [connectors](/packages/connectors.md).
`@venizia/ignis` still exports them from its root.

## EventBus (`base/events/`)

In-process, fire-and-forget domain event bus. `publish()` never blocks and never throws; each
registered handler dispatches on its own `queueMicrotask` and retries independently. Delivery is
at-least-once, so `IEventHandler.handle` must be idempotent.

- **Jitter is always on, not a knob.** Every retry delay uses `RetryJitterModes.FULL`, which
  decorrelates a shared-resource pile-up hardest (many handlers retrying the same lock wake up
  spread across a window instead of at the same instant on every round).
- **Retry timing is per `register()` call, not per event.** `register({ name, handler, retry? })`
  accepts `retry: { maxAttempts, baseDelay }` (`baseDelay` is an `IDuration`); omitting it reproduces the fixed defaults
  (`EventDispatchRetry.MAX_ATTEMPTS = 3`, `BASE_DELAY` = 100 ms) unchanged.
- **Both numbers are bounded, and register() throws rather than clamps.** `maxAttempts` is capped at
  `EventDispatchRetry.MAX_ATTEMPTS_CEILING` (10); the total backoff window (computed without jitter,
  since jitter only shrinks it) is capped at `MAX_TOTAL_WINDOW_MS` (30,000ms) - nothing awaits a
  dispatch, so an unbounded window would hold a handler's resources (e.g. a database connection)
  with nobody watching.
- **`handler` is a tagged union, not a bare binding key.** `EventHandlerTypes.BINDING_KEY` (`{ type,
  key }`) resolves through the container on every retry attempt, so rebinding the key reaches a
  dispatch already in flight; `EventHandlerTypes.FUNCTION` (`{ type, fn }`) captures `fn` as a
  closure at `register()` time, so a rebind has nothing to reach. The tag makes the caller's choice
  explicit at the call site, so pairing the wrong field with a `type` is a compile error there.
- **The bus is only as type-safe as `TPayloadMap`, and a map built from computed keys off a plain
  object literal SILENTLY DEGRADES.** Without `as const` the key has type `string`, which produces an
  index signature, so `keyof TPayloadMap` is `string` and `register`/`publish` accept any name. It
  compiles clean and nothing reports it. A `static readonly` on a class keeps its literal type, so one
  map can be sound while its neighbour is not. Detect it with a control line
  (`// @ts-expect-error` on a bogus key): tsc reporting the directive as UNUSED means the map
  degraded. Pinned in `__tests__/events/payload-map-typing.test.ts`.
- `IEventHandler.handle` returns `TValueOrPromise<void>`, so a synchronous handler needs no
  fabricated promise; a synchronous throw is caught the same as a rejected promise because
  `dispatch`'s own `execution` callback is `async`.

## Auth seams

`AbstractAuthRegistry` is the shared shape behind the strategy registry and the enforcer registry:
descriptors keyed by name, each bound into the container as a singleton under a namespaced key. On
top of it sit the authenticate and authorize middlewares, their providers, the request-domain
resolver, and the grant, permission, and policy builders that serialize into Casbin rows. The
concrete `AuthenticateComponent` and `AuthorizeComponent` stay in core. See
[authentication](/architecture/authentication.md) and
[Casbin authorization](/architecture/authorization-casbin.md).

## Gotchas

- `base/middlewares` is exported from the base barrel deliberately, not by accident: core's own
  application base and request-spy middleware read `REQUEST_ID_KEY` and register `RequestErrors`
  across the package boundary the split introduced.
- Application code should keep importing from `@venizia/ignis`. Install this package directly only
  when you want the framework skeleton WITHOUT the server layer - the browser case.
- `make build` type-checks `src` and `src/__tests__` before emitting, so a type error in a test blocks
  the production build. See [build system](/process/build-system.md).

## Related

- [core](/packages/core-server.md)
- [filter](/packages/filter.md)
- [inversion](/packages/inversion.md)
- [Controller system](/architecture/controller-system.md)
- [Application lifecycle](/architecture/application-lifecycle.md)
- [Binding key namespaces](/conventions/binding-key-namespaces.md)
