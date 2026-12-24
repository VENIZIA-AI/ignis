# Architecture Decisions

Knowing which abstraction to reach for keeps an IGNIS codebase small and easy to change. Use the guidelines below to choose between direct repositories, services, components, raw queries, and configuration layers.

## 1. Direct Repository vs. Service Layer

Reach for a generated CRUD controller or direct repository call when an endpoint only reads or writes one entity with no cross-entity business rules:

```typescript
import {
  Authentication,
  AuthorizationActions,
  controller,
  CRUDControllerFactory,
  CRUDRoutes,
} from '@venizia/ignis';
import { Item } from '#src/models';
import { ItemRepository } from '#src/repositories';

// Protected read-only CRUD; omit `authenticate` only for genuinely public catalogs.
const ItemCRUDController = CRUDControllerFactory.build({
  repository: ItemRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  authorize: { action: AuthorizationActions.READ, resource: Item.AUTHORIZATION_SUBJECT },
  routes: CRUDRoutes.READ,
});

@controller({ path: '/items' })
export class ItemController extends ItemCRUDController {}
```

Add a service when the operation coordinates multiple repositories, wraps writes in a transaction, enforces domain invariants, or calls external APIs:

```typescript
import { BaseRESTController, controller, inject, post, type TContextOf } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { OrderService } from '#src/services';
import { OrderRouteConfigs } from './definitions';

@controller({ path: '/orders' })
export class OrderController extends BaseRESTController {
  constructor(
    @inject({ target: OrderService })
    private orderService: OrderService,
  ) {
    super({ scope: OrderController.name });
  }

  override binding(): void {}

  @post({ configs: OrderRouteConfigs.CREATE_ORDER })
  async createOrder(context: TContextOf<typeof OrderRouteConfigs.CREATE_ORDER>) {
    const data = context.req.valid('json');
    const order = await this.orderService.createOrder({ data });

    return context.json(order, HTTP.ResultCodes.RS_2.Created);
  }
}
```

## 2. Component vs. Service vs. Inline

| Pattern | Best scope | Configuration |
|---------|------------|---------------|
| **Component** | Shared across multiple apps or self-contained plugin | Default bindings plus optional `options` override |
| **Service** | Domain logic inside one application | Injected config or `AppEnvs` |
| **Inline in controller** | Single trivial endpoint (for example a simple status check) | None |

Create a `BaseComponent` when a feature bundles its own default bindings, services, or routes and you want to reuse it across applications. Keep one-off endpoints inline and single-app business rules in a `@service()` class.

## 3. Repository Methods and Raw SQL

Start with the inherited methods on `DefaultCRUDRepository` (`find`, `findById`, `findOne`, `count`, `existsWith`, `create`, `createAll`, `updateById`, `updateBy`, `deleteById`, `deleteBy`). Do not add one-line pass-through methods like `findByEmail` that only forward to `findOne` - call `findOne` directly from the service.

Add a custom repository method when a query is reused in multiple places, combines multiple filter rules, or uses PostgreSQL-specific SQL:

```typescript
import { DefaultCRUDRepository, repository } from '@venizia/ignis';
import { DurationMultipliers, type IDuration } from '@venizia/ignis-helpers';
import { sql } from 'drizzle-orm';
import { PostgresDataSource } from '#src/datasources';
import { Order, orderTable } from '#src/models';

@repository({ model: Order, dataSource: PostgresDataSource })
export class OrderRepository extends DefaultCRUDRepository<typeof orderTable> {
  async findStalePendingOrders(opts: { olderThan: IDuration; limit?: number }) {
    const { olderThan, limit = 100 } = opts;
    const ms = DurationMultipliers.requireMilliseconds({
      duration: olderThan,
      name: 'olderThan',
    });
    const cutoff = new Date(Date.now() - ms);

    return this.find({
      filter: {
        where: { status: 'PENDING', createdAt: { lt: cutoff } },
        order: ['createdAt ASC'],
        limit,
      },
    });
  }

  async getOrderStats(opts: { userId: string }) {
    // Reference the Drizzle table and columns instead of hand-typing SQL table names.
    return this.dataSource.getConnector().execute(sql`
      SELECT
        COUNT(*) AS total,
        SUM(${orderTable.total}) AS revenue,
        AVG(${orderTable.total}) AS average
      FROM ${orderTable}
      WHERE ${orderTable.userId} = ${opts.userId}
    `);
  }
}
```

> [!WARNING] Raw queries bypass repository guards
> Calling `this.dataSource.getConnector().execute(...)` bypasses hidden-property exclusion, model default filters, soft-delete filters, and row access scopes. Keep raw SQL inside the owning repository, interpolate Drizzle table/column objects instead of string names, and apply every required filter explicitly. Filtering by caller-supplied `opts.userId` does not authorize the caller.

Design one repository per aggregate root (for example `OrderRepository` managing `Order` and `OrderItem` workflows) rather than splitting every join or lookup table into its own repository unless it has an independent lifecycle.

## 4. Error Ownership Across Layers

Keep error handling predictable by giving each layer one job:

- **Repository:** Let database errors bubble up untouched.
- **Service:** Throw catalogued domain errors with `getError({ error })` and log with `this.logger.for(methodName)`.
- **Controller:** Let `ApplicationError` reach the global error handler unless a route must translate one specific code into a custom response.

```typescript
import { BaseService, inject, service } from '@venizia/ignis';
import { ErrorScopes, getError, HTTP, type TErrorDefinition } from '@venizia/ignis-helpers';
import { UserRepository } from '#src/repositories';

export const UserErrors = {
  DUPLICATE_EMAIL: {
    statusCode: HTTP.ResultCodes.RS_4.Conflict,
    category: ErrorScopes.BUSINESS,
    message: { text: 'User with this email already exists', code: 'server.core.user.create.duplicate_email' },
  },
} satisfies Record<string, TErrorDefinition>;

@service()
export class UserService extends BaseService {
  constructor(
    @inject({ target: UserRepository })
    private userRepository: UserRepository,
  ) {
    super({ scope: UserService.name });
  }

  async create(opts: { data: { email: string; name: string } }) {
    const { data } = opts;
    const existing = await this.userRepository.findOne({
      filter: { where: { email: data.email } },
    });

    if (existing) {
      throw getError({
        error: UserErrors.DUPLICATE_EMAIL,
        message: { args: { email: data.email } },
      });
    }

    const created = await this.userRepository.create({ data });

    if (created.data) {
      // Log the id, never the email or full payload.
      this.logger.for(this.create.name).info('User created | id: %s', created.data.id);
    }

    return created;
  }
}
```

> [!WARNING] Check-then-create race condition
> Checking `findOne` before `create` gives a clean error for normal duplicates, but two concurrent requests with the same email can both pass `findOne` before either inserts. Back uniqueness invariants with a database `UNIQUE` constraint and map PostgreSQL duplicate-key errors if concurrent writes are possible.

If a controller needs to inspect a thrown error, test it with `ApplicationError.isApplicationError(error)` and match `error.normalized.code` (always lower-cased), then rethrow everything else so the global handler formats it.

## 5. When to Split a Service

Split a service by domain boundary (for example `AuthService`, `ProfileService`, and `NotificationService` instead of one `UserService`) when any of these show up:

| Symptom | Action |
|---------|--------|
| One service exceeds ~500 lines | Split along domain boundaries |
| More than ~10 injected dependencies | Extract focused sub-services |
| Circular dependencies between services | Extract a shared lower-level service or decouple with events |
| Tests require mocking unrelated repositories | Separate responsibilities |

## 6. Configuration Strategy

Separate configuration by where it changes:

1. **Secrets and environment values (`AppEnvs`):** Use `AppEnvs.getRequired('APP_ENV_...')` for required values and `AppEnvs.get('APP_ENV_...', { defaultValue })` for optional ones. `AppEnvs` drops every key that does not start with `APP_ENV` (or `APPLICATION_ENV_PREFIX`). Read the runtime environment with `Environment.current`, never `process.env.NODE_ENV` directly.

```typescript
import { AppEnvs, Environment } from '@venizia/ignis-helpers';

export const AppConfig = {
  database: {
    host: AppEnvs.getRequired('APP_ENV_POSTGRES_HOST'),
    password: AppEnvs.getRequired('APP_ENV_POSTGRES_PASSWORD'),
  },
  pagination: {
    limit: { default: 20, max: 100 },
  },
  features: {
    enableBeta: Environment.current !== Environment.PRODUCTION,
  },
};
```

2. **Component options (container bindings):** Bind component options before registering the component, or pass `{ options }` to `this.component(MyComponent, { options })`:

```typescript
import {
  APIReferenceBindingKeys,
  APIReferenceComponent,
  type IAPIReferenceOptions,
} from '@venizia/ignis';

// Inside Application.preConfigure():
this.bind<IAPIReferenceOptions>({
  key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS,
}).toValue({
  restOptions: {
    base: { path: '/doc' },
    doc: { path: '/openapi.json' },
    ui: { path: '/explorer', type: 'swagger' },
  },
  explorer: {
    openapi: '3.1.0',
  },
});

this.component(APIReferenceComponent);
```

> [!IMPORTANT] Ignored option in APIReferenceComponent
> `IAPIReferenceOptions` accepts `explorer.info`, but `APIReferenceComponent` ignores it and always populates OpenAPI `info` (`title`, `version`, `description`, `contact`) from `application.getAppInfo()`. Set API metadata in `getAppInfo()` instead.

## See Also

- [Architectural Patterns](./architectural-patterns) - Boot sequence, DI, and components
- [Error Handling](./error-handling) - Complete error catalog and response format guide
- [Testing Strategies](./testing-strategies) - Testing controllers, services, and repositories
