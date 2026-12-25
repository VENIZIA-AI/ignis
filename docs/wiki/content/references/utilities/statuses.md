---
title: Statuses
description: Shared lifecycle status code conventions, format vs membership checks, and domain subsets
difficulty: beginner
---

# Statuses

`Statuses` is a static catalog of `'NNN_NAME'` lifecycle codes where the leading digit (`0`-`5`) encodes the phase. Your editor lists all 43 constants and the `*_SCHEME_SET` members; this page covers the rules and traps.

Import `Statuses` and `CommonStatuses` from `@venizia/ignis-kernel/statuses` in browser bundles (imports nothing else). On servers, import from `@venizia/ignis` or `@venizia/ignis-kernel`.

## Quick Example

```typescript
import { Statuses } from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';

if (Statuses.isCompleted(order.status) || Statuses.isFailed(order.status)) {
  throw getError({ message: 'Cannot modify a terminal order' });
}

const failedJobs = await jobRepository.find({
  filter: {
    where: { status: { inq: [...Statuses.FAILED_SCHEME_SET] } },
    limit: 50,
  },
});
```

## Phase Prefix Contract

| Prefix | Phase | Reversibility |
| --- | --- | --- |
| `0xx` | Initial | N/A |
| `1xx` | Pending | Reversible |
| `2xx` | Active | Reversible |
| `3xx` | Completed | Positive terminal |
| `4xx` | Inactive | Negative, reversible |
| `5xx` | Failed | Negative terminal |

Guard **both** `isCompleted` (`3xx`) and `isFailed` (`5xx`) before mutating a terminal record; `4xx` states can be reversed.

## Traps and Subtle Differences

- **Format check vs set membership:** `Statuses.isValid(status)` only tests `/^[0-5]\d{2}_[A-Z0-9_]+$/`, so custom codes (and made-up values like `'299_FOO'`) pass. Call `Statuses.SCHEME_SET.has(status)` to accept only the 43 built-in codes.
- **Phase helpers check one character only:** `isInitial` through `isFailed` call `status.startsWith('0')`..`status.startsWith('5')` without checking the `'NNN_NAME'` shape (so `'2abc'` returns `true` for `isActive`). Do not use them on domain classes whose prefixes are ordinal steps like `900_*`.
- **Subsets check membership:** Unlike `Statuses.isValid`, `MigrationStatuses` (`UNKNOWN`, `SUCCESS`, `FAIL`) and `CommonStatuses` (`UNKNOWN`, `ACTIVATED`, `DEACTIVATED`, `BLOCKED`, `ARCHIVED`), plus inherited `UserStatuses` and `RoleStatuses`, check `SCHEME_SET.has(scheme)` (they have no `values()`, so checks and schemas read `[...CommonStatuses.SCHEME_SET]`).
- **Empty subclasses:** `UserStatuses` and `RoleStatuses` extend `CommonStatuses` with no additions.
- **`UserTypes` is not a status class:** It extends `ConstClass` (`values()`, `isValid(value: unknown)`), has no `SCHEME_SET`, and classifies user origin (`SYSTEM`, `LINKED`).

## Custom Status Classes

When a model needs its own subset, extend `ConstClass` with members pointing at `Statuses` (adding a free `0xx`-`5xx` code only for a state `Statuses` lacks), and call `Statuses.isActive(...)` and its siblings for phase checks:

```typescript
import { ConstClass, type TConstValue } from '@venizia/ignis-helpers/common';
import { Statuses } from '@venizia/ignis-kernel/statuses';

export class OrderStatuses extends ConstClass {
  static readonly DRAFT = Statuses.DRAFT;
  static readonly PROCESSING = Statuses.PROCESSING;
  static readonly SHIPPING = '209_SHIPPING';
  static readonly COMPLETED = Statuses.COMPLETED;
  static readonly CANCELLED = Statuses.CANCELLED;
}

export type TOrderStatus = TConstValue<typeof OrderStatuses>;

OrderStatuses.isValid(OrderStatuses.SHIPPING); // true
Statuses.isActive(OrderStatuses.SHIPPING); // true
```

## See also

- [Models](/references/base/models) - Entity definitions carrying a `status` column.
- [Filter System](/references/base/filter-system/) - `inq` and `nin` operators used with `*_SCHEME_SET`.
