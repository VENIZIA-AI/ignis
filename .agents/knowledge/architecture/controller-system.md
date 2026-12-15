---
type: Architecture
title: Controller system
description: How IGNIS controllers wrap OpenAPIHono routers and the three ways to declare routes on them.
resource: packages/kernel/src/base/controllers
tags: [architecture, controllers, rest, hono, openapi]
---

<!-- okf:generated:contents start -->
**Contents**

- [The class hierarchy](#the-class-hierarchy)
- [Three ways to declare a route](#three-ways-to-declare-a-route)
- [The CRUD controller factory](#the-crud-controller-factory)
- [Route authentication](#route-authentication)
- [Mounting](#mounting)
- [The decorator-semantics trap](#the-decorator-semantics-trap)
- [Related](#related)
<!-- okf:generated:contents end -->

An IGNIS controller owns an `OpenAPIHono` router. It does not wrap Hono behind an abstraction - it
holds a real router instance, registers real Hono routes on it, and the application mounts that
router onto the root router at the controller's path. There is no per-request framework layer between
Hono and your handler.

**REST is the framework's default behavior, not a component you opt into.** `RestComponent` is merely
the internal mechanism `registerControllers()` uses to mount REST routers; REST is what an IGNIS
application does unless `configs.transports` says otherwise. Do not model it as extractable.

## The class hierarchy

- `AbstractRestController extends BaseHelper` - owns `router: OpenAPIHono`, `path`, `definitions`,
  `isConfigured`; resolves the path from `@controller` metadata (falling back to constructor options)
  and throws by class name if neither supplies one; integrates the authenticate/authorize middlewares
  into route configs.
- `BaseRestController extends AbstractRestController` - the recommended base. Adds the concrete
  `bindRoute` / `defineRoute` / `defineJSXRoute` implementations plus `measure()`.

`AbstractRestController`, `BaseRestController`, `CrudControllerFactory` and the CRUD tiers all live in
`@venizia/ignis-kernel`, under `packages/kernel/src/base/controllers`. gRPC is the one tier left in
core, at `packages/core-server/src/base/controllers/grpc`, where a parallel `AbstractGrpcController` /
`BaseGrpcController` pair sits: its peers are loaded through `node:module`, so it can never
be browser-pure. `packages/core-server/src/base/controllers/index.ts` re-exports the kernel
barrel, so `@/base/controllers` and the `@venizia/ignis` root entrypoint still resolve every moved
symbol.

How an RPC runs: [gRPC request path](/architecture/grpc-request-path.md).

## Three ways to declare a route

**Decorator style** - `@api`, or the method-specific `@get`, `@post`, `@put`, `@patch`, `@del`, which
are thin wrappers that fill in `method`. They record the route config against the method name in the
metadata registry; the controller's `configure()` later turns each into a real route.

```typescript
@controller({ path: '/users' })
export class UserController extends BaseRestController {
  constructor(
    @inject({ key: BindingKeys.build<UserService>({ key: 'services.UserService' }) }) private userService: UserService,
  ) { super({ scope: UserController.name }); }

  @get({ configs: { path: '/', responses: { 200: { /* zod schema */ } } } })
  async find(context) { /* ... */ }
}
```

**Imperative style** - `defineRoute({ configs, handler, hook? })` registers config and handler in one
call, straight onto the router.

**Fluent style** - `bindRoute({ configs })` returns an object whose `.to({ handler })` completes the
registration. Useful when the config is computed separately from the handler.

All three converge on `this.router.openapi(routeConfigs, handler)`. Route configs are
`@hono/zod-openapi` `createRoute` shapes, so schemas are Zod, validation is generated from them, and
the OpenAPI document derives from the same source rather than being hand-maintained alongside it.

`configure()` registers routes in four passes, ordered by path **shape** rather than by source
order: decorator routes with no path parameter first, then whatever `binding()` registers, then the
routes a generated CRUD controller brings (`bindDefaultRoutes()`), then decorator routes carrying a
path parameter last. Hono matches in registration order, so a `/{id}` route registered early would
shadow a sibling literal route such as `/count`. A route declared inside `binding()` therefore
always sits between the two decorator passes, and a custom static path there wins over the generated
`/{id}`. A generated controller's `binding()` is empty: do not call `super.binding()` in a subclass.

## The CRUD controller factory

`CrudControllerFactory.build({ repository, authenticate, authorize, isStrict, routes })` generates a
fully typed CRUD controller from a repository class. The entity comes from the class's
`@repository({ model })` metadata (a class or a thunk, which is how circular model imports are
broken). The path is only on `@controller({ path })` of the subclass; the name is the class name.
`routes` is the whole list: a route that is listed exists (`true`, or a config with its own
`authenticate`, `authorize` and `request`), one that is not listed does not. `CrudRoutes.READ` lists
the four read routes. `restoreById` (`POST /{id}/restore`) and `restoreBy` (`POST /restore`, `where`
in the query) are listed like the others and are checked against the UPDATE scope; the types refuse
them for a repository class without both restore methods, and the build throws as a backstop. The row types come from the repository class: `AbstractRepository` carries the phantom markers `$inferData` and `$inferPersist` (as an entity does), `TRepositoryDataObject` and `TRepositoryPersistObject` read them, and the generated constructor takes `AbstractRepository<TDataObject, TPersistObject, any>`, so `this.repository` and the payloads are typed with the exact table row or search document. Under
the factory sit `AbstractCrudController`, `ReadableCrudController` and `PersistableCrudController`,
mirroring the read/write split on the repository side.

The default create and update bodies leave out the keys of the model's `properties.stamped` (default
`AuditFields.values()`: the audit keys and `deletedAt`) and an update body never carries `id`; see
[kernel](/packages/kernel.md). A factory of your own injects its
repository through `CrudControllerFactory.registerRepositoryInjection`.

The factory generates NO body-filter twin of `find` or `count`. `POST /find` and `POST /count`
shipped in `@venizia/ignis@0.2.1-2` and were removed the same day as a security defect: the twin
called the shared read directly, so a subclass that overrode `find()` or `count()` - where an
application scopes rows by tenant through a service - changed only the GET, and the POST read every
row. A body-filter read is written by hand next to its GET and passes the parsed filter to the same
code. Do not reintroduce a generated twin without routing it through the overridable method.

## Route authentication

A route is public only with no `authenticate`. One that names no strategy (`strategies` empty, absent or not a list,
`{ skip: true }` on a raw config included) throws when the route is built, over REST
(`AbstractRestController.buildRouteMiddlewares`) and over gRPC. `RouteConfigResolver.resolveAuthenticate` answers
`undefined` for `{ skip: true }` and for nothing configured, which is what the CRUD, search and static asset factories
rely on; the auth controller leaves `authenticate` out of a public sign-up.

## Mounting

`RestComponent.binding()` scans `controllers.*` bindings, skips anything whose metadata says the
transport is gRPC or IPC, requires a non-empty `path` (throwing by binding key if absent), resolves the
instance, awaits `instance.configure()`, then `router.route(metadata.path, instance.getRouter())`.
Like the rest of the lifecycle it re-scans excluding what it already configured, so a controller
bound by another controller's configuration still gets mounted.

## The decorator-semantics trap

Route decorators are legacy (`experimentalDecorators`) decorators: the runtime must call them with
`(prototype, methodName, descriptor)`. A runtime that compiles decorator syntax with TC39 semantics
calls them with `(method, context)` instead - there is no prototype to attach metadata to, so **the
route is never registered and the endpoint silently 404s**.

`DroppedRouteDecorators.isLegacyCall` detects the wrong call shape and records the dropped decorator;
`DroppedRouteDecorators.report` warns once per process at `configure()` time (not at import time -
importing a module must stay free of side effects). If routes 404 for no visible reason, look for
that warning: the cause is `experimentalDecorators` missing from the tsconfig **the runtime actually
resolves**, and a tsconfig whose `extends` chain the runtime cannot resolve is discarded whole.

## Related

- [Application lifecycle](/architecture/application-lifecycle.md)
- [Component model](/architecture/component-model.md)
- [Repository hierarchy](/architecture/repository-hierarchy.md)
- [Gotchas](/conventions/gotchas.md)
