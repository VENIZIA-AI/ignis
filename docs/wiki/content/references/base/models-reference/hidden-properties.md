---
title: Hidden Properties
description: Exclude columns from repository results with properties.hidden, and see where the exclusion applies
difficulty: intermediate
---

# Hidden Properties

List column names in `@model` `settings.properties.hidden` to exclude them from repository SQL results. Values stay stored in the database; repositories simply never select or return them.

## Example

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

Any repository read (such as `findById`) returns `{ id, email }` without `password` or `secret`.

## Behavior matrix

| Operation | Effect |
|---|---|
| `find()`, `findOne()`, `findById()` | Excluded from `SELECT` |
| `findEvery()` | Excluded from `SELECT`. Throws 400 when `id` is hidden |
| `create()`, `createAll()`, `upsert()` | Values you pass are written; excluded from `RETURNING` |
| `updateById()`, `updateBy()` | Excluded from `RETURNING` |
| `deleteById()`, `deleteBy()` | Excluded from `RETURNING` |
| `include` | Uses each related model's own `properties.hidden` at every nested level |
| `count()`, `existsWith()` | Return no rows; server-side `where` may name hidden fields |
| Hidden `virtual` column | Dropped from `SELECT`; a `where` or `order` that names it, over HTTP or on a direct repository call, is refused as a name that does not exist |
| JSON path (for example `meta.pin`) | Checked against the root column (`meta`) |
| Direct connector query | Included (bypasses the repository) |

Legacy `settings.hiddenProperties` throws at decoration time. Use `settings.properties.hidden`.

## Filtering by a hidden field

Direct server-side repository calls may reference hidden columns in `where` (for example, matching a token column in a service or job).

> [!WARNING] HTTP requests cannot filter by a hidden field
> Generated controllers run `RequestFilterGuard.assertFilter`, which rejects hidden fields in `where`, `order`, and nested `include.scope` with the 400 `Column NOT FOUND` error so callers cannot probe hidden values.

## Reading hidden data

Use the repository's `connector` when server code must read a hidden column. Direct connector queries bypass the repository, including `settings.query.filter` and `settings.access`.

```typescript
// src/services/read-user-secret.ts
import { eq } from 'drizzle-orm';
import { userTable } from '../models/user.model';
import type { UserRepository } from '../repositories/user.repository';

export class UserSecretReader {
  static async read(opts: { userRepository: UserRepository; id: string }) {
    const { userRepository, id } = opts;
    const [fullUser] = await userRepository.connector
      .select()
      .from(userTable)
      .where(eq(userTable.id, id));

    return fullUser;
  }
}
```

## Limits

- `properties.hidden` is result exclusion, not encryption or access control.
- To scope rows instead of columns, use `settings.access` (see [Row scope and the write guard](/references/base/models-reference/decorators-and-entities#row-scope-and-the-write-guard)).
