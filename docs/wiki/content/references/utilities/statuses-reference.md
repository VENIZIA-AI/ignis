---
title: Statuses - Full Reference
description: Complete reference for every status code, group set, validation method, and specialized status class
difficulty: beginner
---

# Statuses - Full Reference

Complete reference for `Statuses`, its group sets, validators, and specialized domain classes (`MigrationStatuses`, `CommonStatuses`, `UserStatuses`, `RoleStatuses`, `UserTypes`). For an introduction, see the [Statuses overview](/references/utilities/statuses).

For `BindingNamespaces` and `CoreBindings`, see the [Dependency Injection Reference](/references/base/dependency-injection).

## `Statuses`

A static class of `'NNN_NAME'` status constants grouped by numeric prefix, with `Set<string>` groupings and phase validators.

Import `Statuses` and `CommonStatuses` from `@venizia/ignis-kernel/statuses` in browser bundles: that entry exports only those two classes and imports nothing else. On servers, import from `@venizia/ignis` or `@venizia/ignis-kernel`.

### Status Code Scheme

| Prefix | Category | Meaning | Reversibility |
| --- | --- | --- | --- |
| `0xx` | Initial | Entity creation or draft state | N/A |
| `1xx` | Pending | Awaiting action or decision | Reversible |
| `2xx` | Active | In progress or running | Reversible |
| `3xx` | Completed | Positive terminal state | Terminal |
| `4xx` | Inactive | Negative but reversible | Reversible |
| `5xx` | Failed | Negative terminal state | Terminal |

### `0xx` - Initial States

| Constant | Value | Description |
| --- | --- | --- |
| `UNKNOWN` | `'000_UNKNOWN'` | Unknown or uninitialized state. |
| `DRAFT` | `'001_DRAFT'` | Draft state, not yet finalized. |

### `1xx` - Pending / Waiting States

| Constant | Value | Description |
| --- | --- | --- |
| `NEW` | `'100_NEW'` | Newly created, not yet processed. |
| `QUEUED` | `'101_QUEUED'` | Queued for processing. |
| `SCHEDULED` | `'102_SCHEDULED'` | Scheduled for future execution. |
| `PENDING` | `'103_PENDING'` | Awaiting action or decision. |
| `IN_REVIEW` | `'104_IN_REVIEW'` | Under review or approval process. |
| `OPEN` | `'105_OPEN'` | Open for work, unlike `NEW`, which was only just created. |
| `SUBMITTED` | `'106_SUBMITTED'` | Handed in by its author and waiting for the next step, unlike `PENDING`. |

### `2xx` - Active / Running States

| Constant | Value | Description |
| --- | --- | --- |
| `ENABLED` | `'200_ENABLED'` | Feature or entity is enabled. |
| `ACTIVATED` | `'201_ACTIVATED'` | Account or service is active. |
| `RUNNING` | `'202_RUNNING'` | Process is currently running. |
| `PROCESSING` | `'203_PROCESSING'` | Being actively processed. |
| `SENT` | `'204_SENT'` | Message or item has been sent. |
| `RECEIVED` | `'205_RECEIVED'` | Message or item has been received. |
| `READY` | `'206_READY'` | Prepared and able to start, unlike `ENABLED`, which only says it is switched on. |
| `PUBLISHED` | `'207_PUBLISHED'` | Made visible to its audience. |
| `ISSUED` | `'208_ISSUED'` | Formally issued (for example an invoice or ticket) and in force. |

### `3xx` - Completed States

Positive terminal states.

| Constant | Value | Description |
| --- | --- | --- |
| `PARTIAL` | `'300_PARTIAL'` | Partially completed. |
| `APPROVED` | `'301_APPROVED'` | Approved by reviewer. |
| `SUCCESS` | `'302_SUCCESS'` | Successfully completed. |
| `COMPLETED` | `'303_COMPLETED'` | Fully completed. |
| `SETTLED` | `'304_SETTLED'` | Finalized or settled. |
| `CONFIRMED` | `'305_CONFIRMED'` | Confirmed by user or system. |
| `RESOLVED` | `'306_RESOLVED'` | Problem or request is dealt with, unlike `COMPLETED`, which finishes a piece of work. |

### `4xx` - Inactive States

Negative but reversible: the entity can be reactivated.

| Constant | Value | Description |
| --- | --- | --- |
| `DISABLED` | `'400_DISABLED'` | Feature or entity is disabled. |
| `DEACTIVATED` | `'401_DEACTIVATED'` | Account or service is deactivated. |
| `SUSPENDED` | `'402_SUSPENDED'` | Temporarily suspended. |
| `BLOCKED` | `'403_BLOCKED'` | Access blocked (for example, banned user). |
| `CLOSED` | `'404_CLOSED'` | Closed but can be reopened. |
| `ARCHIVED` | `'405_ARCHIVED'` | Archived for record keeping. |
| `PAUSED` | `'406_PAUSED'` | Paused, can be resumed. |
| `REVOKED` | `'407_REVOKED'` | Permission or access revoked. |
| `REFUNDED` | `'408_REFUNDED'` | Payment or transaction refunded. |

### `5xx` - Failed / Error States

Negative terminal states: permanent failure or cancellation.

| Constant | Value | Description |
| --- | --- | --- |
| `FAIL` | `'500_FAIL'` | General failure. |
| `EXPIRED` | `'501_EXPIRED'` | Expired and no longer valid. |
| `TIMEOUT` | `'502_TIMEOUT'` | Operation timed out. |
| `SKIPPED` | `'503_SKIPPED'` | Intentionally skipped. |
| `ABORTED` | `'504_ABORTED'` | Aborted by system. |
| `CANCELLED` | `'505_CANCELLED'` | Cancelled by user or admin. |
| `DELETED` | `'506_DELETED'` | Soft deleted. |
| `REJECTED` | `'507_REJECTED'` | Rejected by reviewer. |
| `VOIDED` | `'508_VOIDED'` | Issued document made void, unlike `CANCELLED`, which stops before finishing. |

### Group Sets

Each phase exposes a static `Set<string>` of its built-in statuses, plus `SCHEME_SET` (union of all six):

| Set | Members |
| --- | --- |
| `INITIAL_SCHEME_SET` | `UNKNOWN`, `DRAFT` |
| `PENDING_SCHEME_SET` | `NEW`, `QUEUED`, `SCHEDULED`, `PENDING`, `IN_REVIEW`, `OPEN`, `SUBMITTED` |
| `ACTIVE_SCHEME_SET` | `ENABLED`, `ACTIVATED`, `RUNNING`, `PROCESSING`, `SENT`, `RECEIVED`, `READY`, `PUBLISHED`, `ISSUED` |
| `COMPLETED_SCHEME_SET` | `COMPLETED`, `SUCCESS`, `PARTIAL`, `SETTLED`, `APPROVED`, `CONFIRMED`, `RESOLVED` |
| `INACTIVE_SCHEME_SET` | `DISABLED`, `DEACTIVATED`, `SUSPENDED`, `BLOCKED`, `CLOSED`, `ARCHIVED`, `PAUSED`, `REVOKED`, `REFUNDED` |
| `FAILED_SCHEME_SET` | `FAIL`, `EXPIRED`, `TIMEOUT`, `SKIPPED`, `ABORTED`, `CANCELLED`, `DELETED`, `REJECTED`, `VOIDED` |
| `SCHEME_SET` | All 43 built-in statuses combined. |

```typescript
import { Statuses } from '@venizia/ignis';

// Built-in membership check
Statuses.ACTIVE_SCHEME_SET.has(order.status);

// Filter by phase
await jobRepository.find({
  filter: { where: { status: { inq: [...Statuses.FAILED_SCHEME_SET] } } },
});
```

### Validation Methods

Every method takes `status: string` and returns `boolean`:

| Method | Condition |
| --- | --- |
| `isInitial(status)` | `status.startsWith('0')` |
| `isPending(status)` | `status.startsWith('1')` |
| `isActive(status)` | `status.startsWith('2')` |
| `isCompleted(status)` | `status.startsWith('3')` |
| `isInactive(status)` | `status.startsWith('4')` |
| `isFailed(status)` | `status.startsWith('5')` |
| `isValid(status)` | Matches `/^[0-5]\d{2}_[A-Z0-9_]+$/` |

- `isValid` checks the **shape** (a digit `0`-`5`, two digits, underscore, then uppercase letters, digits, and underscores), not membership in the built-in 43 codes. Check `Statuses.SCHEME_SET.has(status)` to accept only built-in codes.
- The leading-digit rule belongs to `Statuses` and its subclasses. A domain class whose numeric prefix is an ordinal step (such as `900_*`) must not rely on these phase checks.

### Custom Status Classes

Extend `Statuses` and follow the phase prefix convention so inherited constants and checks apply to your new codes:

```typescript
import { Statuses } from '@venizia/ignis-kernel/statuses';

class OrderStatuses extends Statuses {
  static readonly SHIPPING = '209_SHIPPING';
}

OrderStatuses.isActive(OrderStatuses.SHIPPING); // true
OrderStatuses.isValid(OrderStatuses.SHIPPING); // true
OrderStatuses.ACTIVATED; // '201_ACTIVATED'
```

## Specialized Status Classes

Each class references `Statuses` constants directly and narrows the allowed set. Unlike `Statuses.isValid`, both `MigrationStatuses.isValid` and `CommonStatuses.isValid` check `SCHEME_SET.has(scheme)`.

### `MigrationStatuses`

```typescript
export class MigrationStatuses {
  static readonly UNKNOWN = Statuses.UNKNOWN; // '000_UNKNOWN'
  static readonly SUCCESS = Statuses.SUCCESS; // '302_SUCCESS'
  static readonly FAIL = Statuses.FAIL;       // '500_FAIL'

  static readonly SCHEME_SET = new Set([this.UNKNOWN, this.SUCCESS, this.FAIL]);

  static isValid(scheme: string): boolean;
}
```

### `CommonStatuses`

```typescript
export class CommonStatuses {
  static readonly UNKNOWN = Statuses.UNKNOWN;         // '000_UNKNOWN'
  static readonly ACTIVATED = Statuses.ACTIVATED;     // '201_ACTIVATED'
  static readonly DEACTIVATED = Statuses.DEACTIVATED; // '401_DEACTIVATED'
  static readonly BLOCKED = Statuses.BLOCKED;         // '403_BLOCKED'
  static readonly ARCHIVED = Statuses.ARCHIVED;       // '405_ARCHIVED'

  static readonly SCHEME_SET = new Set([
    this.UNKNOWN,
    this.ACTIVATED,
    this.DEACTIVATED,
    this.BLOCKED,
    this.ARCHIVED,
  ]);

  static isValid(scheme: string): boolean;
}
```

### `UserStatuses` and `RoleStatuses`

Both extend `CommonStatuses` with no additions, giving distinct named types for user and role domains:

```typescript
export class UserStatuses extends CommonStatuses {}
export class RoleStatuses extends CommonStatuses {}
```

### `UserTypes`

Not a status class: classifies user origin and extends `ConstClass` (inherits `values()` and `isValid(value: unknown)`, with no `SCHEME_SET`):

```typescript
export class UserTypes extends ConstClass {
  static readonly SYSTEM = 'SYSTEM';
  static readonly LINKED = 'LINKED';
}
```

## Usage Patterns

### Entity Lifecycle in a Service

```typescript
import { BaseService, Statuses } from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';

class OrderService extends BaseService {
  async createOrder(data: CreateOrderDto) {
    return this.orderRepository.create({ data: { ...data, status: Statuses.NEW } });
  }

  async processOrder(orderId: string) {
    await this.orderRepository.updateById({
      id: orderId,
      data: { status: Statuses.PROCESSING, startedAt: new Date() },
    });

    try {
      await this.paymentService.charge(orderId);
      await this.orderRepository.updateById({
        id: orderId,
        data: { status: Statuses.COMPLETED, completedAt: new Date() },
      });
    } catch (error) {
      await this.orderRepository.updateById({
        id: orderId,
        data: { status: Statuses.FAIL, failedAt: new Date() },
      });
      throw error;
    }
  }

  async cancelOrder(orderId: string) {
    const order = await this.orderRepository.findById({ id: orderId });
    if (Statuses.isCompleted(order.status) || Statuses.isFailed(order.status)) {
      throw getError({ message: 'Cannot cancel a completed or failed order' });
    }
    await this.orderRepository.updateById({
      id: orderId,
      data: { status: Statuses.CANCELLED },
    });
  }
}
```

### Validating a Status Transition

```typescript
import { Statuses } from '@venizia/ignis';
import { getError } from '@venizia/ignis-helpers';

function validateStatusTransition(from: string, to: string) {
  if (!Statuses.isValid(to)) {
    throw getError({ message: `Invalid status: ${to}` });
  }
  if (Statuses.isCompleted(from) || Statuses.isFailed(from)) {
    throw getError({ message: 'Cannot transition from a terminal state' });
  }

  return true;
}
```

## Best Practices

- **Use constants, never string literals:** Write `Statuses.COMPLETED` instead of `'303_COMPLETED'` so typos are caught at compile time.
- **Validate external input before writing:** Call `Statuses.isValid()` for format checks, or `Statuses.SCHEME_SET.has()` to restrict to built-in codes only.
- **Prefer `is*` helpers over raw set checks:** `Statuses.isActive(status)` works for custom `2xx` subclass codes as well as built-in ones.
- **Guard both terminal phases before mutating:** Check `Statuses.isCompleted(status) || Statuses.isFailed(status)`.

## See Also

- [Statuses Overview](/references/utilities/statuses) - Introduction and common tasks.
- [Dependency Injection Reference](/references/base/dependency-injection#corebindings) - `BindingNamespaces` and `CoreBindings`.
- [Models](/references/base/models) - Entity definitions using statuses.
- [Repositories](/references/base/repositories/) - Querying and updating by status.
- [Filter System](/references/base/filter-system/) - `inq` and `nin` operators for `*_SCHEME_SET`.
