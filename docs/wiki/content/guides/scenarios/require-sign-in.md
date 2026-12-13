# Require Sign-In on Your Routes

This guide starts from [Add a CRUD Resource](./add-a-crud-resource.md). The `/api/notes` routes now need a token. A client gets one from `POST /api/auth/sign-in`. The token is a signed JSON Web Token with a shared secret. The app reads one account from the environment. Replace it with a real user table later.

These steps use IGNIS 0.5.0. A new preset app has 0.4.8: [move it to 0.5.0 first](./#move-a-preset-app-to-0-5-0).

All commands run in `services/core-api`.

## Steps

### 1. Install the packages

Run the install command in `services/core-api`.

```bash
bun add jose
```

### 2. Add the account keys

Copy `.env.example` to `.env` first. Then add the keys to `services/core-api/.env`.

```text
APP_ENV_JWT_SECRET=replace-with-a-long-random-secret
APP_ENV_ADMIN_USERNAME=administrator
APP_ENV_ADMIN_PASSWORD=change-this-password
```

The username and password each need at least 8 characters.

### 3. Write the authentication service

Create `src/services/authentication.service.ts` with this content.

```ts
import {
  BaseService,
  BindingKeys,
  BindingNamespaces,
  inject,
  JWSTokenService,
  service,
  type IAuthService,
  type TContext,
  type TSignInRequest,
} from '@venizia/ignis';
import { AppEnvs, getError, HTTP } from '@venizia/ignis-helpers';
import type { Env } from 'hono';

@service()
export class AuthenticationService extends BaseService implements IAuthService {
  constructor(
    @inject({
      key: BindingKeys.build<JWSTokenService>({
        namespace: BindingNamespaces.SERVICE,
        key: JWSTokenService.name,
      }),
    })
    private tokenService: JWSTokenService,
  ) {
    super({ scope: AuthenticationService.name });
  }

  // One account from the environment. Replace this check with your own user table.
  async signIn(_context: TContext<Env>, opts: TSignInRequest) {
    const isValid =
      opts.identifier.value === AppEnvs.getRequired('APP_ENV_ADMIN_USERNAME') &&
      opts.credential.value === AppEnvs.getRequired('APP_ENV_ADMIN_PASSWORD');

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

The built-in `/auth` controller calls this service.

### 4. Register the component and the strategy

In `src/application.ts`, add to the imports.

```ts
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  BindingKeys,
  BindingNamespaces,
  JOSEStandards,
  JWSAuthenticationStrategy,
  type TAuthenticationRestOptions,
  type TJWTTokenServiceOptions,
} from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
import { AuthenticationService } from '#src/services/authentication.service';
```

Then add inside `preConfigure`.

```ts
this.bind<TJWTTokenServiceOptions>({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
  standard: JOSEStandards.JWS,
  options: {
    jwtSecret: AppEnvs.getRequired('APP_ENV_JWT_SECRET'),
    getTokenExpiresFn: () => 86_400,
    claims: { issuer: 'core-api', audience: 'core-api' },
  },
});
this.bind<TAuthenticationRestOptions>({ key: AuthenticateBindingKeys.REST_OPTIONS }).toValue({
  useAuthController: true,
  controllerOpts: {
    restPath: '/auth',
    serviceKey: BindingKeys.build<AuthenticationService>({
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

Strategies are registered by you, after the component. Run `bun run lint:fix` to indent the pasted lines.

### 5. Protect the routes

`src/controllers/note.controller.ts` becomes this.

```ts
import { Authentication, controller, CrudControllerFactory, CrudRoutes } from '@venizia/ignis';
import { NoteRepository } from '../repositories/note.repository';

const NoteCrudController = CrudControllerFactory.build({
  repository: NoteRepository,
  authenticate: { strategies: [Authentication.STRATEGY_JWT] },
  routes: { ...CrudRoutes.READ, create: true, updateById: true, deleteById: true },
});

@controller({ path: '/notes' })
export class NoteController extends NoteCrudController {}
```

## What you see

Send the sign-in request.

```bash
curl -X POST http://localhost:3000/api/auth/sign-in -H 'content-type: application/json' \
  -d '{"identifier":{"scheme":"username","value":"administrator"},"credential":{"scheme":"basic","value":"change-this-password"}}'
```

The answer is `{"token":"..."}`. Then the request to use the token works.

```bash
curl http://localhost:3000/api/notes -H 'authorization: Bearer <token>'
```

`GET /api/auth/who-am-i` with the same header returns the token payload with `userId` `"1"`.

Without a token, `/api/notes` answers 401 `Authentication failed. Tried strategies: jwt`. A wrong password answers 401 `Wrong username or password`.

## Common errors

| Symptom | Fix |
| --- | --- |
| `bun test` or the app fails at start because an `APP_ENV_` key is missing | `AppEnvs.getRequired` throws. Set the keys in `.env` locally and in the environment of your CI. |
| Sign-in answers 422 | `identifier.value` and `credential.value` need at least 8 characters. Both `identifier` and `credential` need a scheme. |

## Next

- [Authentication](../../extensions/components/authentication/index.md)
- [Authorization](../../extensions/components/authorization/index.md)
