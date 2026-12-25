# Constants & Configuration

What happens when a request sends `'archived'` to a field typed as `'active' | 'inactive'`? TypeScript erases union types at compile time, so without a runtime list your boundary check has nothing to validate against.

## Const Classes Over Enums and Unions

Represent every enumerable string set as a class extending `ConstClass` (`@venizia/ignis-helpers/common`), paired with `TConstValue<typeof X>`:

- `values()` returns a cached non-empty tuple of all string statics (inherited values first) and throws if none exist.
- `isValid(value)` validates at runtime and narrows `value` to `TConstValue<typeof X>`.
- New const classes use `UPPER_CASE` values matching their keys (`ROLLED_BACK = 'ROLLED_BACK'`); status classes take their values from `Statuses` (see [Statuses](/references/utilities/statuses)). Existing framework classes keep their stored values.

```typescript
import { Statuses } from '@venizia/ignis';
import { ConstClass, HTTP, type TConstValue } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';

export class UserStatuses extends ConstClass {
  static readonly ACTIVATED = Statuses.ACTIVATED;
  static readonly DEACTIVATED = Statuses.DEACTIVATED;
  static readonly PENDING = Statuses.PENDING;
}

export type TUserStatus = TConstValue<typeof UserStatuses>;

export class UserStatusValidator {
  static assertValid(opts: { status: string }): TUserStatus {
    const { status } = opts;

    if (!UserStatuses.isValid(status)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: `[UserStatusValidator][assertValid] Invalid status: ${status} | Valid: ${UserStatuses.values().join(', ')}`,
      });
    }

    return status;
  }
}
```

Never use TypeScript `enum` or `const enum`. Standard enums emit non-tree-shakable IIFEs and make `keyof typeof` return keys instead of values; a `const enum` from another package cannot be read under `isolatedModules`, which the presets turn on. `@venizia/const-class-values` warns on exported raw string-literal unions. Numeric or module namespace objects (like `HTTP`) do not extend `ConstClass`.

## Configuration Options

Define `DEFAULT_OPTIONS`, merge overrides with `Object.assign({}, DEFAULT_OPTIONS, opts)`, and validate required keys inside a constructor taking `opts`:

```typescript
import { HTTP } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';

interface ITokenServiceOptions {
  jwtSecret: string;
  issuer?: string;
}

const DEFAULT_OPTIONS: Partial<ITokenServiceOptions> = {
  issuer: 'ignis-app',
};

export class TokenService extends BaseHelper {
  readonly options: ITokenServiceOptions;

  constructor(opts: ITokenServiceOptions) {
    super({ scope: TokenService.name });

    const merged = Object.assign({}, DEFAULT_OPTIONS, opts);

    if (!merged.jwtSecret) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[TokenService] Missing jwtSecret | Provide a non-empty signing secret',
      });
    }

    this.options = merged;
  }
}
```

Express measured quantities in public options as `{ value, unit }` with `IDuration`/`DurationUnits` or `ISize`/`SizeUnits` (`@venizia/ignis-helpers/common`), never bare numbers like `timeoutMs` or `maxBytes` (`@venizia/no-unit-suffixed-quantity`).

## Environment Variables (`AppEnvs`)

Read `APP_ENV_*` variables through `AppEnvs` (`@venizia/ignis-helpers`) using key constants, never `process.env` directly:

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';
import { Parser } from '@venizia/ignis-helpers/core';

export class EnvironmentKeys {
  static readonly APP_ENV_STRIPE_KEY = 'APP_ENV_STRIPE_KEY';
  static readonly APP_ENV_MAX_RETRIES = 'APP_ENV_MAX_RETRIES';
}

const stripeKey = AppEnvs.getRequired(EnvironmentKeys.APP_ENV_STRIPE_KEY);

const maxRetries = AppEnvs.get(EnvironmentKeys.APP_ENV_MAX_RETRIES, {
  transform: (raw) => {
    return Parser.toNumber({ input: raw });
  },
  defaultValue: 3,
});
```

Key `AppEnvs` behaviors:

- **Prefix filter:** Only keys starting with `APP_ENV` (`APPLICATION_ENV_PREFIX` overrides) are loaded at startup; other keys read back as `undefined`.
- **Blank vs. unset:** With `defaultValue`, unset or blank (`KEY=` or spaces) returns `defaultValue` and skips `transform`. Without `defaultValue`, `get` returns `''` unchanged. `'0'` and `'false'` are values, not blank.
- **Required reads:** `AppEnvs.getRequired(key)` throws on unset, blank, or `null`/`undefined` transform output, and takes no `defaultValue`.
- **Raw strings only:** Pass `transform` (such as `Parser.toNumber` or `Parser.toBoolean`) to convert and reject bad text.

`@venizia/prefer-framework-api` flags `process.env.APP_ENV_*`, `AppEnvs.get(key) ?? 'literal'`, `=== 'true'`/`'false'` comparisons, and outer `Number(...)` or `parseInt(...)` wrappers around `AppEnvs.get`.

## See Also

- [Naming Conventions](./naming-conventions) - Identifier and file naming
- [Type Safety](./type-safety) - Derived types and generics
- [Configuration Reference](../../references/configuration/) - Environment reference
