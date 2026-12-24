# Naming Conventions

Have you ever opened a folder and wasted five minutes guessing whether user queries live in `userRepo.ts`, `users.ts`, or `user.util.ts`? Predictable names work like a library call number: once you know the entity and its role, you know the exact path and symbol name without searching.

## Identifiers, Acronyms, and Roles

Write full words everywhere - classes, variables, properties, and type parameters (`ProductRepository<TDocument>`, never `ProductRepo<TDoc>` or `TC`).

Keep these acronyms uppercase inside or at the end of a name: `HTTP`, `GRPC`, `SQL`, `JSON`, `API`, `URL`, `UID`, and `IPC` (`HTTPSender`, `baseURL`, `getURLs`). At the start of a camelCase value or member, lowercase them (`httpClient`, `url`). Proper names and `Id` stay mixed case (`Postgres`, `Sqlite`, `userId`).

Name classes by their role suffix (`[Feature]Component`, `Controller`, `Service`, `Repository`, `Strategy`, `Factory`, `Helper`). Never create `*Utility` classes, `*.util.ts` files, or `utils/` folders - name a static class for what it does (`Parser`, `Execution`, `Timing`).

## Folders and Files

Domain folders are singular (`mail/`, `logger/`, `secret/`); role folders are plural (`controllers/`, `models/`, `repositories/`, `services/`). Every folder has an `index.ts` barrel that only re-exports. Once a folder has three or more subfolders, its only loose file is `index.ts` - never leave `component.ts` or `controller.ts` loose beside `common/`.

```text
src/components/mail/
├── index.ts
├── common/               # constants.ts, errors.ts, keys.ts, types.ts, index.ts
├── component/            # component.ts, index.ts
├── controllers/          # mail.controller.ts, index.ts
└── services/             # mail.service.ts, index.ts
```

Use kebab-case and pick one file pattern per entity:

- **`<name>.<role>.ts`** (singular role) when a folder holds several entities (`product.repository.ts`, `jwt-token.service.ts`).
- **Bare `<role>.ts`** inside an entity folder (`category/schema.ts`, `category/model.ts`) - never repeat the folder name (`category/category.schema.ts`).
- **Plural bare names** for shared declarations (`types.ts`, `constants.ts`, `keys.ts`, `errors.ts`), never `user.types.ts` or `.type.ts`.

> [!WARNING]
> Never put `<stem>.ts` beside `<stem>/` in the same folder (such as `metadata.ts` next to `metadata/index.ts`). Extensionless imports silently pick the file and skip `metadata/index.ts`. Move the file into the folder under a role name and re-export it from the barrel.

## Types and Wire Boundaries

`typescript/naming-convention` enforces `I` on interfaces (`IAuthService`) and `T` (or `*Type`) on type aliases (`TSignInRequest`).

Keep all fields in your own types camelCase. Confine `snake_case` wire keys to mapper boundaries using string-literal indexing, never lint disables:

```typescript
interface IOrderSummary {
  createdAt: string;
}

export class OrderMapper {
  static toSummary(opts: { row: Record<string, string> }): IOrderSummary {
    const { row } = opts;

    return { createdAt: row['created_at'] ?? '' };
  }
}
```

## Binding Keys

Define container keys in a static class with `BindingKey.build<T>({ key: '@app/<component>/<feature>' })` (`@venizia/ignis-inversion`) so container lookups stay typed:

```typescript
import { BindingKey } from '@venizia/ignis-inversion';

interface IHealthCheckOptions {
  restOptions: { path: string };
}

export class HealthCheckBindingKeys {
  static readonly HEALTH_CHECK_OPTIONS = BindingKey.build<IHealthCheckOptions>({
    key: '@app/health-check/options',
  });
}
```

## Private Fields and Nullable Caches

The naming rule allows a leading `_` on private and protected members to separate fields from parameters. Repositories have no constructor (`@repository({ model, dataSource })` wires them); services and controllers decorate every constructor parameter with `@inject`.

When caching a lazy value that may legitimately evaluate to `undefined`, type the field with `TNullable<T>` (`@venizia/ignis-helpers/common`) and use `null` as the "uncomputed" sentinel (`@venizia/prefer-tnullable` flags hand-written `T | null | undefined`):

```typescript
import type { TNullable } from '@venizia/ignis-helpers/common';
import { BaseService, inject } from '@venizia/ignis';

class CatalogRepository {
  loadDefaults(): Record<string, unknown> | undefined {
    return undefined;
  }
}

export class CatalogService extends BaseService {
  // null = uncomputed; undefined = computed with no value
  private _defaults: TNullable<Record<string, unknown>> = null;

  constructor(
    @inject({ target: CatalogRepository })
    private _catalogRepository: CatalogRepository,
  ) {
    super({ scope: CatalogService.name });
  }

  get defaults(): Record<string, unknown> | undefined {
    if (this._defaults !== null) {
      return this._defaults;
    }

    this._defaults = this._catalogRepository.loadDefaults();

    return this._defaults;
  }
}
```

## See Also

- [Type Safety](./type-safety) - Generics and shared type shapes
- [Function Patterns](./function-patterns) - Static classes and verb prefixes
- [Constants & Configuration](./constants-configuration) - `ConstClass` and `AppEnvs`
