# Function Patterns

Why does IGNIS pass `{ name }` even to a function with a single argument? Think of labeled shipping boxes: a positional argument looks shorter while there is only one value, but the moment a second option arrives, every call site breaks.

## Exports and Function Shape

Use named exports everywhere; reserve `export default` for config files (such as `oxlint.config.ts`) or lazy UI components.

Exported functions live as static methods on a role class (`Parser.toNumber`, `URLPolicy.assertSafeURL`), never as standalone exported arrows or `function` declarations (only existing framework exports like `getError` are exempt). Local unexported helpers are arrow functions with block bodies and explicit `return` (`func-style` bans `function` declarations outside tests; `@venizia/arrow-body-style` bans implicit returns).

```typescript
export class SlugFormatter {
  static toPath(opts: { slug: string }): string {
    const { slug } = opts;

    return `/${slug.trim().toLowerCase()}`;
  }
}

// Local helper: block-body arrow with explicit return
const normalizeTag = (opts: { tag: string }): string => {
  const { tag } = opts;

  return tag.trim().toLowerCase();
};
```

## The `opts` Object Rule

Every function, public method, and non-injected constructor takes a single object parameter named `opts`, destructured on line 1 - even for one parameter, and including dispatch calls (`invoke({ command, args })`). Group related options into one nested object (`{ limit: { default: 20, max: 100 } }`, not `{ defaultLimit, maxLimit }`).

```typescript
export class UserService {
  createUser(opts: { name: string; email: string; role?: string }): { name: string; email: string } {
    const { name, email } = opts;

    return { name, email };
  }

  isValidEmail(opts: { email: string }): boolean {
    const { email } = opts;

    return email.includes('@');
  }
}
```

**One exception - type guards:** TypeScript type predicates (`value is T`) can only narrow a direct parameter, never a property of `opts`. Keep the candidate positional on guards (`ConstClass.isValid(value)`, `ApplicationError.isApplicationError(error)`, `Parser.isRecord(value)`). Plain boolean checks still take `opts`. `@venizia/max-params-own` also caps positional parameters at 5 on authored functions (library callbacks and `@inject` constructors are exempt).

## Verb Prefixes

Open static and helper method names with a verb stating what the call does:

| Prefix | Purpose | Example |
| --- | --- | --- |
| `generate*` | Create column or schema definitions | `PostgresIdEnricher.generateColumnDefs()` |
| `build*` | Construct structured values or classes | `CRUDControllerFactory.build()`, `BindingKey.build()` |
| `to*` | Convert input types | `Parser.toCamelCase()`, `Parser.toNumber()` |
| `is*` | Boolean check or type guard | `ApplicationError.isApplicationError()`, `Execution.isPromiseLike()` |
| `has*` | Existence or ownership check | `hasBucket()` |
| `assert*` | Validate and throw on failure | `URLPolicy.assertSafeURL()`, `URLBuilder.assertBase()` |
| `extract*` | Pull a component from a composite value | `extractTimestamp()`, `extractWorkerId()` |
| `enrich*` | Add derived columns or fields | `PostgresUserAuditEnricher.enrich()` |
| `resolve*` | Resolve flexible inputs to one value | `Resolver.resolveValue()`, `ClassResolver.resolveClass()` |

Use `is*` when callers branch on `true`/`false`. Use `assert*` when every caller would throw on failure, keeping one error code in one place.

## Class Scope and Timing

Pass `super({ scope: ClassName.name })` on `BaseHelper`, `BaseService`, and `BaseRESTController` subclasses. Time slow operations with `Timing.measure` (`@venizia/ignis-helpers/core`):

```typescript
import { BaseService } from '@venizia/ignis';
import { Timing } from '@venizia/ignis-helpers/core';

export class SyncService extends BaseService {
  constructor() {
    super({ scope: SyncService.name });
  }

  async syncAll(): Promise<void> {
    await Timing.measure({
      logger: this.logger,
      level: 'info',
      scope: SyncService.name,
      description: 'Sync records',
      task: async () => {
        await Promise.resolve();
      },
    });
  }
}
```

Always pass `logger: this.logger` to `Timing.measure`: when omitted, `logger` defaults to `console` (`level` defaults to `'debug'`, `description` defaults to `'Executing'`). For method-scoped logging (`this.logger.for('method')`) and redaction rules, see [Control Flow & Organization](./control-flow).

## See Also

- [Naming Conventions](./naming-conventions) - Class, file, and acronym rules
- [Control Flow & Organization](./control-flow) - Logging and error handling
- [Type Safety](./type-safety) - Explicit return types and generics
