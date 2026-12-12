import 'reflect-metadata';

import { AuthControllerFactory } from '@/components/auth/authenticate/controllers';
import { z } from '@hono/zod-openapi';
import {
  AnyObjectSchema,
  BindingKeys,
  BindingNamespaces,
  type IAuthService,
  type TAuthenticationRestOptions,
  type TChangePasswordRequest,
  type TDefineAuthControllerOpts,
  type TSignInRequest,
} from '@venizia/ignis-kernel';
import { describe, expect, expectTypeOf, test } from 'bun:test';

const SERVICE_KEY = BindingKeys.build<unknown>({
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

    expectTypeOf<TOpts['signIn']>().toEqualTypeOf<
      | {
          request: { schema: z.ZodType<TSignInRequest> };
          response: { schema: typeof AnyObjectSchema };
        }
      | undefined
    >();
    expectTypeOf<
      NonNullable<TOpts['changePassword']>['request']['schema']
    >().toEqualTypeOf<z.ZodType<TChangePasswordRequest> | undefined>();
  });

  test('a custom change-password body compiles with no cast and reaches the service type', () => {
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
    expectTypeOf<InstanceType<typeof AuthController>['service']>().toEqualTypeOf<
      IAuthService<
        import('hono').Env,
        TSignInRequest,
        Record<string, unknown>,
        { username: string; credential: string },
        Record<string, unknown>,
        TPinChangePassword
      >
    >();
    expect(typeof AuthController).toBe('function');
  });

  test('the component option type carries the same body types', () => {
    const rest: TAuthenticationRestOptions<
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

    expect(rest.useAuthController).toBe(true);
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
