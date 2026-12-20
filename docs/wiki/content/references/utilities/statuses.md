---
title: Statuses
description: Shared catalog of lifecycle status codes and domain subsets
difficulty: beginner
---

# Statuses

`Statuses` is a static catalog of lifecycle status codes (`'NNN_NAME'`). Every entity uses the same vocabulary for initial, pending, active, completed, inactive, and failed states.

For the full tables of all 43 status codes, sets, and validation methods, see [Statuses - Full Reference](/references/utilities/statuses-reference).

## Quick Example

```typescript
import { Statuses } from '@venizia/ignis';

const job = await jobRepository.create({
  data: { name: 'send-email', status: Statuses.QUEUED },
});

if (Statuses.isActive(job.status)) {
  console.log('Job is running');
} else if (Statuses.isFailed(job.status)) {
  console.log('Job failed permanently');
}
```

For browser bundles, import `Statuses` and `CommonStatuses` from `@venizia/ignis-kernel/statuses`: that subpath imports nothing else.

## How It Works

- **Numeric prefix encodes the phase:** Each code follows `'NNN_NAME'` (for example `'302_SUCCESS'`). The leading digit `0`-`5` maps to one of six phases.
- **Format check vs set membership:** `Statuses.isInitial` through `isFailed` inspect only the leading digit (`startsWith`), and `Statuses.isValid` checks the `'NNN_NAME'` format so custom subclass codes pass. Use `Statuses.SCHEME_SET.has(status)` (or a `*_SCHEME_SET`) to check membership in the built-in codes.
- **Specialized domain classes:** `MigrationStatuses`, `CommonStatuses`, `UserStatuses`, and `RoleStatuses` expose named subsets of `Statuses`. `CommonStatuses.isValid` and `MigrationStatuses.isValid` check `SCHEME_SET` membership.
- **DI keys live separately:** `BindingNamespaces` and `CoreBindings` are unrelated to entity lifecycle; see [Dependency Injection Reference](/references/base/dependency-injection).

### The Six Phases

| Prefix | Phase | Meaning | Reversibility |
| --- | --- | --- | --- |
| `0xx` | Initial | Creation or draft state | N/A |
| `1xx` | Pending | Awaiting action or decision | Reversible |
| `2xx` | Active | In progress or running | Reversible |
| `3xx` | Completed | Positive terminal state | Terminal |
| `4xx` | Inactive | Negative but reversible | Reversible |
| `5xx` | Failed | Negative terminal state | Terminal |

### Specialized Classes

| Class | Scope |
| --- | --- |
| `MigrationStatuses` | `UNKNOWN`, `SUCCESS`, `FAIL` (database migration tracking). |
| `CommonStatuses` | `UNKNOWN`, `ACTIVATED`, `DEACTIVATED`, `BLOCKED`, `ARCHIVED` (shared entity states). |
| `UserStatuses` | Extends `CommonStatuses` with no additions (user account states). |
| `RoleStatuses` | Extends `CommonStatuses` with no additions (role lifecycle states). |

## Common Tasks

Set a status using the constant rather than a raw string literal:

```typescript
await orderRepository.updateById({
  id: orderId,
  data: { status: Statuses.PROCESSING },
});
```

Guard terminal states before mutating:

```typescript
if (Statuses.isCompleted(order.status) || Statuses.isFailed(order.status)) {
  throw getError({ message: 'Cannot modify a terminal order' });
}
```

Filter a query by phase using a `*_SCHEME_SET`:

```typescript
const failedJobs = await jobRepository.find({
  filter: { where: { status: { inq: [...Statuses.FAILED_SCHEME_SET] } } },
});
```

Validate an incoming status string before writing:

```typescript
if (!Statuses.isValid(newStatus)) {
  throw getError({ message: `Invalid status: ${newStatus}` });
}
```

Use a domain subset for users or roles:

```typescript
import { UserStatuses } from '@venizia/ignis';

await userRepository.updateById({
  id: userId,
  data: { status: UserStatuses.ACTIVATED },
});
```

Classify a user's origin with `UserTypes` (`ConstClass` with `SYSTEM` and `LINKED`, not a status):

```typescript
import { UserStatuses, UserTypes } from '@venizia/ignis';

await userRepository.create({
  data: { email: 'system@app.com', type: UserTypes.SYSTEM, status: UserStatuses.ACTIVATED },
});
```

## See Also

- [Statuses - Full Reference](/references/utilities/statuses-reference) - Every code, set, validator, and specialized class.
- [Models](/references/base/models) - Entity definitions carrying a `status` column.
- [Repositories](/references/base/repositories/) - Querying and updating by status.
- [Filter System](/references/base/filter-system/) - `inq` and `nin` operators used with `*_SCHEME_SET`.
- [Dependency Injection Reference](/references/base/dependency-injection) - `BindingNamespaces` and `CoreBindings`.
