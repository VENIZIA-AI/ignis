import { EnvironmentKeys } from '#src/common/index';
import {
  ChangePasswordRequestSchema,
  ChangePasswordResponseSchema,
  Organization,
  SignInRequestSchema,
  SignInResponseSchema,
  SignUpRequestSchema,
  SignUpResponseSchema,
} from '#src/models/index';
import { MetaLinkRepository } from '#src/repositories/meta-link.repository';
import { AuthenticationService } from '#src/services/index';
import { z } from '@hono/zod-openapi';
import {
  AuthenticateBindingKeys,
  Authentication,
  AuthorizeBindingKeys,
  type BaseApplication,
  BaseComponent,
  BindingKey,
  BindingNamespaces,
  component,
  CoreBindings,
  HealthCheckBindingKeys,
  inject,
  JOSEStandards,
  JWKSAlgorithms,
  JWKSKeyDrivers,
  JWKSKeyFormats,
  JWKSModes,
  provide,
} from '@venizia/ignis';
// Type-only: a decorated method's return type lands in `design:returntype`, and bun keeps a value
// import it cannot prove is a type - which then fails to link against the CJS dist.
import type {
  IAuthorizeOptions,
  IHealthCheckOptions,
  TAuthenticationRESTOptions,
  TBasicTokenServiceOptions,
  TJWTTokenServiceOptions,
} from '@venizia/ignis';
import { AppEnvs, DiskHelper, Parser } from '@venizia/ignis-helpers';
import { StaticAssetBindingKeys } from '@venizia/ignis/static-asset';
// Type-only: a decorated method's return type lands in `design:returntype`, and bun keeps a value
// import it cannot prove is a type - which then fails to link against the CJS dist.
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

/**
 * Options the framework components read while they configure. Each `@provide` binds a lazy
 * provider, so this component needs no particular position in the boot order.
 */
@component()
export class PlatformComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({ scope: PlatformComponent.name });
  }

  // Nothing eager: every option below is a provider resolved on first read.
  override binding(): void {}

  /**
   * Two asset stores on one component, both behind the JWT strategy; `staticResource` also lets anyone read an object. `staticAsset` turns on `metaLink`, so every upload also
   * writes a row through the application's own repository - the repository resolves here rather than
   * in the constructor because a provider runs on first read, after every repository is bound.
   */
  @provide({ key: StaticAssetBindingKeys.STATIC_ASSET_OPTIONS })
  staticAssetOptions(): TStaticAssetComponentOptions {
    return {
      staticAsset: {
        // Uploads and reads need a signed-in user.
        auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
        name: 'AssetController',
        basePath: '/assets',
        bucket: 'assets',
        helper: new DiskHelper({ basePath: './app_data' }),
        serverUpload: { use: true },
        directUpload: { use: false },
        metaLink: {
          use: true,
          repository: this.application.get({
            key: BindingKey.build<MetaLinkRepository>({
              namespace: BindingNamespaces.REPOSITORY,
              key: MetaLinkRepository.name,
            }),
          }),
        },
      },
      staticResource: {
        // Anyone may read a resource; changing one needs a signed-in user.
        auth: {
          authenticate: { strategies: [Authentication.STRATEGY_JWT] },
          publicRead: { use: true },
        },
        name: 'ResourceController',
        basePath: '/resources',
        bucket: 'resources',
        helper: new DiskHelper({ basePath: './app_data' }),
        serverUpload: { use: true },
        directUpload: { use: false },
        metaLink: { use: false },
      },
    };
  }

  @provide({ key: HealthCheckBindingKeys.HEALTH_CHECK_OPTIONS })
  healthCheckOptions(): IHealthCheckOptions {
    return { restOptions: { path: '/health-check' } };
  }

  @provide({ key: AuthenticateBindingKeys.REST_OPTIONS })
  authenticationRESTOptions(): TAuthenticationRESTOptions {
    return {
      useAuthController: true,
      controllerOpts: {
        restPath: '/auth',
        serviceKey: BindingKey.build<AuthenticationService>({
          namespace: BindingNamespaces.SERVICE,
          key: AuthenticationService.name,
        }),
        payload: {
          signIn: {
            request: { schema: SignInRequestSchema },
            response: { schema: SignInResponseSchema },
          },
          signUp: {
            request: { schema: SignUpRequestSchema },
            response: { schema: SignUpResponseSchema },
          },
          changePassword: {
            request: { schema: ChangePasswordRequestSchema },
            response: { schema: ChangePasswordResponseSchema },
          },
        },
      },
    };
  }

  @provide({ key: AuthenticateBindingKeys.JWT_OPTIONS })
  jwtOptions(): TJWTTokenServiceOptions {
    return {
      standard: JOSEStandards.JWKS,
      options: {
        mode: JWKSModes.ISSUER,
        algorithm: z
          .enum([JWKSAlgorithms.ES256, JWKSAlgorithms.RS256, JWKSAlgorithms.EDDSA])
          .parse(AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_ALGORITHM)),
        keys: {
          driver: z
            .enum([JWKSKeyDrivers.TEXT, JWKSKeyDrivers.FILE])
            .parse(AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_KEY_DRIVER)),
          format: z
            .enum([JWKSKeyFormats.PEM, JWKSKeyFormats.JWK])
            .parse(AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_KEY_FORMAT)),
          private: AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_PRIVATE_KEY),
          public: AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_PUBLIC_KEY),
        },
        kid: AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWKS_KID),
        // This server issues and verifies its own tokens: both claims name it.
        claims: { issuer: 'vert', audience: 'vert' },
        getTokenExpiresFn: () => {
          return AppEnvs.getRequired(EnvironmentKeys.APP_ENV_JWT_EXPIRES_IN, {
            transform: (raw) => {
              return Parser.toInteger({ input: raw });
            },
          });
        },
      },
    };
  }

  @provide({ key: AuthenticateBindingKeys.BASIC_OPTIONS })
  basicOptions(): TBasicTokenServiceOptions {
    return {
      verifyCredentials: async (opts) => {
        const authenticationService = this.application.get({
          key: BindingKey.build<AuthenticationService>({
            namespace: BindingNamespaces.SERVICE,
            key: AuthenticationService.name,
          }),
        });

        return authenticationService.signIn(opts.context, {
          identifier: { scheme: 'username', value: opts.credentials.username },
          credential: { scheme: 'basic', value: opts.credentials.password },
        });
      },
    };
  }

  @provide({ key: AuthorizeBindingKeys.OPTIONS })
  authorizeOptions(): IAuthorizeOptions {
    return {
      defaultDecision: 'deny',
      alwaysAllowRoles: ['999_super-admin'],
      // Scoped RBAC: the request domain is the authenticated user's organization.
      domainResolver: ({ context }) => {
        const organizationId = context.get(Authentication.CURRENT_USER)?.organizationId;

        return typeof organizationId === 'string'
          ? { type: Organization.name, id: organizationId }
          : null;
      },
    };
  }
}
