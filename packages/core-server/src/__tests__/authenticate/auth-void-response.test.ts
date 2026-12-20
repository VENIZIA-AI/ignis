import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { AuthControllerFactory } from '#src/components/auth/authenticate/controllers/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  AuthenticationStrategyRegistry,
  BindingKey,
  BindingNamespaces,
  ControllerTransports,
  type IApplicationConfigs,
  type IApplicationInfo,
  type IAuthenticationStrategy,
  type IAuthService,
  type IAuthUser,
  type TChangePasswordRequest,
  type TSignInRequest,
  type TSignUpRequest,
} from '@venizia/ignis-kernel';
import { afterEach, describe, expect, test } from 'bun:test';
import type { Env } from 'hono';

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: true },
  transports: [ControllerTransports.REST],
};

const SERVICE_KEY = BindingKey.build<unknown>({
  namespace: BindingNamespaces.SERVICE,
  key: 'VoidAuthService',
});

class VoidResponseApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'void-auth-app', version: '0.0.0', description: 'Void auth response probe' };
  }

  staticConfigure(): void {}
  preConfigure(): void {}
  postConfigure(): void {}
  setupMiddlewares(): void {}
}

class SignedInStrategy implements IAuthenticationStrategy {
  name = 'jwt';

  async authenticate(): Promise<IAuthUser> {
    return { userId: 'user-1' };
  }
}

/** Every answer is `void`: what a service that has nothing to report returns. */
class VoidAuthService implements IAuthService<
  Env,
  TSignInRequest,
  void,
  TSignUpRequest,
  void,
  TChangePasswordRequest,
  void,
  void,
  void
> {
  async signIn(): Promise<void> {}
  async signUp(): Promise<void> {}
  async changePassword(): Promise<void> {}
  async getUserInformation(): Promise<void> {}
  async refreshToken(): Promise<Record<string, unknown>> {
    return {};
  }
}

const mount = async (): Promise<OpenAPIHono> => {
  const application = new VoidResponseApplication({
    scope: 'VoidResponseApplication',
    config: CONFIGS,
  });
  application.init();
  application.bind({ key: SERVICE_KEY }).toValue(new VoidAuthService());

  AuthenticationStrategyRegistry.getInstance().register({
    container: application,
    strategies: [{ name: 'jwt', strategy: SignedInStrategy }],
  });

  application.controller(AuthControllerFactory.build({ serviceKey: SERVICE_KEY }));
  await application.registerControllers();

  const server = application.getServer();
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(CONFIGS.path.base, application.getRootRouter());

  return server;
};

describe('an auth route whose service answers nothing', () => {
  afterEach(() => {
    AuthenticationStrategyRegistry.getInstance().reset();
  });

  test.each([
    {
      path: '/auth/sign-in',
      method: 'POST',
      body: {
        identifier: { scheme: 'username', value: 'some_user' },
        credential: { scheme: 'basic', value: 'some_password' },
      },
    },
    {
      path: '/auth/change-password',
      method: 'POST',
      body: {
        scheme: 'basic',
        oldCredential: 'old_password',
        newCredential: 'new_password',
        userId: 'user-1',
      },
    },
    { path: '/auth/me', method: 'GET', body: undefined },
  ])('$method $path answers 200 and null, not a 500', async ({ path, method, body }) => {
    const server = await mount();
    const response = await server.request(path, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });

    expect(response.status).toBe(200);
    const payload: unknown = await response.json();

    expect(payload).toBeNull();
  });
});
