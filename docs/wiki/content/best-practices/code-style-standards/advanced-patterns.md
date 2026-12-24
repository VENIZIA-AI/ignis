# Advanced Patterns

When deep inheritance gets brittle or circular imports break startup order, what patterns does IGNIS reach for? Each pattern below solves one structural problem with plain TypeScript.

## Mixins (`TMixinTarget`)

Compose reusable behavior across unrelated base classes with `TMixinTarget<T>` (`@venizia/ignis-helpers/common`). Constrain `T` whenever the mixin reads properties from the base class:

```typescript
import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import { LoggerFactory } from '@venizia/ignis-helpers/core';

type TWithId = {
  id: string;
};

export const TimestampMixin = <BaseClass extends TMixinTarget<TWithId>>(baseClass: BaseClass) => {
  return class extends baseClass {
    updatedAt: Date = new Date();

    touch(opts: { reason: string }): void {
      const { reason } = opts;
      const logger = LoggerFactory.getLogger([this.constructor.name]);

      this.updatedAt = new Date();
      logger.for('touch').debug('Updated %s | reason: %s', this.id, reason);
    }
  };
};
```

## Dynamic Class Factories (`XFactory.build`)

A static factory generates a configured class at startup. Follow two conventions:

- Extend nothing (`BaseHelper` is only for stateful helpers you instantiate or bind).
- Expose `static build(opts)` when building one kind of class, or `static from({ type, options })` plus typed shorthands (`fromX(opts)`) for multiple variants.

IGNIS uses this pattern in `CRUDControllerFactory.build` (`@venizia/ignis`):

```typescript
import { CRUDControllerFactory, CRUDRoutes, controller } from '@venizia/ignis';

// Omitting authenticate and authorize leaves all CRUDRoutes.READ routes public.
const UserCRUDController = CRUDControllerFactory.build({
  repository: UserRepository,
  routes: CRUDRoutes.READ,
});

@controller({ path: '/users' })
export class UserController extends UserCRUDController {}
```

> [!NOTE]
> `CRUDControllerFactory.build` registers generated routes after the subclass's `binding()`, so custom static paths in `binding()` win over `/{id}`. It also throws if every controller-level `authorize` spec uses `AuthorizationActions.READ` and a listed write route (`create`, `updateById`, `updateBy`, `deleteById`, `deleteBy`, `restoreById`, `restoreBy`) does not declare its own `authorize` or `authenticate: { skip: true }`.

A custom factory follows the same `build(opts)` shape without extending `BaseHelper`:

```typescript
import type { TAbstractMixinTarget } from '@venizia/ignis-helpers/common';
import { BaseService } from '@venizia/ignis';

export class ScopedServiceFactory {
  static build<TargetService extends TAbstractMixinTarget<BaseService>>(opts: {
    baseClass: TargetService;
    label: string;
  }) {
    const { baseClass, label } = opts;

    abstract class ScopedService extends baseClass {
      readonly label = label;
    }

    return ScopedService;
  }
}
```

## Value Resolvers (`TValueOrResolver`)

Accept `TValueOrResolver<T>` (`@venizia/ignis-inversion`) so callers can pass a direct value/class or a lazy `() => T` resolver to break import cycles. Resolve it with `Resolver.resolveValue({ value })` or `Resolver.resolveValueAsync({ value })` instead of writing `typeof value === 'function'` by hand:

```typescript
import { Resolver, type TValueOrResolver } from '@venizia/ignis-inversion';

class UserEntity {
  name = 'default';
}

const lazyEntity: TValueOrResolver<typeof UserEntity> = () => {
  return UserEntity;
};

const EntityClass = Resolver.resolveValue({ value: lazyEntity });
const instance = new EntityClass();
```

`Resolver.resolveValue` returns class constructors unchanged and only invokes plain functions.

> [!WARNING]
> `Resolver.isClass` tests `Function.prototype.toString.call(target)` against `/^class[\s{]/`. It requires ES2020+ output where native `class` syntax is preserved - transpiling to ES5 breaks it.

## Builders and Registries

Keep fluent builders and lookup registries aligned with `opts`, `ConstClass`, and `getError`:

```typescript
import { ConstClass, HTTP, type TConstValue } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

export class SortDirections extends ConstClass {
  static readonly ASC = 'ASC';
  static readonly DESC = 'DESC';
}

export type TSortDirection = TConstValue<typeof SortDirections>;

export class QueryBuilder {
  private _order: string[] = [];
  private _limit?: number;

  orderBy(opts: { field: string; direction?: TSortDirection }): this {
    const { field, direction = SortDirections.ASC } = opts;
    this._order.push(`${field} ${direction}`);

    return this;
  }

  limit(opts: { count: number }): this {
    const { count } = opts;
    this._limit = count;

    return this;
  }

  build(): { order: string[]; limit?: number } {
    return { order: this._order, limit: this._limit };
  }
}

export class StrategyRegistry<TStrategy> {
  private _strategies = new Map<string, TStrategy>();

  register(opts: { name: string; strategy: TStrategy }): void {
    const { name, strategy } = opts;

    if (this._strategies.has(name)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        message: `[StrategyRegistry][register] Duplicate strategy '${name}' | Use a unique name`,
      });
    }

    this._strategies.set(name, strategy);
  }

  get(opts: { name: string }): TStrategy {
    const strategy = this._strategies.get(opts.name);

    if (!strategy) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.NotFound,
        message: `[StrategyRegistry][get] Strategy '${opts.name}' not found | Register it first`,
      });
    }

    return strategy;
  }
}
```

## See Also

- [Type Safety](./type-safety) - Generics and shared type shapes
- [Repositories Reference](../../references/base/repositories/) - Repository hierarchy
- [Architectural Patterns](../architectural-patterns) - System-level patterns
