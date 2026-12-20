import 'reflect-metadata';

import { BaseApplication } from '#src/applications/index';
import { AuthControllerFactory } from '#src/components/auth/authenticate/controllers/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  AuthenticationStrategyRegistry,
  BindingKey,
  BindingNamespaces,
  ChangePasswordRequestSchema,
  ControllerTransports,
  type IApplicationConfigs,
  type IApplicationInfo,
  type IAuthenticationStrategy,
  type IAuthService,
  type IAuthUser,
  SignInRequestSchema,
  type TChangePasswordRequest,
  type TContext,
  type TDefineAuthControllerOpts,
  type TSignInRequest,
} from '@venizia/ignis-kernel';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { Env } from 'hono';

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: true },
  transports: [ControllerTransports.REST],
};

const SERVICE_KEY = BindingKey.build<unknown>({
  namespace: BindingNamespaces.SERVICE,
  key: 'RecordingAuthService',
});

const VALID_BODY: TChangePasswordRequest = {
  scheme: 'basic',
  oldCredential: 'old_password',
  newCredential: 'new_password',
  userId: 'user-1',
};

class ChangePasswordApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'change-password-app', version: '0.0.0', description: 'Change-password probe' };
  }

  staticConfigure(): void {}
  preConfigure(): void {}
  postConfigure(): void {}
  setupMiddlewares(): void {}
}

const authenticated: string[] = [];

/** Stands in for the JWT strategy the route names, so a request reaches the handler signed in. */
class SignedInStrategy implements IAuthenticationStrategy {
  name = 'jwt';

  async authenticate(context: TContext): Promise<IAuthUser> {
    authenticated.push(context.req.path);

    return { userId: 'user-1' };
  }
}

class RecordingAuthService implements IAuthService {
  readonly received: Array<Record<string, unknown>> = [];
  readonly signCalls: string[] = [];

  async signIn(): Promise<Record<string, unknown>> {
    this.signCalls.push('signIn');

    return {};
  }

  async signUp(): Promise<Record<string, unknown>> {
    this.signCalls.push('signUp');

    return {};
  }

  async changePassword(
    _context: TContext,
    opts: TChangePasswordRequest,
  ): Promise<Record<string, unknown>> {
    this.received.push(opts);

    return { isChanged: true };
  }
}

const mountAuthController = async (opts: {
  service: IAuthService | RecordingAuthService;
  requireAuthenticatedSignUp?: boolean;
  payload?: TDefineAuthControllerOpts['payload'];
}): Promise<OpenAPIHono> => {
  const { service, requireAuthenticatedSignUp, payload } = opts;

  const application = new ChangePasswordApplication({
    scope: 'ChangePasswordApplication',
    config: CONFIGS,
  });
  application.init();
  application.bind({ key: SERVICE_KEY }).toValue(service);

  AuthenticationStrategyRegistry.getInstance().register({
    container: application,
    strategies: [{ name: 'jwt', strategy: SignedInStrategy }],
  });

  const AuthController = AuthControllerFactory.build({
    serviceKey: SERVICE_KEY,
    requireAuthenticatedSignUp,
    payload,
  });
  application.controller(AuthController);
  await application.registerControllers();

  const server = application.getServer();
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(CONFIGS.path.base, application.getRootRouter());

  return server;
};

const postChangePassword = async (opts: {
  server: OpenAPIHono;
  body: Record<string, unknown>;
}): Promise<Response> => {
  return opts.server.request('/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts.body),
  });
};

describe('POST /auth/change-password', () => {
  afterEach(() => {
    AuthenticationStrategyRegistry.getInstance().reset();
  });

  test('a body missing a field the document marks required is refused before the service runs', async () => {
    const service = new RecordingAuthService();
    const server = await mountAuthController({ service });

    const withoutUserId = Object.fromEntries(
      Object.entries(VALID_BODY).filter(([key]) => {
        return key !== 'userId';
      }),
    );
    const response = await postChangePassword({ server, body: withoutUserId });

    expect(response.status).toBe(422);
    expect(service.received).toEqual([]);
  });
});

describe('a malformed sign-in or sign-up body is refused before the service runs', () => {
  afterEach(() => {
    AuthenticationStrategyRegistry.getInstance().reset();
  });

  for (const path of ['/auth/sign-in', '/auth/sign-up']) {
    test(`POST ${path}`, async () => {
      const service = new RecordingAuthService();
      const server = await mountAuthController({ service });

      const response = await server.request(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ unexpected: true }),
      });

      expect(response.status).toBe(422);
      expect(service.signCalls).toEqual([]);
    });
  }
});

describe('a custom request schema that adds fields to the base request', () => {
  afterEach(() => {
    AuthenticationStrategyRegistry.getInstance().reset();
  });

  test('compiles, and the extra field reaches a service typed with the wider request', async () => {
    const WiderSignInSchema = SignInRequestSchema.extend({ tenant: z.string() });
    type TWiderSignIn = z.infer<typeof WiderSignInSchema>;
    const received: TWiderSignIn[] = [];

    class WiderAuthService implements IAuthService<Env, TWiderSignIn> {
      async signIn(_context: TContext, opts: TWiderSignIn): Promise<Record<string, unknown>> {
        received.push(opts);

        return {};
      }

      async signUp(): Promise<Record<string, unknown>> {
        return {};
      }

      async changePassword(): Promise<Record<string, unknown>> {
        return {};
      }
    }

    const server = await mountAuthController({
      service: new WiderAuthService(),
      payload: {
        signIn: {
          request: { schema: WiderSignInSchema },
          response: { schema: z.object({}) },
        },
      },
    });
    const body: TSignInRequest & { tenant: string } = {
      identifier: { scheme: 'username', value: 'some_user' },
      credential: { scheme: 'basic', value: 'some_password' },
      tenant: 'acme',
    };

    const ok = await server.request('/auth/sign-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const withoutTenant = await server.request('/auth/sign-in', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: body.identifier, credential: body.credential }),
    });

    expect(ok.status).toBe(200);
    expect(received).toEqual([body]);
    expect(withoutTenant.status).toBe(422);
  });
});

describe('POST /auth/sign-up', () => {
  beforeEach(() => {
    authenticated.length = 0;
  });

  afterEach(() => {
    AuthenticationStrategyRegistry.getInstance().reset();
  });

  for (const requireAuthenticatedSignUp of [undefined, false, true]) {
    test(`requireAuthenticatedSignUp ${requireAuthenticatedSignUp}`, async () => {
      const server = await mountAuthController({
        service: new RecordingAuthService(),
        requireAuthenticatedSignUp,
      });

      const response = await server.request('/auth/sign-up', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'new_user', credential: 'new_password' }),
      });

      expect(response.status).toBe(200);
      expect(authenticated).toEqual(requireAuthenticatedSignUp ? ['/auth/sign-up'] : []);
    });
  }
});

describe('ChangePasswordRequestSchema documents what it validates', () => {
  const documentedSchema = (): { required: string[]; examples: unknown[] } => {
    const application = new OpenAPIHono();

    application.openapi(
      createRoute({
        method: 'post',
        path: '/probe',
        request: {
          body: { content: { 'application/json': { schema: ChangePasswordRequestSchema } } },
        },
        responses: { 200: { description: 'ok' } },
      }),
      (context) => {
        return context.json({});
      },
    );

    const document = application.getOpenAPI31Document({
      openapi: '3.1.0',
      info: { title: 'change-password-probe', version: '1' },
    });

    const requestBody = document.paths?.['/probe']?.post?.requestBody;
    const schema =
      requestBody && 'content' in requestBody
        ? requestBody.content['application/json']?.schema
        : undefined;

    if (!schema || '$ref' in schema) {
      throw new Error('the probe route documents no inline request body schema');
    }

    return { required: schema.required ?? [], examples: schema.examples ?? [] };
  };

  test('the required list is exactly the fields validation rejects when missing', () => {
    const schema = documentedSchema();

    const requiredByValidation = Object.keys(VALID_BODY).filter((field) => {
      const withoutField = Object.fromEntries(
        Object.entries(VALID_BODY).filter(([key]) => {
          return key !== field;
        }),
      );

      return !ChangePasswordRequestSchema.safeParse(withoutField).success;
    });

    expect([...schema.required].sort()).toEqual(requiredByValidation.sort());
    expect(requiredByValidation.sort()).toEqual(
      ['newCredential', 'oldCredential', 'scheme', 'userId'].sort(),
    );
  });

  test('every documented example passes validation', () => {
    const schema = documentedSchema();

    expect(schema.examples.length).toBeGreaterThan(0);

    for (const example of schema.examples) {
      expect(ChangePasswordRequestSchema.safeParse(example).success).toBe(true);
    }
  });
});
