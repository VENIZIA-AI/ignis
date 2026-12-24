---
title: Authorization Getting Started
description: The permission graph behind IGNIS authorization, followed by seeding one grant and protecting one route end to end.
difficulty: beginner
---

# Authorization Getting Started

**How does IGNIS decide whether a signed-in user can run one action in one tenant?** Instead of scanning a flat rule table, it walks a permission graph from the user to a grant.

Picture a subway map: stations are users, roles, permissions, and domains, and each row in `PolicyDefinition` is one track connecting two stations. A request passes only when Casbin reaches an `allow` grant across every axis and matches no `deny`.

## The permission graph

A request asks four things at once: who (`subject`), where (`domain`), on what (`resource`), and to do what (`action`). `PolicyDefinition` stores two kinds of Casbin lines:

- **`p` lines (grants)**: attach an action, an effect (`allow` or `deny`), and a domain to a user or a role.
- **`g`..`g5` lines (walks)**: connect nodes along each axis of the request.

| Relation | Axis | What it walks |
|---|---|---|
| `g` | Subject | User holds Role; Role inherits Role |
| `g2` | Domain (membership) | User belongs to Domain |
| `g3` | Domain (nesting) | Domain contains Domain |
| `g4` | Resource | Resource covers Resource |
| `g5` | Action | Action covers Action |

Every walk runs fresh over the current user's edges. Nothing is precomputed into a cross-product table.

## Prerequisite: authenticated user fields

Authorization runs after authentication and reads `Authentication.CURRENT_USER` from the Hono context. Your authentication layer must place two properties on that user object:

- `userId`: the user's ID.
- `principalType`: the node type string (for example `'User'`).

Missing `user.principalType` throws `400` before the enforcer runs. A mismatch between `user.principalType` and `PolicyDefinition.subject_type` does not throw - it silently loads zero policy rows and denies every request.

See [Authentication entity column helpers](../authentication/usage#entity-column-helpers) for the base table helpers that pair with this setup.

## The three tables

Authorization reads `Role`, `Permission`, and `PolicyDefinition` (it never queries `User`). Build their columns with `AuthModelColumn`:

- **`Role`** (`AuthModelColumn.buildRole()`): `identifier` (unique Casbin role name, such as `'900_admin'`), `name`, `priority` (integer, higher outranks lower), `status` (defaults to `RoleStatuses.ACTIVATED`), and nullable `description`.
- **`Permission`** (`AuthModelColumn.buildPermission({ idType: 'string' })`): `code` (unique resource string matched by `authorize.resource`), `name`, `subject`, `method`, `action`, `scope`, nullable `description`, and nullable `parentId` (`integer` unless `idType: 'string'`).
- **`PolicyDefinition`** (`AuthModelColumn.buildPolicyDefinition({ idType: 'string' })`): the edge table with `variant`, `subjectType`, `subjectId`, `targetType`, `targetId`, nullable `action`, nullable `effect` (`allow` or `deny`), nullable `domainType`, nullable `domainId`, and nullable `metadata` (`jsonb`).

> [!IMPORTANT]
> `subjectId`, `targetId`, and `domainId` on `PolicyDefinition` all follow `idType` - they are `integer` columns unless you pass `{ idType: 'string' }`.

Two column rules cause silent failures when written by hand:

1. **Invalid `variant` values are silently ignored.** `variant` must be one of the seven `AuthorizationPolicyVariants` values: `grant`, `assign_role`, `role_inherits`, `join_domain`, `domain_inherits`, `resource_inherits`, `action_inherits`. A typo never throws on read; the row simply matches no query. If you store custom edge types in the same table, declare them with `extraVariants` (see [API Reference - Constants](./api#constants)).
2. **Never store `<Type>_<id>` in `domain_type`.** `ScopedCasbinAdapter` builds `<Type>_<id>` in SQL from the two separate columns. Writing a joined token into `domain_type` makes every domain check for that row fail silently.

Only three `(domain_type, domain_id)` pairs are valid. Add `AuthModelColumn.buildPolicyDefinitionDomainShapeCheck()` as a `CHECK` constraint in your migration to enforce them at the database level:

| `domain_type` | `domain_id` | Meaning |
|---|---|---|
| `null` | `null` | `ANY_MEMBER` - every domain the subject joined |
| `'SYSTEM_WIDE'` | `null` | System-wide, bypassing domain membership |
| Domain type (for example `'Organization'`) | Bare domain ID | That single domain |

## Step 1: Register the component and enforcer

This setup assumes a PostgreSQL datasource is already bound (see [DataSources](/guides/core-concepts/persistent/datasources)). Bind `IAuthorizeOptions`, register `AuthorizeComponent`, and register `CasbinAuthorizationEnforcer` in `preConfigure()`:

```typescript
import {
  Authentication,
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizationRoles,
  AuthorizeBindingKeys,
  AuthorizeComponent,
  BaseApplication,
  BindingKey,
  CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
  CasbinAuthorizationEnforcer,
  CasbinEnforcerModelDrivers,
  type IAuthorizeOptions,
  ScopedCasbinAdapter,
} from '@venizia/ignis';
import type { PostgresDataSource } from './datasources/postgres.datasource';

export class Application extends BaseApplication {
  override preConfigure(): void {
    const dataSource = this.get({
      key: BindingKey.build<PostgresDataSource>({ key: 'datasources.PostgresDataSource' }),
    });

    this.bind<IAuthorizeOptions>({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
      defaultDecision: AuthorizationDecisions.DENY,
      alwaysAllowRoles: [AuthorizationRoles.SUPER_ADMIN.identifier],
      domainResolver: ({ context }) => {
        const organizationId = context.get(Authentication.CURRENT_USER)?.organizationId;

        return typeof organizationId === 'string'
          ? { type: 'Organization', id: organizationId }
          : null;
      },
    });

    this.component(AuthorizeComponent);

    const adapter = new ScopedCasbinAdapter({
      dataSource,
      entities: {
        policyDefinition: { tableName: 'PolicyDefinition' },
        permission: { tableName: 'Permission' },
        principals: { user: 'User', role: 'Role' },
        domainTypes: ['Organization'],
      },
    });

    AuthorizationEnforcerRegistry.getInstance().register({
      container: this,
      enforcers: [
        {
          enforcer: CasbinAuthorizationEnforcer,
          name: 'casbin',
          type: AuthorizationEnforcerTypes.CASBIN,
          options: {
            model: {
              driver: CasbinEnforcerModelDrivers.TEXT,
              definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
            },
            isScoped: true,
            adapter,
            cached: { use: false },
          },
        },
      ],
    });
  }
}
```

- `defaultDecision: AuthorizationDecisions.DENY` fails closed if no enforcer is registered or an enforcer abstains.
- `domainResolver` reads a custom `organizationId` claim placed on the signed-in user by your auth layer; returning `null` enforces `AuthorizationDomainScopes.SYSTEM_WIDE`.
- `entities.principals.role` must match the `target_type` on `assign_role` rows and `subject_type` on role grants. Keep `entities.principals.user`, `user.principalType`, and `PolicyDefinition.subject_type` set to the exact same string (`'User'` here).
- `cached: { use: false }` re-reads policy rows on every request - convenient during setup. Switch to Redis caching for production (see [Policy caching and revocation](./usage#policy-caching-and-revocation)).

## Step 2: Seed one grant

Always build `PolicyDefinition` rows with `AuthorizationPolicyBuilder` instead of filling `variant`, `domainType`, and `domainId` by hand. The builder enforces legal variants and splits `{ type, id }` into the two domain columns.

Assuming your user, `Organization`, and `Permission` (`code: 'configuration'`, `action: 'read'`) rows already exist, insert one direct grant through your `PolicyDefinition` repository:

```typescript
import {
  AuthorizationActions,
  AuthorizationDecisions,
  AuthorizationPolicyBuilder,
} from '@venizia/ignis';
import type { PolicyDefinitionRepository } from './repositories/policy-definition.repository';

async function seedConfigurationReadGrant(opts: {
  policyDefinitionRepository: PolicyDefinitionRepository;
  userId: string;
  permissionId: string;
  organizationId: string;
}): Promise<void> {
  const grant = AuthorizationPolicyBuilder.grant({
    subject: { type: 'User', id: opts.userId },
    permission: { type: 'Permission', id: opts.permissionId },
    action: AuthorizationActions.READ,
    effect: AuthorizationDecisions.ALLOW,
    domain: { type: 'Organization', id: opts.organizationId },
  });

  // The builder types every id as `string | number`; pass yours again for string columns.
  await opts.policyDefinitionRepository.create({
    data: {
      ...grant,
      subjectId: opts.userId,
      targetId: opts.permissionId,
      domainId: opts.organizationId,
    },
  });
}
```

One row is enough without any role assignment. On the scoped model, role (`g`), domain (`g3`), and action (`g5`) rely on self-links while `objectMatch` matches identical resources directly, so a direct grant to the user clears every axis on its own.
## Step 3: Protect one route and verify

Add `authorize` next to `authenticate` in your controller's route config. Any route that omits `authorize` stays open to every signed-in user:

```typescript
import { z } from '@hono/zod-openapi';
import {
  Authentication,
  AuthorizationActions,
  BaseRESTController,
  controller,
  type IAuthRouteConfig,
  OpenAPIResponse,
} from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers';

const ConfigurationsSchema = z.object({
  data: z.array(z.string()),
});

const RouteConfigs = {
  LIST_CONFIGURATIONS: {
    path: '/configurations',
    method: HTTP.Methods.GET,
    authenticate: { strategies: [Authentication.STRATEGY_JWT] },
    authorize: {
      action: AuthorizationActions.READ,
      resource: 'configuration',
    },
    responses: OpenAPIResponse.json({
      description: 'Configurations',
      schema: ConfigurationsSchema,
    }),
  },
} satisfies Record<string, IAuthRouteConfig>;

@controller({ path: '/authz-example' })
export class ConfigurationController extends BaseRESTController {
  constructor() {
    super({ scope: ConfigurationController.name });
  }

  override binding(): void {
    this.bindRoute({ configs: RouteConfigs.LIST_CONFIGURATIONS }).to({
      handler: (context) => {
        return context.json({ data: ['app.name=My App'] }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
```

Sign in and test all three cases against the endpoint:

```bash
# 1. No token -> 401 (no authenticated user)
curl -i http://localhost:3000/api/authz-example/configurations

# 2. Signed-in user with no PolicyDefinition rows -> 403 (default-deny)
curl -i http://localhost:3000/api/authz-example/configurations \
  -H "Authorization: Bearer $TOKEN_WITHOUT_GRANT"

# 3. Seeded user whose token carries organizationId -> 200
curl -i http://localhost:3000/api/authz-example/configurations \
  -H "Authorization: Bearer $TOKEN_WITH_GRANT"
```

On the `401` call, the [seven-step pipeline](./#how-it-works) stops at step 2 because `Authentication.CURRENT_USER` is absent. On the `403` call, `ScopedCasbinAdapter` returns zero grant rows for that user and step 7 defaults to deny. On the `200` call, `domainResolver` produces `Organization_<id>`, the adapter emits the `p` line from Step 2, and Casbin matches every axis.

## See also

- [Usage & Examples](./usage) - voters, role shortcuts, CRUD integration, include checks, and multi-tenant domains
- [API Reference](./api) - full option tables, constants, adapters, and builders
- [Error Reference](./errors) - every error message and troubleshooting guide
