import 'reflect-metadata';

import { AuthControllerFactory } from '#src/components/auth/authenticate/controllers/index';
import { z } from '@hono/zod-openapi';
import {
  AnyObjectSchema,
  AuthenticateBindingKeys,
  BindingKey,
  BindingNamespaces,
  Container,
  type TAuthenticationRESTOptions,
  type TChangePasswordRequest,
  type TDefineAuthControllerOpts,
  type TSignInRequest,
  type TSignUpRequest,
} from '@venizia/ignis-kernel';
import { describe, expect, expectTypeOf, test } from 'bun:test';

const SERVICE_KEY = BindingKey.build<unknown>({
  namespace: BindingNamespaces.SERVICE,
  key: 'PayloadTypesAuthService',
});

/** A body without `userId` (the user comes from the JWT) and a PIN instead of the old credential. */
const PinChangePasswordSchema = z.object({
  scheme: z.string(),
  verifyKey: z.string(),
  newCredential: z.string().min(8),
});

type TPinChangePassword = z.infer<typeof PinChangePasswordSchema>;

describe('auth controller payload request schemas', () => {
  test('the default schema types stay the built-in bodies', () => {
    type TOpts = NonNullable<TDefineAuthControllerOpts['payload']>;

    expectTypeOf<NonNullable<TOpts['signIn']>['request']['schema']>().toEqualTypeOf<
      z.ZodType<TSignInRequest>
    >();
    expectTypeOf<NonNullable<TOpts['changePassword']>['request']['schema']>().toEqualTypeOf<
      z.ZodType<TChangePasswordRequest> | undefined
    >();
  });

  test('a custom change-password body compiles with no cast', () => {
    const opts: TDefineAuthControllerOpts<
      TSignInRequest,
      { username: string; credential: string },
      TPinChangePassword
    > = {
      serviceKey: SERVICE_KEY,
      payload: {
        changePassword: {
          request: { schema: PinChangePasswordSchema },
          response: { schema: AnyObjectSchema },
        },
      },
    };

    expectTypeOf(opts.payload?.changePassword?.request.schema).toEqualTypeOf<
      z.ZodType<TPinChangePassword> | undefined
    >();

    const AuthController = AuthControllerFactory.build(opts);
    expect(typeof AuthController).toBe('function');
  });

  test('custom bodies bind and resolve through the container key', () => {
    const container = new Container();
    const rest: TAuthenticationRESTOptions<
      TSignInRequest,
      { username: string; credential: string },
      TPinChangePassword
    > = {
      useAuthController: true,
      controllerOpts: {
        serviceKey: SERVICE_KEY,
        payload: {
          changePassword: {
            request: { schema: PinChangePasswordSchema },
            response: { schema: AnyObjectSchema },
          },
        },
      },
    };

    container
      .bind<
        TAuthenticationRESTOptions<
          TSignInRequest,
          { username: string; credential: string },
          TPinChangePassword
        >
      >({
        key: AuthenticateBindingKeys.restOptions<
          TSignInRequest,
          { username: string; credential: string },
          TPinChangePassword
        >(),
      })
      .toValue(rest);

    const resolved = container.get({
      key: AuthenticateBindingKeys.restOptions<
        TSignInRequest,
        { username: string; credential: string },
        TPinChangePassword
      >(),
    });

    expect(resolved).toBe(rest);
    expect(AuthenticateBindingKeys.restOptions()).toBe(AuthenticateBindingKeys.REST_OPTIONS);
  });

  test('the default key still rejects custom bodies', () => {
    const container = new Container();
    const rest: TAuthenticationRESTOptions<TSignInRequest, TSignUpRequest, TPinChangePassword> = {
      useAuthController: false,
    };

    container
      .bind<TAuthenticationRESTOptions<TSignInRequest, TSignUpRequest, TPinChangePassword>>({
        // @ts-expect-error REST_OPTIONS names the built-in bodies; custom ones use restOptions<...>()
        key: AuthenticateBindingKeys.REST_OPTIONS,
      })
      .toValue(rest);
  });

  test('a schema of the wrong body type is still rejected', () => {
    const opts: TDefineAuthControllerOpts = {
      serviceKey: SERVICE_KEY,
      payload: {
        changePassword: {
          // @ts-expect-error the default change-password body needs `userId` and `oldCredential`
          request: { schema: PinChangePasswordSchema },
          response: { schema: AnyObjectSchema },
        },
      },
    };

    expect(opts.payload?.changePassword).toBeDefined();
  });
});
