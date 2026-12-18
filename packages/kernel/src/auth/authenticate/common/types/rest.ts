import type { TBindingKey } from '#src/helpers/inversion/index';
import type { IAuthService } from './strategy.ts';
import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import type { z } from '@hono/zod-openapi';
import type {
  TChangePasswordRequest,
  TSignInRequest,
  TSignUpRequest,
} from '../../../models/requests/index.ts';

/**
 * Options for defining the auth controller. `serviceKey` is the container key of the `IAuthService` it calls; each `payload` entry overrides the request or response schema of one route.
 * `SIRQ`, `SURQ` and `CPRQ` are the sign-in, sign-up and change-password request bodies; they default to the built-in ones, and a custom schema must produce the body type your service takes.
 */
export type TDefineAuthControllerOpts<
  SIRQ = TSignInRequest,
  SURQ = TSignUpRequest,
  CPRQ = TChangePasswordRequest,
> = {
  restPath?: string;
  serviceKey: TBindingKey<IAuthService>;
  requireAuthenticatedSignUp?: boolean;
  payload?: {
    signIn?: {
      request: { schema: z.ZodType<SIRQ> };
      response: { schema: TAnyObjectSchema };
    };
    signUp?: {
      request: { schema: z.ZodType<SURQ> };
      response: { schema: TAnyObjectSchema };
    };
    changePassword?: {
      request: { schema?: z.ZodType<CPRQ> };
      response: { schema: TAnyObjectSchema };
    };
    refreshToken?: {
      response: { schema: TAnyObjectSchema };
    };
    getUserInformation?: {
      response: { schema: TAnyObjectSchema };
    };
  };
};

/** REST options of the authenticate component: `controllerOpts` is required when `useAuthController` is `true`. */
export type TAuthenticationRESTOptions<
  SIRQ = TSignInRequest,
  SURQ = TSignUpRequest,
  CPRQ = TChangePasswordRequest,
> = {} & (
  | { useAuthController?: false | undefined }
  | {
      useAuthController: true;
      controllerOpts: TDefineAuthControllerOpts<SIRQ, SURQ, CPRQ>;
    }
);
