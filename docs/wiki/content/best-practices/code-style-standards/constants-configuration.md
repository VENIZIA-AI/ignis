# Constants & Configuration

Best practices for defining constants and managing configuration.

## Constants Pattern

**Prefer static classes over enums** for better tree-shaking and extensibility.

### Basic Constants

```typescript
export class Authentication {
  static readonly STRATEGY_BASIC = 'basic';
  static readonly STRATEGY_JWT = 'jwt';
  static readonly TYPE_BEARER = 'Bearer';
}

export class HealthCheckRESTPaths {
  static readonly ROOT = '/';
  static readonly PING = '/ping';
}
```

### Typed Constants with Validation

For constants that need type extraction and runtime validation, use this pattern:

```typescript
import { ConstClass, TConstValue } from '@venizia/ignis-helpers';

// 1. Extend ConstClass: it adds values() and isValid(value)
export class DocumentUITypes extends ConstClass {
  // 2. Define static readonly values
  static readonly SWAGGER = 'swagger';
  static readonly SCALAR = 'scalar';
}

// 3. Extract union type from class values
export type TDocumentUIType = TConstValue<typeof DocumentUITypes>;
// Result: 'swagger' | 'scalar'
```

### Full Example with Usage

```typescript
import { ConstClass, TConstValue } from '@venizia/ignis-helpers';

export class UserStatuses extends ConstClass {
  static readonly ACTIVE = 'active';
  static readonly INACTIVE = 'inactive';
  static readonly PENDING = 'pending';
  static readonly BANNED = 'banned';
}

UserStatuses.values(); // ['active', 'inactive', 'pending', 'banned']
UserStatuses.isValid('active'); // true, and narrows the argument to TUserStatus

// Type-safe union type
export type TUserStatus = TConstValue<typeof UserStatuses>;
// Result: 'active' | 'inactive' | 'pending' | 'banned'

// Usage in interfaces
interface IUser {
  id: string;
  status: TUserStatus; // Type-safe!
}

// Usage with validation
const updateUserStatus = (opts: { userId: string; status: string }) => {
  const { status } = opts;

  if (!UserStatuses.isValid(status)) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.BadRequest,
      message: `Invalid status: ${status}. Valid: ${UserStatuses.values().join(', ')}`,
    });
  }
  // status is validated at runtime
};
```

## Enum vs Static Class Comparison

| Aspect | Static Class | TypeScript Enum |
|--------|--------------|-----------------|
| Tree-shaking | Full support | Partial (IIFE blocks it) |
| Bundle size | Minimal | Larger (IIFE wrapper) |
| Runtime validation | `isValid()` and `values()` from `ConstClass` | O(n) with `Object.values()` |
| Type extraction | `TConstValue<typeof X>` → values | `keyof typeof X` → keys (not values!) |
| Add methods | Yes | Not possible |
| Compiled output | Clean class | IIFE wrapper |

**Compiled JavaScript:**

```typescript
// Enum compiles to IIFE (not tree-shakable)
var UserStatus;
(function (UserStatus) {
  UserStatus["ACTIVE"] = "active";
})(UserStatus || (UserStatus = {}));

// Static class compiles cleanly
class UserStatuses { }
UserStatuses.ACTIVE = 'active';
```

**Type Extraction Difference:**

```typescript
// Enum - extracts KEYS
type T = keyof typeof UserStatus; // 'ACTIVE' | 'INACTIVE'

// Static Class - extracts VALUES
type T = TConstValue<typeof UserStatuses>; // 'active' | 'inactive'
```

**When to use `const enum`:** Only for numeric flags with no iteration needed (values are inlined, zero runtime). But doesn't work with `--isolatedModules`.

**Verdict:** Use Static Class for 90% of cases - better tree-shaking, easy validation, type-safe values, extensible with methods.

## Configuration Patterns

### Default Options

Every configurable class should define `DEFAULT_OPTIONS`:

```typescript
const DEFAULT_OPTIONS: IHealthCheckOptions = {
  restOptions: { path: '/health' },
};

const DEFAULT_SERVER_OPTIONS: Partial<IServerOptions> = {
  identifier: 'SOCKET_IO_SERVER',
  path: '/io',
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
};
```

### Option Merging

```typescript
// In component constructor or binding
const extraServerOptions =
  this.application.get<Partial<IServerOptions>>({
    key: SocketIOBindingKeys.SERVER_OPTIONS,
    isOptional: true,
  }) ?? {};

this.serverOptions = Object.assign({}, DEFAULT_SERVER_OPTIONS, extraServerOptions);
```

### Constructor Validation

Validate required options in the constructor:

```typescript
constructor(options: IJWSTokenServiceOptions) {
  super({ scope: JWSTokenService.name });

  if (!options.jwtSecret) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[JWSTokenService] Invalid jwtSecret',
    });
  }

  if (!options.getTokenExpiresFn) {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: '[JWSTokenService] Invalid getTokenExpiresFn',
    });
  }

  this.options = options;
}
```

## Environment Variables Management

Avoid using `process.env` directly in your business logic. Instead, use the `AppEnvs`
helper and define your keys as constants.

Two constraints it enforces:

- Only variables whose name starts with the prefix (`APP_ENV` by default, override with
  `APPLICATION_ENV_PREFIX`) are visible. Anything else reads back as `undefined`.
- Values are raw strings. A non-string type parameter is an assertion, not a conversion - pass
  `transform` to actually convert.

**Define Keys (`src/common/environments.ts`):**
```typescript
export class EnvironmentKeys {
  static readonly APP_ENV_STRIPE_KEY = 'APP_ENV_STRIPE_KEY';
  static readonly APP_ENV_MAX_RETRIES = 'APP_ENV_MAX_RETRIES';
}
```

**Usage:**
```typescript
import { AppEnvs, Parser } from '@venizia/ignis-helpers';
import { EnvironmentKeys } from '#src/common/environments';

// Correct usage
const stripeKey = AppEnvs.get(EnvironmentKeys.APP_ENV_STRIPE_KEY);

// Numbers need an explicit transform - the stored value is a string. A value that is not a number throws.
const retries = AppEnvs.get(EnvironmentKeys.APP_ENV_MAX_RETRIES, {
  transform: raw => Parser.toNumber({ input: raw }),
  defaultValue: 3,
});
```

`defaultValue` applies when a variable is unset or blank (`KEY=` or only spaces); `??` does not, so `AppEnvs.get(key) ?? 'x'` gives `''` for a blank value. Without a `defaultValue`, `get` returns `''` unchanged, and `'0'` and `'false'` are values, not blank. The `@venizia/prefer-framework-api` lint rule reports `??` fallbacks and number conversions around a read.

## See Also

- [Naming Conventions](./naming-conventions) - Constant naming
- [Type Safety](./type-safety) - Type extraction patterns
- [Configuration Reference](../../references/configuration/) - Environment variables
