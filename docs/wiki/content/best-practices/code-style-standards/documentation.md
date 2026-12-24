# Documentation (TSDoc)

Comments rot faster than code - have you ever read a five-line explanation that described a function from six months ago? In IGNIS, comments are short and deliberate: write only the lasting constraint or public contract that TypeScript types cannot express.

## Inline Comments

Keep inline comments to 1-3 lines stating a lasting fact the code cannot show: an external contract, a runtime constraint, or a non-obvious invariant. Never restate the next line, record history/dates/PR numbers, narrate past decisions, or add decorative section banners.

```typescript
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { PinoLogger } from '@venizia/ignis-helpers/pino';

// Good: states a lasting bundling constraint the code cannot show
// pino is an optional peer; only a value import carries it into a compiled binary,
// so pass the class instead of resolving it by string.
LoggerFactory.use({ provider: PinoLogger });

// Avoid: restates the call and records history
// Switched to PinoLogger after review; calls LoggerFactory.use() with PinoLogger.
LoggerFactory.use({ provider: PinoLogger });
```

## Public API TSDoc

Every export reachable from a published package's `exports` entry carries TSDoc unless marked `@internal`. Skip TSDoc on private methods and self-explanatory internal helpers.

Write or update TSDoc in the same change as the code:

- Say only what the name and TypeScript types do not already tell the reader.
- Omit `{type}` inside `@param`, `@returns`, and `@throws` (write `@param opts.email - ...`, not `@param {string} email`).
- Never add mechanical `@param` lines for obvious parameters (`@param opts.id - The ID`).
- Stay within 3 lines (`@example`, and `@param`/`@default` on published exports, are exempt).

| Tag | When to Use |
| --- | --- |
| `@param` / `@returns` | Only when a constraint or semantic is not obvious from the type |
| `@default` | Default value of an optional property or parameter |
| `@throws` | Expected `ApplicationError` statuses or failure conditions |
| `@deprecated` | Deprecated export, always naming its replacement |
| `@internal` | Exported for package wiring only, excluded from public API docs |

## Examples

```typescript
import { ConstClass, type TConstValue, type TNullable } from '@venizia/ignis-helpers/common';
import { BaseService } from '@venizia/ignis';

export class SigningAlgorithms extends ConstClass {
  static readonly HS256 = 'HS256';
  static readonly HS384 = 'HS384';
  static readonly HS512 = 'HS512';
}

export type TSigningAlgorithm = TConstValue<typeof SigningAlgorithms>;

/** Configuration for JWT signing and verification. */
export interface IJWTStrategyOptions {
  /** Shared signing secret; never hardcode in source. */
  secret: string;
  /** @default SigningAlgorithms.HS256 */
  algorithm?: TSigningAlgorithm;
}

export class UserService extends BaseService {
  constructor() {
    super({ scope: UserService.name });
  }

  /**
   * Creates a user account. Email must be unique; the password is hashed here, never by the caller.
   *
   * @throws ApplicationError 409 if the email is already registered
   */
  async createUser(opts: { email: string; password: string }): Promise<{ id: string; email: string }> {
    const { email, password } = opts;

    await this.storeCredentials({ email, password });

    return { id: 'user-1', email };
  }

  async findById(opts: { id: string }): Promise<TNullable<{ id: string }>> {
    const { id } = opts;

    return { id };
  }

  /** @deprecated Use {@link findById} instead. */
  async getById(opts: { id: string }): Promise<TNullable<{ id: string }>> {
    return this.findById(opts);
  }

  private async storeCredentials(_opts: { email: string; password: string }): Promise<void> {}
}
```

## See Also

- [Type Safety](./type-safety) - Letting types replace redundant comments
- [Function Patterns](./function-patterns) - `opts` signatures and static classes
- [API Reference](../../references/) - Generated public API docs
