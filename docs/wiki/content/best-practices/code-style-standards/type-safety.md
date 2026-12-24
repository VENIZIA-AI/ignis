# Type Safety

Want TypeScript to catch real bugs instead of just turning red lines green? Avoid casts, derive types from one source of truth, and use IGNIS's shared type utilities.

## Narrow untyped boundaries instead of casting

`typescript/consistent-type-assertions` rejects `as X` in non-test code (`as const` and `satisfies` pass). At untyped boundaries, parse with Zod or narrow with a type guard:

```typescript
import { z } from '@hono/zod-openapi';

const UserSchema = z.object({ id: z.uuid(), email: z.email() });
type TUser = z.infer<typeof UserSchema>;

const parseUser = (opts: { raw: unknown }): TUser => {
  return UserSchema.parse(opts.raw);
};

// Type guards take value positionally: a predicate cannot narrow a property of opts
const isUser = (value: unknown): value is TUser => {
  return typeof value === 'object' && value !== null && 'id' in value && 'email' in value;
};
```

## Derive types from one source of truth

Never copy a table or schema into a second manual type. Derive row, insert, and payload types so schema changes fail at compile time:

```typescript
import { z } from '@hono/zod-openapi';
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
  type TTableInsert,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  email: text('email').notNull(),
});

@model()
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
export type TNewUser = TTableInsert<typeof userTable>;

export const SignInRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(8),
});
export type TSignInRequest = z.infer<typeof SignInRequestSchema>;
```

Use `TEntityObject<typeof Entity>` instead of Drizzle's `$inferSelect`: it includes declared relations and avoids index-signature widening from the base table type.

To validate an object shape while keeping literal keys and values (for example `RouteConfigs`), use `satisfies Record<string, IAuthRouteConfig>` instead of `as const` or a widening annotation. See [Route Definitions](./route-definitions).

## Shared utility types and return types

Use IGNIS's shared types instead of spelling unions by hand (`@venizia/prefer-tnullable` and `@venizia/prefer-shared-value-types` enforce this):

| Shape | Shared type | Package |
| --- | --- | --- |
| `Value \| null \| undefined` | `TNullable<Value>` | `@venizia/ignis-helpers/common` |
| `Value \| Promise<Value>` | `TValueOrPromise<Value>` | `@venizia/ignis-helpers/common` |
| `Value \| (() => Value)` | `TValueOrResolver<Value>` | `@venizia/ignis-inversion` |
| Constructor of `Instance` | `TClass<Instance>` | `@venizia/ignis-inversion` |

Annotate explicit return types on public methods and API handlers to speed up type checking and prevent accidental return-shape drift:

```typescript
import type { TNullable } from '@venizia/ignis-helpers/common';

export class UserLookupService {
  async findUser(opts: { id: string }): Promise<TNullable<TUser>> {
    return opts.id ? null : undefined;
  }
}
```

## Generics, overloads, and discriminated unions

Name type parameters with full words (`RouteEnv`, `TSignInInput`, `TCreateData`), never abbreviations like `E` or `SIRQ`:

```typescript
import type { TContext } from '@venizia/ignis';
import type { TNullable } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { Env } from 'hono';

export interface IAuthService<
  RouteEnv extends Env = Env,
  TSignInInput = TSignInRequest,
  TSignInOutput = Record<string, unknown>,
> {
  signIn(opts: { context: TContext<RouteEnv>; input: TSignInInput }): Promise<TSignInOutput>;
}

// Method overloads narrow conditional return types driven by a boolean option
export class EntityStore<TCreateData, TEntity> {
  constructor(private readonly buildEntity: (opts: { data: TCreateData }) => TEntity) {}

  create(opts: {
    data: TCreateData;
    options: { shouldReturn: false };
  }): Promise<{ count: number; data: TNullable<never> }>;
  create(opts: {
    data: TCreateData;
    options?: { shouldReturn?: true };
  }): Promise<{ count: number; data: TEntity }>;
  async create(opts: {
    data: TCreateData;
    options?: { shouldReturn?: boolean };
  }): Promise<{ count: number; data: TNullable<TEntity> }> {
    const entity = this.buildEntity({ data: opts.data });

    return { count: 1, data: opts.options?.shouldReturn === false ? null : entity };
  }
}

// Discriminated unions narrow branches without casts
type TOutcome<TValue> =
  | { success: true; data: TValue }
  | { success: false; error: string };

const unwrapOutcome = <TValue>(opts: { outcome: TOutcome<TValue> }): TValue => {
  if (opts.outcome.success) {
    return opts.outcome.data;
  }

  throw getError({ message: opts.outcome.error });
};
```

## See also

- [Naming Conventions](./naming-conventions)
- [Function Patterns](./function-patterns)
- [Advanced Patterns](./advanced-patterns)
