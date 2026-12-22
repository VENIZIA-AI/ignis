# Common Pitfalls

Avoid these common mistakes when building IGNIS applications.

## 1. Forgetting to Register Resources

**Problem:** Created a Controller/Service/Repository but getting `Binding key: <key> is not bounded in context!` errors.

**Cause:** The class is not in the artifact index. One of these is missing:

- The decorator on the class: `@controller`, `@service()`, `@repository`, `@datasource` or `@component()`.
- A place under the scanned `src` folder. A file outside it is never found.
- `artifacts: AutoArtifacts` in the application config.

**Solution:** Decorate the class and make sure the config passes the artifacts:

```typescript
// src/services/my-new.service.ts
@service()
export class MyNewService extends BaseService {}

// src/application.ts
import AutoArtifacts from '@venizia/ignis-boot/auto';

export const appConfigs: IApplicationConfigs = {
  path: { base: '/api', isStrict: true },
  artifacts: AutoArtifacts,
};
```

The class must be a named export. See [Registering artifacts](/guides/core-concepts/application/bootstrapping).

## 2. Incorrect Injection Keys

**Problem:** `Binding key: <key> is not bounded in context!` when using `@inject`.

**Solution:** Use `BindingKey.build()` helper:

```typescript
// ✅ GOOD
@inject({
  key: BindingKey.build<unknown>({
    namespace: BindingNamespaces.REPOSITORY,
    key: ConfigurationRepository.name,
  }),
})

// ❌ BAD - typo in string (note: "Repository" is misspelled)
@inject({ key: BindingKey.build<unknown>({ key: 'repositories.ConfigurationRepositry' }) })
```

## 3. Business Logic in Controllers

**Problem:** Complex logic in controller methods makes them hard to test and maintain.

**Solution:** Move business logic to Services. Controllers should only handle HTTP.

-   **Bad:**
    ```typescript
    import { post, type TRouteContext } from '@venizia/ignis';
    import { getError, HTTP } from '@venizia/ignis-helpers';

    // In a Controller
    @post({ configs: RouteConfigs.CREATE_USER })
    async createUser(context: TRouteContext) {
      const { name, email, companyName } = context.req.valid<TCreateUser>('json');

      // Complex logic inside the controller
      const existingUser = await this.userRepository.findByEmail(email);
      if (existingUser) {
        throw getError({ message: 'Email already exists' });
      }

      const company = await this.companyRepository.findOrCreate(companyName);
      const user = await this.userRepository.create({
        data: { name, email, companyId: company.id },
      });

      return context.json(user, HTTP.ResultCodes.RS_2.Created);
    }
    ```
-   **Good:**
    ```typescript
    // In a Controller
    @post({ configs: RouteConfigs.CREATE_USER })
    async createUser(context: TRouteContext) {
      const userData = context.req.valid<TCreateUser>('json');
      // Delegate to the service
      const newUser = await this.userService.createUser(userData);
      return context.json(newUser, HTTP.ResultCodes.RS_2.Created);
    }

    // In UserService
    async createUser(data: TCreateUser) {
      // All the complex logic now resides in the service
      const existingUser = await this.userRepository.findByEmail(data.email);
      // ...
      return this.userRepository.create({ data });
    }
    ```

## 4. Missing Environment Variables

**Pitfall:** The application fails to start or behaves unexpectedly because required environment variables are not defined in your `.env` file. The framework does not check them for you: by default it starts with empty `APP_ENV_` values.

**Solution:** Always create a `.env` file for your local development by copying `.env.example`. Ensure all required variables, especially secrets and database connection details, are filled in. Set `ALLOW_EMPTY_ENV_VALUE=false` to refuse to start when an `APP_ENV_` variable is present but empty. A variable that is missing altogether is not reported.

**Example (`.env.example`):**
```
# Ensure these have strong, unique values in your .env file
APP_ENV_APPLICATION_SECRET=
APP_ENV_JWT_SECRET=

# Ensure these point to your local database
APP_ENV_POSTGRES_HOST=0.0.0.0
APP_ENV_POSTGRES_PORT=5432
APP_ENV_POSTGRES_USERNAME=postgres
APP_ENV_POSTGRES_PASSWORD=password
APP_ENV_POSTGRES_DATABASE=db
```

## 5. Not Using `as const` for Route Definitions

**Pitfall:** When using the decorator-based routing with a shared `RouteConfigs` object, you forget to add `as const` to the object definition. TypeScript will infer the types too broadly.

**Solution:** Always use `as const` when exporting a shared route configuration object.

**Example (`src/controllers/test/definitions.ts`):**
```typescript
export const RouteConfigs = {
  GET_USERS: { /* ... */ },
  GET_USER_BY_ID: { /* ... */ },
} as const; // <-- This is crucial!
```
This ensures that the route configuration object is treated as a readonly literal, which is important for type safety throughout your application.

## 6. Bulk Operations Without WHERE Clause

**Problem:** Attempting to update or delete all records without an explicit `where` condition.

**Solution:** IGNIS prevents accidental bulk data destruction. You must either provide a `where` condition or explicitly set `force: true`.

```typescript
// ❌ BAD - Will throw error
await userRepository.updateBy({
  data: { status: 'INACTIVE' },
  where: {},  // Empty where = targets ALL records
});
// Error: [_update] Entity: User | DENY to perform update | Empty where condition

// ✅ GOOD - Explicit where condition
await userRepository.updateBy({
  data: { status: 'INACTIVE' },
  where: { lastLoginAt: { lt: new Date('2024-01-01') } },
});

// ✅ GOOD - Intentionally run without a condition of your own
await userRepository.updateBy({
  data: { status: 'INACTIVE' },
  where: {},
  options: { force: true },  // Explicitly allow empty where
});
```

> [!WARNING]
> The `force: true` flag bypasses the safety check. The model's default filter and row access still apply. A model with neither has ALL its records changed.

## 7. Schema Key Mismatch

**Problem:** The repository cannot find its table in the DataSource schema.

**Error Message:**
```
[UserRepository] Schema key mismatch | Entity name 'User' not found in connector.query | Available keys: [users, Post] | Ensure the model's name (@model({ name }), else the class name) matches the schema registration key
```

**Cause:** The repository looks its entity up by the model's name: `@model({ name })`, else the class name. The datasource's schema is keyed the same way when it is built from the registry. A schema you wrote by hand under another key (the SQL table name, for example) is not found.

```typescript
export const userTable = pgTable('users', { /* ... */ });

// ❌ BAD - the model is named 'User', the hand-written schema key is 'users'
const schema = { users: userTable };

// ✅ GOOD - the key is the model name
@model() // named 'User', the class name
export class User extends ModelFactory.defineEntity({ table: userTable }) {}
const schema = { User: userTable };
```

The SQL table name is never part of the key: `User.getTableConfig().name` gives it. `@model({ tableName })` and `static TABLE_NAME` are refused when the class is decorated.

## 8. Validation Error Response Structure

**Problem:** Client receives validation errors but doesn't know how to parse them.

**Solution:** Understand the Zod validation error response format:

```json
{
  "statusCode": 422,
  "message": "Invalid email address",
  "normalized": {
    "text": "Invalid email address",
    "code": "invalid_format",
    "args": {}
  },
  "requestId": "abc123",
  "details": {
    "url": "http://localhost:3000/users",
    "path": "/users",
    "cause": [
      {
        "path": "email",
        "message": "Invalid email address",
        "code": "invalid_format"
      },
      {
        "path": "age",
        "message": "Invalid input: expected number, received string",
        "code": "invalid_type",
        "expected": "number"
      }
    ]
  }
}
```

- `normalized.code` comes from the first issue carrying a `params.code`, otherwise the first issue's raw Zod code. Attach a stable code clients can branch on with `.refine()`:
  ```typescript
  z.number().refine(isTwoDecimals, {
    message: 'At most 2 decimal places',
    params: { code: 'app.price.too_many_places' },
  });
  ```
- `args` is always `{}` here - per-field detail lives in `details.cause`.
- `details.stack` is omitted in production; `details.cause` is not.

**Client-side handling:**
```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

const validationErrorSchema = z.object({
  details: z.object({
    cause: z.array(z.object({ path: z.string(), message: z.string() })),
  }),
});

const response = await fetch('/users', {
  method: 'POST',
  headers: { [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_JSON },
  body: JSON.stringify(data),
});

if (response.status === HTTP.ResultCodes.RS_4.UnprocessableEntity) {
  const body = await response.json();
  const { details } = validationErrorSchema.parse(body);
  for (const issue of details.cause) {
    console.log(`Field '${issue.path}': ${issue.message}`);
  }
}
```

## 9. Circular Dependency Issues

**Problem:** Application fails to start with `Cannot access 'X' before initialization` or similar errors.

**Cause:** Two models reference each other's schema. With a cycle, one module runs before the other has created its class, so reading `User.schema` there throws a `ReferenceError`.

**Solution:** `relations` accepts a resolver function. Use it - the framework calls it in `datasources.schema()`, after every model has finished loading:

```typescript
import { User } from './user.model';

// ❌ BAD - array literal is evaluated at module load, while the cycle is still open
@model()
export class Order extends BaseRelationalEntity<typeof Order.schema> {
  static override relations: TRelationConfig[] = [
    { name: 'owner', type: RelationTypes.ONE, schema: User.schema, metadata: { ... } },
  ];
}

// ✅ GOOD - resolver defers the User.schema read until after both modules finish loading
@model()
export class Order extends BaseRelationalEntity<typeof Order.schema> {
  static override relations = (): TRelationConfig[] => [
    { name: 'owner', type: RelationTypes.ONE, schema: User.schema, metadata: { ... } },
  ];
}
```

**Alternative:** Restructure so both models import their shared pieces from a third module.

## 10. Transaction Not Rolling Back

**Problem:** An error occurs, but some of the database changes are still saved.

**Cause:** A call inside the transaction did not receive `options: { transaction }`. It ran outside the transaction, so a rollback does not undo it.

**Solution:** Use `runInTransaction`, and pass its `transaction` to every call:

```typescript
// ❌ BAD - the second call runs outside the transaction, so it stays saved after a rollback
await userRepository.runInTransaction({
  execute: async ({ transaction }) => {
    await userRepository.create({ data, options: { transaction } });
    await orderRepository.updateById({ id, data: other });
  },
});

// ✅ GOOD - every call takes the transaction
await userRepository.runInTransaction({
  execute: async ({ transaction }) => {
    await userRepository.create({ data, options: { transaction } });
    await orderRepository.updateById({ id, data: other, options: { transaction } });
  },
});
```

Do not write `beginTransaction`, `commit` and `rollback` by hand. `runInTransaction` commits when `execute` resolves. When `execute` throws, it rolls back and rethrows the original error. A failed commit throws too, so the changes are saved only if `runInTransaction` resolves.

To let a method join its caller's transaction, pass that one in: `runInTransaction({ transaction, execute })`. The caller then commits or rolls back. See [Transactions](/guides/core-concepts/persistent/transactions#runintransaction).

## 11. Background Work Without a User

**Problem:** A queue job, a cron tick or a consumed message writes a row, and its `createdBy` and `modifiedBy` are `null`.

**Cause:** That work does not belong to a request. It starts in its own frame, which has no user until you name one. A run with `isRoot: true` drops the caller's user in the same way.

A promise you start inside a request and do not await is not affected: it keeps the request and its user until it settles.

**Solution:** Hand the user over with the work, and name it in `Execution.run`:

```typescript
// The producer stamps the current user on every job it adds
new BullMQHelper<IInvoiceJob, void, IJobIdentity>({
  queueName: 'invoices',
  identifier: 'invoice-producer',
  role: BullQueueRoles.QUEUE,
  redisConnection,
  metadata: () => {
    const { userId } = ExecutionRunner.capture();

    return { userId: userId === undefined ? undefined : String(userId) };
  },
});

// ❌ BAD - the job has no user, so the audit columns are null
new BullMQHelper<IInvoiceJob, void, IJobIdentity>({
  queueName: 'invoices',
  identifier: 'invoice-worker',
  role: BullQueueRoles.WORKER,
  redisConnection,
  onWorkerData: (job) => {
    return invoiceService.close({ id: job.data.invoiceId });
  },
});

// ✅ GOOD - the worker names the user the producer handed over
new BullMQHelper<IInvoiceJob, void, IJobIdentity>({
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
```

The audit columns take the `userId` of the frame, else the user that authentication put on the request. With neither, the column decides:

| `allowAnonymous` | What the write does |
| --- | --- |
| `true` (default) | Stores `null`, with no error |
| `false` | Throws `[getCurrentUserId] Invalid request context to identify user` |

Work that no user started, such as a cron tick, needs a system user's id in `userId` when the column has `allowAnonymous: false`. See [Jobs, consumers and ticks](/guides/core-concepts/execution#jobs-consumers-and-ticks) and [Audit user](/guides/core-concepts/execution#audit-user).

## 12. Incorrect Relation Configuration

**Problem:** Relations return empty arrays or `null` unexpectedly, the log warns `Cannot resolve relation`, or the application stops at boot with that message.

**Cause:** Mismatch between `fields` and `references` in relation metadata (or defining them on the wrong side).

**Solution:** `fields`/`references` belong on the `RelationTypes.ONE` side (the entity holding the foreign key). The `RelationTypes.MANY` side only takes a `relationName` pointing at the matching `one` relation:

```typescript
// ❌ BAD - fields and references swapped on the ONE side (on Post)
static override relations = (): TRelationConfig[] => [
  {
    name: 'author',
    type: RelationTypes.ONE,
    schema: User.schema,
    metadata: {
      fields: [User.schema.id],           // Wrong! This should be Post.schema.authorId
      references: [Post.schema.authorId], // Wrong! This should be User.schema.id
    },
  },
];

// ✅ GOOD - Correct configuration
// On Post: "Post belongs to one User where Post.authorId = User.id"
static override relations = (): TRelationConfig[] => [
  {
    name: 'author',
    type: RelationTypes.ONE,
    schema: User.schema,
    metadata: {
      fields: [Post.schema.authorId],  // Current entity's foreign key
      references: [User.schema.id],    // Related entity's key
    },
  },
];

// On User: "User has many Posts" - MANY side references the one relation by name
static override relations = (): TRelationConfig[] => [
  {
    name: 'posts',
    type: RelationTypes.MANY,
    schema: Post.schema,
    metadata: {
      relationName: 'author', // Points to the 'one' relation name on Post
    },
  },
];
```

**Rule of thumb:** on the `ONE` side, `fields` is the foreign key on the current entity, `references` is the key on the related entity. The `MANY` side only names its inverse relation.

## 13. Overwriting Data with Partial Updates

**Problem:** A PATCH request clears fields that the client did not send.

**Cause:** The handler fills in the fields the client did not send, for example with `null`, and passes the whole object to the update.

**Solution:** Pass only the fields that were sent. `updateById()` updates those, and leaves out a field whose value is `undefined`:

```typescript
// ❌ BAD - a field the client did not send becomes null
await userRepository.updateById({
  id: userId,
  data: { name: body.name, phone: body.phone ?? null },
});

// ✅ GOOD - only the provided fields are updated
await userRepository.updateById({
  id: userId,
  data: { name: 'New Name' }, // Only updates 'name', leaves other fields intact
});
```

## 14. Renaming Wire Keys Before Parsing Them

**Problem:** A response or a raw row arrives in `snake_case`, and the code runs `Parser.toCamelCase` and then parses the result with a second schema.

**Cause:** `toCamelCase` answers `Record<string, unknown>`, so nothing is validated or typed until the second parse. With `nested: true` it also renames every key at every depth, including free-form maps and metadata whose keys are data (`{ 'x-request-id': ... }` becomes `xRequestId`).

**Solution:** Parse once at the boundary. A schema with `.transform` validates the shape, types it, and renames only the fields you declare:

```typescript
import { z } from 'zod';

// ❌ BAD - two passes, and every key is renamed, declared or not
const renamed = Parser.toCamelCase({ input: raw, nested: true });
const user = CamelUserSchema.parse(renamed);

// ✅ GOOD - one pass: validated, typed and renamed where you say so
const WireUserSchema = z
  .object({ user_id: z.string(), created_at: z.string() })
  .transform((value) => ({ userId: value.user_id, createdAt: value.created_at }));

const user = WireUserSchema.parse(raw); // { userId: string; createdAt: string }
```

Keep `toCamelCase` for data of unknown shape that only needs its keys renamed, such as logs or a display of arbitrary metadata. See [Parser](/references/utilities/parse).

## See Also

- [Troubleshooting Tips](./troubleshooting-tips) - Debug common issues
- [Error Handling](./error-handling) - Proper error handling patterns
- [Architecture Decisions](./architecture-decisions) - Avoid design mistakes