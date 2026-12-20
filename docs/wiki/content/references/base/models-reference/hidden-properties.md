---
title: Hidden Properties
description: Exclude columns from repository results with properties.hidden, and see where the exclusion applies
difficulty: intermediate
---

# Hidden Properties

A hidden property is a column that repositories never fetch or return. List it in `settings.properties.hidden` of `@model`. The exclusion happens at the SQL level, so the column is not selected and not transferred from the database.

- **Security.** Sensitive data like passwords is never exposed by accident.
- **Performance.** Less data is transferred.
- **Consistency.** The exclusion applies across all repository operations.

## In one example

```typescript
// src/models/user.model.ts
import { model } from '@venizia/ignis';
import { ModelFactory, PostgresIdEnricher } from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  email: text('email').notNull(),
  password: text('password'),
  secret: text('secret'),
});

@model({
  settings: { properties: { hidden: ['password', 'secret'] } },
})
export class User extends ModelFactory.defineEntity({ table: userTable }) {}
```

A repository query returns the row without the hidden columns. The data is stored in the database as usual: it is only excluded from results.

```typescript
// src/repositories/user.repository.ts
import { DefaultCRUDRepository, repository } from '@venizia/ignis';
import { PostgresDataSource } from '../datasources/postgres.datasource';
import { User, userTable } from '../models/user.model';

@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends DefaultCRUDRepository<typeof userTable> {}

declare const userRepository: UserRepository;

const user = await userRepository.findById({ id: '123' });
// user = { id: '123', email: 'john@example.com' }
```

## Behavior matrix

| Operation | Hidden properties |
|-----------|-------------------|
| `find()`, `findOne()`, `findById()` | Excluded from SELECT |
| `findEvery()` | Excluded from SELECT. Throws 400 when `id` is hidden |
| `create()`, `createAll()` | Values you pass are written. Excluded from RETURNING |
| `upsert()` | Values you pass are written. Excluded from RETURNING |
| `updateById()`, `updateBy()` | Excluded from RETURNING |
| `deleteById()`, `deleteBy()` | Excluded from RETURNING |
| `include` | Excluded at every nested level, by each target model's own `properties.hidden` |
| `count()`, `existsWith()` | Return no rows. A server-side `where` may name hidden fields |
| Hidden `virtual` column | Dropped from the select. An unknown name in `where` and `order` |
| Direct connector query | Included (bypasses the repository) |

- **`findEvery()`.** The method needs the `id` of each row, so a model that hides `id` gets a 400.
- **`include`.** The hidden list of the related model applies at each level of a nested include, not the hidden list of the model you query.
- **Virtual columns.** A virtual column named in `properties.hidden` is never selected. Using it in `where` or `order` fails like any unknown column. See [Virtual columns](/references/base/models-reference/decorators-and-entities#virtual-columns).
- **JSON paths.** A JSON path names the column it starts with, so `meta.pin` is judged by the hidden state of `meta`.
- **Legacy key.** `settings.hiddenProperties` throws at decoration. Use `settings.properties.hidden`.

## Filtering by a hidden field

Hidden properties can be used in `where` on direct server-side repository calls only. A call you write in a service or a job may filter by a hidden column, for example to find a user by a token column.

> [!WARNING] HTTP requests cannot filter by a hidden field
> A request that enters through a generated controller is checked by `RequestFilterGuard.assertFilter`. It refuses a hidden field in `where`, in `order` and in a nested `include.scope`, with the query's own `Column NOT FOUND` error. Callers cannot probe hidden values this way.

## Reading hidden data

Use a direct connector query when you need to access hidden data. It bypasses the repository, so it also bypasses the default filter and the row scope.

```typescript
// src/services/user-secrets.ts
import { eq } from 'drizzle-orm';
import { userTable } from '../models/user.model';
import type { UserRepository } from '../repositories/user.repository';

declare const userRepository: UserRepository;

const connector = userRepository.connector;
const [fullUser] = await connector.select().from(userTable).where(eq(userTable.id, '123'));
// fullUser = { id: '123', email: '...', password: 'hashed...', secret: '...' }
```

## Limits

- Hidden properties are an exclusion from results, not encryption or access control. The values stay in the database.
- `settings.access` is a separate setting: it scopes rows, while `hidden` removes columns. See [Row scope and the write guard](/references/base/models-reference/decorators-and-entities#row-scope-and-the-write-guard).
