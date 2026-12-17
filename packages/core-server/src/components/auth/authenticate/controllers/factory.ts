import { BaseRestController } from '@venizia/ignis-kernel';
import { inject } from '@venizia/ignis-kernel';
import { controller } from '@venizia/ignis-kernel';
import { OpenApiResponses } from '@venizia/ignis-kernel';
import { AnyObjectSchema } from '@venizia/ignis-kernel';
import { z } from '@hono/zod-openapi';
import { ApplicationError, getError } from '@venizia/ignis-helpers/core';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import {
  ChangePasswordRequestSchema,
  SignInRequestSchema,
  SignUpRequestSchema,
} from '@venizia/ignis-kernel';
import {
  Authentication,
  type IAuthService,
  type TChangePasswordRequest,
  type TDefineAuthControllerOpts,
  type TSignInRequest,
  type TSignUpRequest,
} from '@venizia/ignis-kernel';
import type { Env } from 'hono';

/** Zod schema of the JWT payload: `userId`, the `roles` (id, identifier, integer priority) and optional `clientId`, `provider` and `email`. */
export const JWTTokenPayloadSchema = z.object({
  userId: z.string().or(z.number()),
  roles: z.array(
    z.object({
      id: z.string().or(z.number()),
      identifier: z.string(),
      priority: z.number().int(),
    }),
  ),
  clientId: z.string().optional(),
  provider: z.string().optional(),
  email: z.email().optional(),
});

/** Builds the decorated REST controller of the authentication routes (sign-in, sign-up, change-password, who-am-i). */
export class AuthControllerFactory {
  static build<SIRQ = TSignInRequest, SURQ = TSignUpRequest, CPRQ = TChangePasswordRequest>(
    opts: TDefineAuthControllerOpts<SIRQ, SURQ, CPRQ>,
  ) {
    const {
      restPath = '/auth',
      serviceKey,
      requireAuthenticatedSignUp = false,
      payload = {},
    } = opts;

    // The body types only shape the schema options; the service is resolved from the container, so the controller hands it the validated body as it is.
    type TAuthService = IAuthService<
      Env,
      unknown,
      Record<string, unknown>,
      unknown,
      Record<string, unknown>,
      unknown
    >;

    @controller({ path: restPath })
    class AuthController extends BaseRestController {
      service: TAuthService;

      constructor(authService: TAuthService) {
        super({
          scope: AuthController.name,
          path: restPath,
          isStrict: true,
        });

        if (!authService) {
          throw getError({
            message:
              '[AuthController] Failed to init auth controller | Invalid injectable authentication service!',
          });
        }

        this.service = authService;
      }

      override binding(): TValueOrPromise<void> {
        this.defineRoute({
          configs: {
            description: 'Sign In',
            path: '/sign-in',
            method: HTTP.Methods.POST,
            request: {
              body: OpenApiResponses.jsonContent({
                description: 'Sign-in request body',
                required: true,
                schema: payload?.signIn?.request?.schema ?? SignInRequestSchema,
              }),
            },
            responses: OpenApiResponses.jsonResponse({
              schema: payload?.signIn?.response?.schema ?? AnyObjectSchema,
              description: 'Success Response',
            }),
          },
          handler: (context) => {
            const body = context.req.valid('json');

            return this.service.signIn(context, body).then((rs) => {
              return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
            });
          },
        });

        this.defineRoute({
          configs: {
            description: 'Sign Up',
            path: '/sign-up',
            method: HTTP.Methods.POST,
            authenticate: requireAuthenticatedSignUp
              ? { strategies: [Authentication.STRATEGY_JWT] }
              : undefined,
            request: {
              body: OpenApiResponses.jsonContent({
                description: 'Sign-up request body',
                required: true,
                schema: payload?.signUp?.request?.schema ?? SignUpRequestSchema,
              }),
            },
            responses: OpenApiResponses.jsonResponse({
              schema: payload?.signUp?.response?.schema ?? AnyObjectSchema,
              description: 'Success Response',
            }),
          },
          handler: (context) => {
            const body = context.req.valid('json');

            return this.service.signUp(context, body).then((rs) => {
              return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
            });
          },
        });

        this.defineRoute({
          configs: {
            description: 'Change password',
            path: '/change-password',
            method: HTTP.Methods.POST,
            request: {
              body: OpenApiResponses.jsonContent({
                description: 'Change password request body',
                required: true,
                schema: payload?.changePassword?.request?.schema ?? ChangePasswordRequestSchema,
              }),
            },
            responses: OpenApiResponses.jsonResponse({
              schema: payload?.changePassword?.response?.schema ?? AnyObjectSchema,
              description: 'Success Response',
            }),
            authenticate: { strategies: [Authentication.STRATEGY_JWT] },
          },
          handler: (context) => {
            const body = context.req.valid('json');

            return this.service.changePassword(context, body).then((rs) => {
              return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
            });
          },
        });

        // Re-issues an access token using the caller's currently valid JWT — no separate refresh token. Implementers must enforce their own rotation/revocation policy if needed.
        this.defineRoute({
          configs: {
            description: 'Refresh access token',
            path: '/token/refresh',
            method: HTTP.Methods.POST,
            responses: OpenApiResponses.jsonResponse({
              schema: payload?.refreshToken?.response?.schema ?? AnyObjectSchema,
              description: 'Success Response',
            }),
            authenticate: { strategies: [Authentication.STRATEGY_JWT] },
          },
          handler: (context) => {
            return new Promise<Response>((resolve) => {
              if (!this.service.refreshToken) {
                resolve(
                  ApplicationError.throwNotSupported({
                    scope: AuthController.name,
                    feature: 'refreshToken',
                  }),
                );

                return;
              }

              resolve(
                this.service.refreshToken(context).then((rs) => {
                  return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
                }),
              );
            });
          },
        });

        this.defineRoute({
          configs: {
            path: '/who-am-i',
            method: HTTP.Methods.GET,
            request: {
              query: z.object({
                withUserInformation: z
                  .enum(['true', 'false', '1', '0'])
                  .transform((value) => {
                    return value === 'true' || value === '1';
                  })
                  .optional()
                  .openapi({
                    description: 'Whether to attach user information to currentUser',
                  }),
              }),
            },
            responses: {
              [HTTP.ResultCodes.RS_2.Ok]: OpenApiResponses.jsonContent({
                description: 'Success Response',
                schema: JWTTokenPayloadSchema.extend({
                  userInformation: (
                    payload?.getUserInformation?.response?.schema ?? AnyObjectSchema
                  )
                    .optional()
                    .openapi({
                      description: 'Attached when withUserInformation is truthy',
                    }),
                }),
              }),
            },
            authenticate: { strategies: [Authentication.STRATEGY_JWT] },
          },
          handler: async (context) => {
            const { withUserInformation = false } = context.req.valid('query');

            const currentUser = context.get(Authentication.CURRENT_USER);
            let rs = currentUser;

            if (withUserInformation) {
              if (!this.service.getUserInformation) {
                return ApplicationError.throwNotSupported({
                  scope: AuthController.name,
                  feature: 'getUserInformation',
                });
              }

              const userInformation = await this.service.getUserInformation(context, {});
              rs = Object.assign({}, currentUser, { userInformation });
            }

            return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
          },
        });

        this.defineRoute({
          configs: {
            description: 'Get current user information',
            path: '/me',
            method: HTTP.Methods.GET,
            responses: OpenApiResponses.jsonResponse({
              schema: payload?.getUserInformation?.response?.schema ?? AnyObjectSchema,
              description: 'Success Response',
            }),
            authenticate: { strategies: [Authentication.STRATEGY_JWT] },
          },
          handler: (context) => {
            return new Promise<Response>((resolve) => {
              if (!this.service.getUserInformation) {
                resolve(
                  ApplicationError.throwNotSupported({
                    scope: AuthController.name,
                    feature: 'getUserInformation',
                  }),
                );

                return;
              }

              resolve(
                this.service.getUserInformation(context, {}).then((rs) => {
                  return context.json(rs ?? null, HTTP.ResultCodes.RS_2.Ok);
                }),
              );
            });
          },
        });
      }
    }

    inject({ key: serviceKey })(AuthController, undefined, 0);

    return AuthController;
  }
}
