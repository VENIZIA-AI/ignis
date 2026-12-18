import { EnvKeys } from '#src/common/env-keys';
import { GRPCNativeSetting } from '#src/common/grpc-native-settings';
import { RPCLogInterceptor } from '#src/interceptors/rpc-log.interceptor';
import { RolePolicyEnforcer } from '#src/security/role-policy.enforcer';
import { SeedService } from '#src/services/seed.service';
import { WebDemo } from '#src/web/web-demo';
import {
  AuthenticateBindingKeys,
  AuthenticateComponent,
  Authentication,
  AuthenticationStrategyRegistry,
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizeBindingKeys,
  AuthorizeComponent,
  BaseApplication,
  BindingKey,
  BindingNamespaces,
  HealthCheckComponent,
  JOSEStandards,
  JWSAuthenticationStrategy,
  type IApplicationInfo,
} from '@venizia/ignis';
import { GRPCBindingKeys } from '@venizia/ignis/grpc';
import {
  AppEnvs,
  Execution,
  ExecutionModes,
  Parser,
  SizeUnits,
  type ISize,
} from '@venizia/ignis-helpers';
import appInfo from '../package.json';

const ONE_HOUR_IN_SECONDS = 3_600;

/** The largest message a client may send, decoded. The framework's default is 5 MiB. */
const MAX_MESSAGE_SIZE: ISize = { value: 64, unit: SizeUnits.KILOBYTE };

/** The application: authentication, authorization and both gRPC ports. The end-to-end test boots the same class. */
export class Application extends BaseApplication {
  override getAppInfo(): IApplicationInfo {
    return appInfo;
  }

  override staticConfigure(): void {}

  override preConfigure(): void {
    this.configureAuthentication();
    this.configureAuthorization();

    // Both ports run the same controllers: Connect and gRPC-Web on the application port, native gRPC on its own.
    this.bind({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS }).toValue({
      interceptors: [RPCLogInterceptor.create()],
      limits: { maxMessageSize: MAX_MESSAGE_SIZE },
      native: GRPCNativeSetting.read(),
    });

    this.component(HealthCheckComponent);
  }

  override async postConfigure(): Promise<void> {
    const seedService = this.get({
      key: BindingKey.build<SeedService>({
        namespace: BindingNamespaces.SERVICE,
        key: SeedService.name,
      }),
    });

    // Nobody is signed in at boot: a system frame lifts the row scope, and the log names the reason.
    await Execution.run({
      mode: ExecutionModes.SYSTEM,
      reason: 'seed the demo users and their note',
      task: () => {
        return seedService.seed();
      },
    });
  }

  override setupMiddlewares(): void {
    WebDemo.mount({ server: this.getServer() });
  }

  private configureAuthentication() {
    // HMAC-signed tokens (JWS). The component refuses to start with a secret under 32 bytes.
    this.bind({ key: AuthenticateBindingKeys.JWT_OPTIONS }).toValue({
      standard: JOSEStandards.JWS,
      options: {
        jwtSecret: AppEnvs.getRequired(EnvKeys.APP_ENV_JWT_SECRET),
        claims: { issuer: appInfo.name, audience: appInfo.name },
        getTokenExpiresFn: () => {
          return AppEnvs.get(EnvKeys.APP_ENV_JWT_EXPIRES_IN, {
            transform: (raw) => {
              return Parser.toNumber({ input: raw });
            },
            defaultValue: ONE_HOUR_IN_SECONDS,
          });
        },
      },
    });
    this.component(AuthenticateComponent);

    // What `authenticate: { strategies: [Authentication.STRATEGY_JWT] }` on an RPC resolves to.
    AuthenticationStrategyRegistry.getInstance().register({
      container: this,
      strategies: [{ name: Authentication.STRATEGY_JWT, strategy: JWSAuthenticationStrategy }],
    });
  }

  private configureAuthorization() {
    // Default deny: what the policy does not allow is refused.
    this.bind({ key: AuthorizeBindingKeys.OPTIONS }).toValue({
      defaultDecision: AuthorizationDecisions.DENY,
    });
    this.component(AuthorizeComponent);

    AuthorizationEnforcerRegistry.getInstance().register({
      container: this,
      enforcers: [
        {
          enforcer: RolePolicyEnforcer,
          name: RolePolicyEnforcer.name,
          type: AuthorizationEnforcerTypes.CUSTOM,
        },
      ],
    });
  }
}
