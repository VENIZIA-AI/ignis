# Common Pitfalls

Most bugs in a new IGNIS service come from a handful of wiring and runtime traps. Use this list to recognize the exact symptom and apply the idiomatic fix.

## 1. Forgetting to Register Artifacts

**Symptom:** Startup or a request throws `Binding key: <key> is not bounded in context!`.

**Cause:** The class is missing one of three things: its stereotype decorator (`@controller`, `@service()`, `@repository`, `@datasource`, `@component()`), a named export under `src/`, or `artifacts: AutoArtifacts` in the application config.

**Fix:** Decorate the class and include `AutoArtifacts` in the application config:

```typescript
import AutoArtifacts from '@venizia/ignis-boot/auto';
import { BaseService, type IApplicationConfigs, service } from '@venizia/ignis';

@service()
export class BillingService extends BaseService {
  constructor() {
    super({ scope: BillingService.name });
  }
}

export const appConfigs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

See [Registering Artifacts](/guides/core-concepts/application/bootstrapping).

## 2. Hand-Typing Injection Keys

**Symptom:** `Binding key: <key> is not bounded in context!` caused by a misspelled string key or wrong namespace.

**Fix:** Inject registered classes by target with `@inject({ target })` instead of building string keys:

```typescript
import { inject } from '@venizia/ignis';
import { ConfigurationRepository } from '#src/repositories';

// GOOD - checked by TypeScript, no string key to mistype
@inject({ target: ConfigurationRepository })
```

Reserve `BindingKey.build()` for non-class value bindings, and export those keys from a shared constants class.

## 3. Business Logic in Controllers

**Symptom:** Controller handlers grow hard to test because they mix HTTP parsing with validation, multi-table writes, and side effects.

**Fix:** Keep controllers thin - validate the request with `TContextOf`, delegate to a service using an options object, and return the HTTP response:

```typescript
import { BaseRESTController, controller, inject, post, type TContextOf } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';
import { UserService } from '#src/services';
import { UserRouteConfigs } from './definitions';

@controller({ path: '/users' })
export class UserController extends BaseRESTController {
  constructor(
    @inject({ target: UserService })
    private userService: UserService,
  ) {
    super({ scope: UserController.name });
  }

  override binding(): void {}

  @post({ configs: UserRouteConfigs.CREATE_USER })
  async createUser(context: TContextOf<typeof UserRouteConfigs.CREATE_USER>) {
    const data = context.req.valid('json');
    const created = await this.userService.createUser({ data });

    return context.json(created, HTTP.ResultCodes.RS_2.Created);
  }
}
```

## 4. Missing or Empty Environment Variables

**Symptom:** The application boots with empty config values and fails later when connecting to a database or signing a token.

**Cause:** `validateEnvs()` allows empty `APP_ENV_*` values by default, and it only inspects variables that exist in the environment - a missing variable is never reported. In addition, `AppEnvs` drops any variable without the `APP_ENV` prefix (or `APPLICATION_ENV_PREFIX`).

**Fix:** Read mandatory settings with `AppEnvs.getRequired('APP_ENV_...')`, which throws `[getRequired] <key> is not set` when the key is missing or blank. Set `ALLOW_EMPTY_ENV_VALUE=false` to also reject empty `APP_ENV_*` entries at boot.

## 5. Typing Route Configs Without `satisfies`

**Symptom:** Route config typos go unnoticed until registration, or `as const` turns nested arrays like `strategies` into readonly tuples while untyped `TRouteContext` forces manual `valid<T>()` casts.

**Fix:** Validate route maps with `satisfies Record<string, IAuthRouteConfig>` and use `HTTP.Methods.*` constants:

```typescript
import { z } from '@hono/zod-openapi';
import { type IAuthRouteConfig, OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

export const RouteConfigs = {
  GET_USER: {
    method: HTTP.Methods.GET,
    path: '/{id}',
    request: { params: z.object({ id: z.string() }) },
    responses: OpenAPIResponse.json({ schema: z.object({ id: z.string(), name: z.string() }) }),
  },
} satisfies Record<string, IAuthRouteConfig>;
```

Pair this with `bindRoute` or `TContextOf<typeof RouteConfigs.GET_USER>` so `context.req.valid('param')` is inferred automatically.

## 6. Bulk Operations Without a `where` Condition

**Symptom:** `updateBy` or `deleteBy` throws `[_update] Entity: User | DENY to perform update | Empty where condition`.

**Cause:** IGNIS blocks table-wide updates and deletes when the caller passes an empty `where: {}`.

**Fix:** Provide an explicit filter, or pass `options: { force: true }` when you intentionally want to update every row matched by the model's filters:

```typescript
// Explicit filter (normal case)
await userRepository.updateBy({
  where: { lastLoginAt: { lt: new Date('2024-01-01') } },
  data: { status: 'INACTIVE' },
});

// Intentional empty caller filter
await userRepository.updateBy({
  where: {},
  data: { status: 'INACTIVE' },
  options: { force: true },
});
```

> [!WARNING] Scope of the force flag
> `force: true` bypasses the empty-where guard. The model's default filter and row access scope still apply, so on a model with neither, every row in the table is modified or deleted.

## 7. Schema Key Mismatch

**Symptom:** Queries throw `[UserRepository] Schema key mismatch | Entity name 'User' not found in connector.query | Available keys: [...]`.

**Cause:** Repositories look up their table by the model's name (`@model({ name })`, defaulting to the class name), not the SQL table name. A hand-built schema keyed by SQL table name (`{ users: userTable }`) will not match.

**Fix:** Let the datasource auto-discover its schema from bound repositories, or key custom schemas by the model name (`{ User: userTable }`). Never declare `@model({ tableName })` or `static TABLE_NAME` - `@model()` rejects both at decoration time.

## 8. Parsing Validation Error Responses

**Symptom:** Clients receive HTTP `422` from Zod validation but fail to extract field errors.

IGNIS formats `ZodError` responses with status `422`, `normalized.code` taken from the first issue's `params.code` (falling back to the raw Zod issue code), an always-empty `normalized.args` (`{}`), and per-field issues inside `details.cause`. `details.stack` is omitted in production; `details.cause` is kept.

Attach a stable application code to custom refinements with `params.code`:

```typescript
import { z } from '@hono/zod-openapi';

const isTwoDecimals = (value: number): boolean => {
  // Not `value * 100`: 0.07 * 100 is 7.000000000000001, which would refuse a valid price.
  return Number(value.toFixed(2)) === value;
};

export const PriceSchema = z.number().refine(isTwoDecimals, {
  message: 'At most 2 decimal places',
  params: { code: 'server.core.product.price.too_many_decimals' },
});
```

## 9. Circular Model Imports

**Symptom:** Startup crashes with `Cannot access 'User' before initialization`.

**Cause:** Two model classes import each other and evaluate schema references at module load time.

**Fix:** Declare Drizzle tables as standalone `const` exports and pass a thunk to `ModelFactory.defineEntity({ table, relations })`. Relations point at tables (not model classes), and the thunk runs lazily on first use:

```typescript
import { model, ModelFactory, one } from '@venizia/ignis';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { userTable } from './user.table';

export const orderTable = pgTable('Order', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
});

@model()
export class Order extends ModelFactory.defineEntity({
  table: orderTable,
  relations: () => {
    return {
      owner: one(userTable, {
        fields: [orderTable.ownerId],
        references: [userTable.id],
      }),
    };
  },
}) {}
```

## 10. Transaction Not Rolling Back

**Symptom:** An error aborts a workflow, yet some writes remain committed in the database.

**Cause:** One of the repository calls inside `execute` omitted `options: { transaction }`, so it ran on a separate connection outside the transaction.

**Fix:** Always use `runInTransaction` (never manage `beginTransaction` / `commit` / `rollback` by hand) and pass `options: { transaction }` to every call inside `execute`:

```typescript
await userRepository.runInTransaction({
  execute: async ({ transaction }) => {
    await userRepository.create({ data: userData, options: { transaction } });
    await orderRepository.updateById({ id: orderId, data: orderPatch, options: { transaction } });
  },
});
```

Pass an existing `transaction` to `runInTransaction({ transaction, execute })` when a nested method should join its caller's transaction instead of opening a new one. See [Transactions](/guides/core-concepts/persistent/transactions#runintransaction).

## 11. Background Work Without an Audit User

**Symptom:** Rows written by a queue worker, cron job, or message consumer have `null` in `createdBy` and `modifiedBy`, or throw `[getCurrentUserId] Invalid request context to identify user`.

**Cause:** Background work runs outside an HTTP request frame, so no user is bound unless you propagate one.

| `allowAnonymous` on audit column | Default | Behavior without a user |
|----------------------------------|---------|-------------------------|
| `true` | Yes | Stores `null` silently |
| `false` | No | Throws `[getCurrentUserId] Invalid request context to identify user` |

**Fix:** Capture the user on the producer with `ExecutionRunner.capture()`, pass it through job `metadata`, and restore it in the worker with `Execution.run({ mode: ExecutionModes.SCOPED, userId, task })`. Close both helpers in `registerPostStopHook`:

```typescript
import { type BaseApplication, Execution, ExecutionModes, ExecutionRunner } from '@venizia/ignis';
import { BullQueueRoles, type IRedisHelper } from '@venizia/ignis-helpers';
import { BullMQHelper } from '@venizia/ignis-helpers/bullmq';
import type { InvoiceService } from '#src/services';

interface IInvoiceJob {
  invoiceId: string;
}

interface IJobIdentity {
  userId?: string;
}

export class InvoiceQueueWiring {
  static register(opts: {
    application: BaseApplication;
    redisConnection: IRedisHelper;
    invoiceService: InvoiceService;
  }) {
    const { application, redisConnection, invoiceService } = opts;

    const producer = new BullMQHelper<IInvoiceJob, void, IJobIdentity>({
      queueName: 'invoices',
      identifier: 'invoice-producer',
      role: BullQueueRoles.QUEUE,
      redisConnection,
      metadata: () => {
        const { userId } = ExecutionRunner.capture();

        return { userId: userId === undefined ? undefined : String(userId) };
      },
    });

    const worker = new BullMQHelper<IInvoiceJob, void, IJobIdentity>({
      queueName: 'invoices',
      identifier: 'invoice-worker',
      role: BullQueueRoles.WORKER,
      redisConnection,
      onWorkerData: (job, { metadata }) => {
        return Execution.run({
          mode: ExecutionModes.SCOPED,
          userId: metadata?.userId,
          task: () => {
            return invoiceService.close({ id: job.data.invoiceId });
          },
        });
      },
    });

    application.registerPostStopHook({
      identifier: 'invoices.worker.close',
      hook: () => {
        return worker.close();
      },
    });
    application.registerPostStopHook({
      identifier: 'invoices.producer.close',
      hook: () => {
        return producer.close();
      },
    });

    return { producer, worker };
  }
}
```

For scheduled tasks with no human caller, pass a system user ID in `userId` when columns set `allowAnonymous: false`. See [Execution](/guides/core-concepts/execution#jobs-consumers-and-ticks).

## 12. Swapped Relation `fields` and `references`

**Symptom:** Included relations return `null` or empty arrays, the log warns `Cannot resolve relation` (or boot fails with that message for an unpaired inverse `one()`).

**Cause:** `fields` and `references` were swapped, or placed on the `many()` side instead of the `one()` side.

**Fix:** On `one()`, `fields` is always the foreign key on the current table and `references` is the key on the target table. On `many()`, pass only `{ relationName }` matching the inverse `one()` key:

```typescript
import { many, model, ModelFactory, one } from '@venizia/ignis';
import { postTable } from './post.table';
import { userTable } from './user.table';

// Post owns the foreign key: fields = Post.authorId, references = User.id
@model()
export class Post extends ModelFactory.defineEntity({
  table: postTable,
  relations: () => {
    return {
      author: one(userTable, {
        fields: [postTable.authorId],
        references: [userTable.id],
      }),
    };
  },
}) {}

// User is the inverse side: name the matching `one` relation only
@model()
export class User extends ModelFactory.defineEntity({
  table: userTable,
  relations: () => {
    return {
      posts: many(postTable, { relationName: 'author' }),
    };
  },
}) {}
```

## 13. Clearing Fields During Partial Updates

**Symptom:** A `PATCH` request overwrites omitted fields with `null`.

**Cause:** The handler normalized missing fields to `null` (for example `phone: body.phone ?? null`) before calling `updateById`.

**Fix:** Leave omitted keys `undefined`. `updateById()` skips every property whose value is `undefined` and updates only the keys that were sent:

```typescript
// Only updates `name`; every other column stays untouched
await userRepository.updateById({
  id: userId,
  data: { name: body.name, phone: body.phone },
});
```

## 14. Renaming Wire Keys Before Parsing Them {#_14-renaming-wire-keys-before-parsing-them}

**Symptom:** Code runs `Parser.toCamelCase({ input: raw, nested: true })` on an incoming `snake_case` payload and then parses the result with a Zod schema.

**Cause:** `toCamelCase` returns `Record<string, unknown>`, so nothing is validated until the second pass. With `nested: true`, it also renames keys inside free-form maps and headers whose keys are data (`{ 'x-request-id': '...' }` becomes `xRequestId`).

**Fix:** Parse once at the boundary with a Zod schema and `.transform()` so only declared fields are renamed:

```typescript
import { z } from 'zod';

const WireUserSchema = z
  .object({ user_id: z.string(), created_at: z.string() })
  .transform((value) => {
    return { userId: value.user_id, createdAt: value.created_at };
  });

const user = WireUserSchema.parse(raw);
```

Keep `Parser.toCamelCase` for untyped payloads whose keys only need formatting, such as logs or arbitrary metadata display. See [Parser](/references/utilities/parse).

## See Also

- [Troubleshooting Tips](./troubleshooting-tips) - Diagnose startup, routing, and query failures
- [Error Handling](./error-handling) - Structured errors and validation formatting
- [Architecture Decisions](./architecture-decisions) - Avoid structural mistakes early
