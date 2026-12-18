import {
  APIReferenceComponent,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizeComponent,
  BaseApplication,
  BasicAuthenticationStrategy,
  BindingNamespaces,
  CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
  CasbinAuthorizationEnforcer,
  CasbinEnforcerModelDrivers,
  HealthCheckComponent,
  type IApplicationConfigs,
  type IApplicationInfo,
  JWKSIssuerAuthenticationStrategy,
  ScopedCasbinAdapter,
  BindingKey,
} from '@venizia/ignis';
import { StaticAssetComponent } from '@venizia/ignis/static-asset';
import {
  AppEnvs,
  Parser,
  DurationUnits,
  Environment,
  getError,
  HTTP,
  RedisSingleHelper,
  SizeUnits,
} from '@venizia/ignis-helpers';
import { cors } from 'hono/cors';
import packageJSON from './../package.json';
import { EnvironmentKeys } from './common';
import { PostgresDataSource } from './datasources/postgres.datasource';
import { GeneratedArtifacts } from './generated/artifacts';
import { Organization, Permission, PolicyDefinition, Role } from './models/entities';
import { RepositoryTestService } from './services/repository-test.service';

export const beConfigs: IApplicationConfigs = {
  host: AppEnvs.get('APP_ENV_SERVER_HOST'),
  port: AppEnvs.get('APP_ENV_SERVER_PORT', {
    transform: (raw) => {
      return Parser.toNumber({ input: raw });
    },
    defaultValue: 3000,
  }),
  path: {
    base: AppEnvs.get('APP_ENV_SERVER_BASE_PATH', { defaultValue: '/v1/api' }),
    isStrict: true,
  },
  error: { rootKey: 'error' },
  debug: { shouldShowRoutes: !Environment.is({ name: Environment.PRODUCTION }) },

  // Asset uploads are the large bodies here. The framework limits every route to 5 MiB unless told otherwise, and
  // it installs the limit ahead of any middleware added in setupMiddlewares(), so the 100 MiB ceiling is configured here.
  middlewares: {
    bodyLimit: {
      maxSize: { value: 100, unit: SizeUnits.MEGABYTE },
      onError: (context) => {
        return context.json({}, HTTP.ResultCodes.RS_4.ContentTooLarge);
      },
    },
  },

  // Every decorated class under src/, listed at build time by `bun run generate:artifacts`.
  artifacts: GeneratedArtifacts,
};

export class Application extends BaseApplication {
  override getAppInfo(): IApplicationInfo {
    return packageJSON;
  }

  // Static assets in this example are the DB-backed StaticAssetComponent (`/assets`, `/resources`,
  // see PlatformComponent) - there is no local folder to serve here.
  override staticConfigure(): void {}

  override setupMiddlewares(): void {
    const server = this.getServer();

    server.use(
      '*',
      cors({
        origin: '*',
        allowMethods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
        maxAge: 86_400,
        credentials: true,
      }),
    );
  }

  // The framework features this application turns on. Their options come from PlatformComponent.
  override preConfigure(): void {
    this.component(HealthCheckComponent);
    this.component(APIReferenceComponent);
    this.component(AuthenticateComponent);
    this.component(AuthorizeComponent);
    this.component(StaticAssetComponent);

    AuthenticationStrategyRegistry.getInstance().register({
      container: this,
      strategies: [
        { name: Authentication.STRATEGY_JWT, strategy: JWKSIssuerAuthenticationStrategy },
        { name: Authentication.STRATEGY_BASIC, strategy: BasicAuthenticationStrategy },
      ],
    });
  }

  override async postConfigure(): Promise<void> {
    this.registerAuthorizationEnforcer();

    await this.runRepositoryTests();
  }

  /** The suites write, delete and lock rows, so they run only on request and never in production. */
  private async runRepositoryTests(): Promise<void> {
    const isRequested = AppEnvs.get(EnvironmentKeys.APP_ENV_RUN_REPOSITORY_TESTS);

    if (isRequested !== 'true') {
      return;
    }

    if (Environment.is({ name: Environment.PRODUCTION })) {
      throw getError({
        message: '[runRepositoryTests] APP_ENV_RUN_REPOSITORY_TESTS=true is refused in production',
      });
    }

    await this.get({
      key: BindingKey.build<RepositoryTestService>({
        namespace: BindingNamespaces.SERVICE,
        key: RepositoryTestService.name,
      }),
    }).runAllTests();
  }

  /**
   * Scoped Casbin RBAC: policies live in PolicyDefinition, each in an Organization domain, and each
   * user's policy lines are cached in Redis for five minutes.
   */
  private registerAuthorizationEnforcer(): void {
    const dataSource = this.get({
      key: BindingKey.build<PostgresDataSource>({
        namespace: BindingNamespaces.DATASOURCE,
        key: PostgresDataSource.name,
      }),
    });

    const adapter = new ScopedCasbinAdapter({
      dataSource,
      entities: {
        policyDefinition: { tableName: PolicyDefinition.name },
        permission: { tableName: Permission.name },
        // `user` matches the principalType the sign-in token carries; `Role` labels role subjects.
        principals: { user: 'user', role: Role.name },
        domainTypes: [Organization.name],
      },
    });

    const redis = new RedisSingleHelper({
      name: 'authorization-cache',
      host: AppEnvs.getRequired(EnvironmentKeys.APP_ENV_AUTHORZ_REDIS_HOST),
      port: AppEnvs.get(EnvironmentKeys.APP_ENV_AUTHORZ_REDIS_PORT),
      password: AppEnvs.get(EnvironmentKeys.APP_ENV_AUTHORZ_REDIS_PASSWORD),
      database: AppEnvs.get(EnvironmentKeys.APP_ENV_AUTHORZ_REDIS_DB, {
        transform: (raw) => {
          return Parser.toNumber({ input: raw });
        },
        defaultValue: 8,
      }),
    });

    AuthorizationEnforcerRegistry.getInstance().register({
      container: this,
      enforcers: [
        {
          enforcer: CasbinAuthorizationEnforcer,
          name: 'casbin',
          type: AuthorizationEnforcerTypes.CASBIN,
          options: {
            model: {
              driver: CasbinEnforcerModelDrivers.TEXT,
              definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
            },
            isScoped: true,
            adapter,
            cached: {
              use: true,
              driver: 'redis',
              options: {
                connection: redis,
                expiresIn: { value: 5, unit: DurationUnits.MINUTE },
                keyFn: ({ user }) => {
                  return `authz:policies:${user.userId}`;
                },
              },
            },
          },
        },
      ],
    });
  }
}
