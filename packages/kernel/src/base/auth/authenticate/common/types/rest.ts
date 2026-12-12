import type { TBindingKey } from '@/helpers/inversion';
import type { IAuthService } from './strategy';
import type { TAnyObjectSchema } from '@/base/controllers/common/schema-builders';
import type { z } from '@hono/zod-openapi';
import type {
  TChangePasswordRequest,
  TSignInRequest,
  TSignUpRequest,
} from '../../../models/requests';

/** Options for defining the auth controller. `serviceKey` is the container key of the `IAuthService` it calls; each `payload` entry overrides the request or response schema of one route. */
export type TDefineAuthControllerOpts = {
  restPath?: string;
  serviceKey: TBindingKey<IAuthService>;
  requireAuthenticatedSignUp?: boolean;
  payload?: {
    signIn?: {
      request: { schema: z.ZodType<TSignInRequest> };
      response: { schema: TAnyObjectSchema };
    };
    signUp?: {
      request: { schema: z.ZodType<TSignUpRequest> };
      response: { schema: TAnyObjectSchema };
    };
    changePassword?: {
      request: { schema?: z.ZodType<TChangePasswordRequest> };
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
export type TAuthenticationRestOptions = {} & (
  | { useAuthController?: false | undefined }
  | {
      useAuthController: true;
      controllerOpts: TDefineAuthControllerOpts;
    }
);
