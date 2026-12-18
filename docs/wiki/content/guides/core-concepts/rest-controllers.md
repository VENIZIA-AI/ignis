# REST Controllers

REST controllers handle incoming HTTP requests and return JSON responses -- they are your API endpoints. This is the default transport in IGNIS and covers the majority of use cases.

> **Deep Dive:** See [REST Controllers Reference](../../references/base/controllers.md) for the complete API.

## Creating a REST Controller

Extend `BaseRESTController` and use decorators to define routes:

```typescript
import {
  BaseRESTController,
  controller,
  get,
  OpenAPIResponse,
  TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor() {
    // scope is used for logging; path can be omitted if @controller provides it
    super({ scope: UserController.name });
  }

  // binding() is abstract: leave it empty when every route uses a decorator.
  override binding() {}

  @get({
    configs: {
      path: '/',
      responses: OpenAPIResponse.json({
        description: 'A list of users',
        schema: z.array(z.object({ id: z.string(), name: z.string() })),
      }),
    },
  })
  getAllUsers(context: TRouteContext) {
    return context.json([{ id: '1', name: 'John Doe' }], HTTP.ResultCodes.RS_2.Ok);
  }
}
```

Notice that `binding()` stays empty when every route uses a decorator, because the base class declares it abstract. The path is resolved from the `@controller` decorator metadata first, then falls back to the constructor `path` option.

## Controller Lifecycle

Controllers have a simple and predictable lifecycle managed by the application.

| Stage                | Method              | Description                                                          |
| :------------------- | :------------------ | :------------------------------------------------------------------- |
| **1. Instantiation** | `constructor(opts)` | The DI container creates the controller and injects its dependencies |
| **2. Configuration** | `configure()`       | The application calls `configure()`, which registers the routes      |

`super()` initializes the internal `OpenAPIHono` router. The `path` is resolved from `@controller` decorator metadata, falling back to the constructor option.

`configure()` invokes `binding()` (for manual routes) and `registerRoutesFromRegistry()` (for decorator routes). It is **idempotent**: calling it again has no effect after the first call.

## Defining Routes with Decorators

The preferred form is `bindRoute` in `binding()` (see [Manual Route Definition](#manual-route-definition-bindroute-preferred)); `defineRoute` and the decorators below are equally supported. A decorator sits directly on the method that handles the route. It is declarative, keeps the config next to the handler, and provides **full type safety** for your request parameters, query, body, and even the response.

:::tip Type Safety without Boilerplate
For decorator-based routes, you do not need to explicitly annotate the return type with `TRouteResponse`. TypeScript will automatically infer and validate the return type against the OpenAPI response schema you define in your `configs`. This gives you full type safety with less code.
:::

### HTTP Method Decorators

`IGNIS` provides a decorator for each common HTTP method:

- `@get(opts)`
- `@post(opts)`
- `@put(opts)`
- `@patch(opts)`
- `@del(opts)`
- `@api(opts)` (a generic decorator where you specify the method in the `configs`)

The `opts` object contains a `configs` property that defines the route's path, request validation, and OpenAPI response schemas.

**Example using decorators with `ROUTE_CONFIGS` and full type inference:**

For optimal organization and type safety, define your route configurations in a constant with `as const`. This allows TypeScript to precisely infer the types for your request data and expected responses within your handler methods.

```typescript
import {
  BaseRESTController,
  controller,
  get,
  post,
  OpenAPIResponse,
  TRouteContext,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

// Define route configs as const for type inference
const TestRoutes = {
  GET_DATA: {
    path: '/',
    responses: OpenAPIResponse.json({
      description: 'A simple message',
      schema: z.object({ message: z.string(), method: z.string() }),
    }),
  },
  CREATE_ITEM: {
    path: '/',
    request: {
      body: OpenAPIResponse.jsonContent({
        description: 'Request body for creating an item',
        schema: z.object({ name: z.string(), value: z.number().int().positive() }),
      }),
    },
    responses: OpenAPIResponse.json({
      description: 'Created item',
      schema: z.object({ id: z.string(), name: z.string(), value: z.number() }),
    }),
  },
} as const; // Crucial for strict type inference!

@controller({ path: '/my-items' })
export class MyItemsController extends BaseRESTController {
  constructor() {
    super({ scope: MyItemsController.name });
  }

  @get({ configs: TestRoutes.GET_DATA })
  getData(context: TContextOf<typeof TestRoutes.GET_DATA>) {
    // The request is validated against the route's schemas; `context` is typed from the route config
    return context.json(
      { message: 'Hello from decorator', method: 'GET' },
      HTTP.ResultCodes.RS_2.Ok,
    );
  }

  @post({ configs: TestRoutes.CREATE_ITEM })
  createItem(context: TContextOf<typeof TestRoutes.CREATE_ITEM>) {
    // `body` has the type of the route's body schema
    const body = context.req.valid('json');

    // The response body is not checked against the config's response schema
    return context.json(
      {
        id: 'some-uuid',
        name: body.name,
        value: body.value,
      },
      HTTP.ResultCodes.RS_2.Ok,
    );
  }
}
```

## Manual Route Definition: `bindRoute` (Preferred)

`bindRoute({ configs }).to({ handler })` in the controller's `binding()` method is the preferred way to define a route: the handler's context is inferred from `configs`, so it needs no annotation. `defineRoute` (one call, same inference) and the decorators stay supported and documented.

### `bindRoute` vs `defineRoute` vs Decorators: Quick Comparison

| Aspect                   | `bindRoute` (preferred)                                 | `defineRoute`                                      | Decorators (`@get`, `@post`, `@api`)                  |
| :----------------------- | :------------------------------------------------------ | :------------------------------------------------- | :---------------------------------------------------- |
| **Syntax**               | `bindRoute({ configs }).to({ handler })` in `binding()` | `defineRoute({ configs, handler })` in `binding()` | A decorator on the handler method                     |
| **Handler context type** | Inferred from `configs`                                 | Inferred from `configs`                            | Written by you: `TContextOf<typeof RouteConfigs.KEY>` |
| **Organization**         | Config and handler registered in one place              | Same                                               | Route config next to the handler                      |
| **Use Case**             | Any route, including dynamic or conditional ones        | A single inline route                              | Declarative controllers                               |

### When to Use Manual Route Definition

Manual route definition (`bindRoute` first) fits:

- **Dynamically generating routes** based on configuration (e.g., loading routes from a database)
- **Organizing all routes** for a controller within a single method if you prefer centralized route declarations
- **Conditional route registration** (e.g., enabling/disabling routes based on feature flags)
- **Developers who prefer non-decorator syntax**

You override the `binding()` method in your controller and use `this.bindRoute` or `this.defineRoute` to register your endpoints.

### `bindRoute` vs `defineRoute` vs Decorators: Quick Comparison

| Aspect                   | `bindRoute` (preferred)                                 | `defineRoute`                                      | Decorators (`@get`, `@post`, `@api`)                  |
| :----------------------- | :------------------------------------------------------ | :------------------------------------------------- | :---------------------------------------------------- |
| **Syntax**               | `bindRoute({ configs }).to({ handler })` in `binding()` | `defineRoute({ configs, handler })` in `binding()` | A decorator on the handler method                     |
| **Handler context type** | Inferred from `configs`                                 | Inferred from `configs`                            | Written by you: `TContextOf<typeof RouteConfigs.KEY>` |
| **Organization**         | Config and handler registered in one place              | Same                                               | Route config next to the handler                      |
| **Use Case**             | Any route, including dynamic or conditional ones        | A single inline route                              | Declarative controllers                               |

### When to Use Manual Route Definition

Manual route definition (`bindRoute` first) fits:

- **Dynamically generating routes** based on configuration (e.g., loading routes from a database)
- **Organizing all routes** for a controller within a single method if you prefer centralized route declarations
- **Conditional route registration** (e.g., enabling/disabling routes based on feature flags)
- **Developers who prefer non-decorator syntax**

You override the `binding()` method in your controller and use `this.bindRoute` or `this.defineRoute` to register your endpoints.

### `defineRoute`

Use this method for defining a single API endpoint with all its configurations and handler. Leave the handler's parameter unannotated: `context.req.valid()` is typed from `configs`.

```typescript
import { Authentication, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

// ... inside the binding() method

const GetUsersRoute = {
  path: '/',
  method: 'get',
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  responses: OpenAPIResponse.json({
    description: 'List of all users',
    schema: z.array(z.object({ id: z.number(), name: z.string() })),
  }),
} as const;

this.defineRoute({
  configs: GetUsersRoute,
  handler: (context) => {
    return context.json([{ id: 1, name: 'John Doe' }], HTTP.ResultCodes.RS_2.Ok);
  },
});
```

### `bindRoute`

The preferred form: `bindRoute({ configs }).to({ handler })` registers the route in two steps. Its handler is typed from `configs`, so the context parameter needs no annotation. `defineRoute` below takes the same pieces in one call.

```typescript
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { z } from '@hono/zod-openapi';

// ... inside the binding() method

const GetUserByIdRoute = {
  path: '/{id}',
  method: 'get',
  request: { params: z.object({ id: z.string() }) },
  responses: OpenAPIResponse.json({
    description: 'A single user',
    schema: z.object({ id: z.string(), name: z.string() }),
  }),
} as const;

this.bindRoute({
  configs: GetUserByIdRoute,
}).to({
  handler: (context) => {
    const { id } = context.req.valid('param'); // typed from request.params
    return context.json({ id: id, name: 'John Doe' }, HTTP.ResultCodes.RS_2.Ok);
  },
});
```

## `CRUDControllerFactory` for CRUD Operations

For standard CRUD (Create, Read, Update, Delete) operations, `IGNIS` provides a `CRUDControllerFactory` that can generate a full-featured controller for any given entity. This significantly reduces boilerplate code.

```typescript
// src/controllers/configuration.controller.ts (Example from @examples/vert)
import { ConfigurationRepository } from '#src/repositories';
import { controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';

const BASE_PATH = '/configurations';

// The entity comes from @repository({ model }) on ConfigurationRepository.
const _Controller = CRUDControllerFactory.build({
  repository: ConfigurationRepository,
  isStrict: { path: true, requestSchema: true },
  routes: {
    ...CRUDRoutes.READ,
    create: true,
    updateById: true,
    updateBy: true,
    deleteById: true,
    deleteBy: true,
  },
});

// No constructor: the container injects the repository class. The path is only here.
@controller({ path: BASE_PATH })
export class ConfigurationController extends _Controller {}
```

`CRUDControllerFactory.build` sets up the routes you list in `routes`, with schemas taken from the entity of the repository. A route that is not listed does not exist. `CRUDRoutes.READ` lists the first four:

| Route Name    | Method   | Path            | Description                                                            |
| :------------ | :------- | :-------------- | :--------------------------------------------------------------------- |
| `count`       | `GET`    | `/count`        | Get the number of records matching a filter.                           |
| `find`        | `GET`    | `/`             | Retrieve all records matching a filter.                                |
| `findById`    | `GET`    | `/{id}`         | Retrieve a single record by its ID.                                    |
| `findOne`     | `GET`    | `/find-one`     | Retrieve a single record matching a filter.                            |
| `create`      | `POST`   | `/`             | Create a new record.                                                   |
| `updateById`  | `PATCH`  | `/{id}`         | Update a single record by its ID.                                      |
| `updateBy`    | `PATCH`  | `/`             | Update multiple records matching a `where` filter.                     |
| `deleteById`  | `DELETE` | `/{id}`         | Delete a single record by its ID.                                      |
| `deleteBy`    | `DELETE` | `/`             | Delete multiple records matching a `where` filter.                     |
| `restoreById` | `POST`   | `/{id}/restore` | Restore a soft-deleted record (a repository with the restore methods). |
| `restoreBy`   | `POST`   | `/restore`      | Restore the soft-deleted records matching a `where` in the query.      |

:::info Customization
The `CRUDControllerFactory` is highly customizable. You can override the Zod schemas for any of the generated routes to add, remove, or modify fields for request validation and response shapes. You can also configure other behaviors, like making delete operations return the deleted records.

For a full list of customization options, see the [**Deep Dive: `CRUDControllerFactory`**](../../references/base/controllers.md#crudcontrollerfactory) documentation.
:::

### `defineJSXRoute` (Server-Side Rendered HTML)

Use this method for routes that render HTML pages using JSX components. This is perfect for building server-side rendered web applications.

```typescript
import { OpenAPIResponse } from '@venizia/ignis';

// ... inside the binding() method

this.defineJSXRoute({
  configs: {
    path: '/',
    method: 'get',
    description: 'Home page',
    responses: OpenAPIResponse.html({
      description: 'HTML home page',
    }),
  },
  handler: (context) => {
    const user = { name: 'John Doe' };
    return context.html(<HomePage user={user} />);
  },
});
```

**Key Points:**

- The handler **must** return `context.html()` with a JSX component
- JSX routes automatically include HTML content-type in OpenAPI documentation
- Views are typically organized in `src/views/` directory
- Components can be reused across multiple pages

**Example View Component:**

```typescript
// src/views/pages/home.page.tsx
import type { FC } from '@venizia/ignis-helpers';
import { MainLayout } from '../layouts/main.layout';

interface HomePageProps {
  user: { name: string };
}

export const HomePage: FC<HomePageProps> = ({ user }) => {
  return (
    <MainLayout title="Home">
      <h1>Welcome, {user.name}!</h1>
      <p>This page is rendered on the server using JSX.</p>
    </MainLayout>
  );
};
```

**Example Layout Component:**

```typescript
// src/views/layouts/main.layout.tsx
import type { FC, PropsWithChildren } from '@venizia/ignis-helpers';

interface MainLayoutProps {
  title: string;
}

export const MainLayout: FC<PropsWithChildren<MainLayoutProps>> = ({ title, children }) => {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>{title}</title>
      </head>
      <body>
        <header>
          <nav>
            <a href="/">Home</a>
            <a href="/about">About</a>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          <p>&copy; 2025 My App</p>
        </footer>
      </body>
    </html>
  );
};
```

> **Note:** JSX support in `IGNIS` uses Hono's built-in JSX runtime. Make sure your `tsconfig.json` includes the JSX configuration (this is already set up in the framework's base configuration).

## Accessing Validated Request Data

When you define Zod schemas in your route's `request` configuration (whether with decorators or manual definition), Hono's validation middleware automatically parses and validates the incoming data. You can access this validated data using `context.req.valid()`.

```typescript
import { z } from '@hono/zod-openapi';
import { type IAuthRouteConfig, OpenAPIResponse, put, type TContextOf } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const UpdateUserSchema = z.object({ name: z.string(), email: z.string().email() });

const UpdateUserRoute = {
  path: '/{id}',
  request: {
    params: z.object({ id: z.string() }),
    query: z.object({ notify: z.string().optional() }),
    body: OpenAPIResponse.jsonContent({ description: 'User fields to update', schema: UpdateUserSchema }),
  },
  responses: OpenAPIResponse.json({
    description: 'The updated user',
    schema: UpdateUserSchema.extend({ id: z.string() }),
  }),
} satisfies Omit<IAuthRouteConfig, 'method'>;

// ... inside a controller class

@put({ configs: UpdateUserRoute })
updateUser(context: TContextOf<typeof UpdateUserRoute>) {
  const { id } = context.req.valid('param'); // { id: string }
  const { notify } = context.req.valid('query'); // { notify?: string }
  const user = context.req.valid('json'); // { name: string; email: string }

  if (notify) {
    this.logger.info('Notification is enabled');
  }

  return context.json({ id, ...user }, HTTP.ResultCodes.RS_2.Ok);
}
```

A route handler of `defineRoute` or `bindRoute` needs no annotation; a decorated method names its route with `TContextOf<typeof CONFIG>`. Declare configs with `satisfies`, not a type annotation, which drops the schema types. See [`TContextOf`](/references/base/controllers#tcontextof).

## See Also

- **Related Concepts:**
  - [Application](/guides/core-concepts/application/) - Registering controllers
  - [Services](/guides/core-concepts/services) - Business logic layer called by controllers
  - [Dependency Injection](/guides/core-concepts/dependency-injection) - Injecting services into controllers
  - [gRPC Controllers](/guides/core-concepts/grpc-controllers) - RPC-based controllers

- **References:**
  - [BaseRESTController API](/references/base/controllers) - Complete REST controller API reference
  - [Middlewares](/references/base/middlewares) - Request interceptors
  - [Swagger Component](/extensions/components/api-reference) - Auto-generate API docs
  - [Schema Utilities](/references/utilities/schema) - Request/response helpers

- **Tutorials:**
  - [Building a CRUD API](/guides/tutorials/building-a-crud-api) - Controller examples
  - [E-commerce API](/guides/tutorials/ecommerce-api) - Advanced routing patterns
