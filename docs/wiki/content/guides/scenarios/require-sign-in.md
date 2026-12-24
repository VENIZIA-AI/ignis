---
title: Require Sign-In on Your Routes
description: Protect /api/notes with JWT bearer tokens using AuthenticateComponent, JWSTokenService, and a sign-in endpoint.
---

# Require Sign-In on Your Routes

Ready to require a bearer token on `/api/notes`? Starting from [Add a CRUD Resource](./add-a-crud-resource.md), this recipe adds `POST /api/auth/sign-in`, signs JWS tokens with a shared secret, and protects every note route. Run all commands in `services/core-api`.

## 1. Install jose and set keys

```bash
bun add jose
```

Copy `.env.example` to `.env`, then add these keys (and set them in CI and production):

```text
APP_ENV_JWT_SECRET=replace-with-at-least-32-random-bytes-from-openssl
APP_ENV_ADMIN_USERNAME=administrator
APP_ENV_ADMIN_PASSWORD=change-this-password
```

`APP_ENV_JWT_SECRET` must be at least 32 UTF-8 bytes or boot fails (generate with `openssl rand -base64 48`). The sign-in schema requires at least 8 characters for both username and password.

## 2. Add the authentication service

Create `src/services/authentication.service.ts`:

```ts
import {
  BaseService,
  inject,
  JWSTokenService,
  service,
  type IAuthService,
  type TContext,
  type TSignInRequest,
} from '@venizia/ignis';
import { AppEnvs, getError, HTTP } from '@venizia/ignis-helpers';
import type { Env } from 'hono';
import { timingSafeEqual } from 'node:crypto';

const matchesSecret = (opts: { actual: string; expected: string }): boolean => {
  const actualBuf = Buffer.from(opts.actual);
  const expectedBuf = Buffer.from(opts.expected);

  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
};

@service()
export class AuthenticationService extends BaseService implements IAuthService {
  constructor(
    @inject({ target: JWSTokenService })
    private tokenService: JWSTokenService,
  ) {
    super({ scope: AuthenticationService.name });
  }

  async signIn(_context: TContext<Env>, opts: TSignInRequest) {
    const isValid =
      matchesSecret({
        actual: opts.identifier.value,
        expected: AppEnvs.getRequired('APP_ENV_ADMIN_USERNAME'),
      }) &&
      matchesSecret({
        actual: opts.credential.value,
        expected: AppEnvs.getRequired('APP_ENV_ADMIN_PASSWORD'),
      });

    if (!isValid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Wrong username or password',
      });
    }

    const token = await this.tokenService.generate({ payload: { userId: '1', roles: [] } });

    return { token };
  }

  async signUp(): Promise<Record<string, unknown>> {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.NotFound,
      message: 'Sign-up is not available',
    });
  }

  async changePassword(): Promise<Record<string, unknown>> {
    throw getError({
      statusCode: HTTP.ResultCodes.RS_4.NotFound,
      message: 'Password change is not available',
    });
  }
}
```

> [!WARNING] Local placeholder account only
> Replace this single environment account with a database user table and hashed passwords before shipping. When refreshing tokens or permissions, always read current user state from the database, never from the old token.

## 3. Register the component and strategy

In `src/application.ts`, import the auth bindings and `AuthenticationService`:

```ts
import { AuthenticationService } from '#src/services/authentication.service';
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  BindingKey,
  BindingNamespaces,
  JOSEStandards,
  JWSAuthenticationStrategy,
  type TAuthenticationRESTOptions,
  type TJWTTokenServiceOptions,
} from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
```

Configure them in `preConfigure` (register strategies after `this.component(AuthenticateComponent)`), then run `bun run lint:fix`:

```ts
this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWS,
  options: {
    jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
    getTokenExpiresFn: () => {
      return 86_400;
    },
    claims: { issuer: 'core-api', audience: 'core-api' },
  },
});

this.bind<TAuthenticationRESTOptions>({ key: AuthenticateBindingKeys.REST_OPTIONS }).toValue({
  useAuthController: true,
  controllerOpts: {
    restPath: '/auth',
    serviceKey: BindingKey.build<AuthenticationService>({
      namespace: BindingNamespaces.SERVICE,
      key: AuthenticationService.name,
    }),
  },
});

this.component(AuthenticateComponent);

AuthenticationStrategyRegistry.getInstance().register({
  container: this,
  strategies: [{ name: Authentication.STRATEGY_JWT, strategy: JWSAuthenticationStrategy }],
});
```

## 4. Protect the notes controller

Update `src/controllers/note.controller.ts`:

```ts
import { Authentication, controller, CRUDControllerFactory, CRUDRoutes } from '@venizia/ignis';
import { NoteRepository } from '../repositories/note.repository';

const NoteCRUDController = CRUDControllerFactory.build({
  repository: NoteRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: { ...CRUDRoutes.READ, create: true, updateById: true, deleteById: true },
});

@controller({ path: '/notes' })
export class NoteController extends NoteCRUDController {}
```

> [!WARNING] Authentication alone does not restrict rows
> `authenticate` only confirms a valid token; every signed-in user can still read, edit, and delete every note. Add row scoping or [Authorization](../../extensions/components/authorization/index.md) before serving multiple users.

## 5. Verify

```bash
curl -X POST http://localhost:3000/api/auth/sign-in \
  -H 'content-type: application/json' \
  -d '{"identifier":{"scheme":"username","value":"administrator"},"credential":{"scheme":"basic","value":"change-this-password"}}'
curl http://localhost:3000/api/notes -H 'authorization: Bearer <token>'
```

`GET /api/auth/who-am-i` with the same header returns the payload (`"userId":"1"`). Requests without a token return `401` (`Authentication failed. Tried strategies: jwt`).

## Common errors

| Symptom | Fix |
|---|---|
| Boot or tests throw `[getRequired] APP_ENV_... is not set` | Set the keys in `.env` locally and in CI/production. |
| Boot throws `jwtSecret is too short` | Provide at least 32 UTF-8 bytes (`openssl rand -base64 48`). |
| Sign-in returns `422` | `identifier.value` and `credential.value` need 8+ chars; `identifier.scheme` needs 4+ chars; `credential.scheme` must be non-empty. |

## Next

- [Authentication](../../extensions/components/authentication/index.md)
- [Authorization](../../extensions/components/authorization/index.md)
- [Get Ready for Production](./get-ready-for-production.md)
