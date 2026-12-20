import type { BaseApplication } from '#src/applications/base';
import { type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { Binding } from '@venizia/ignis-inversion';
import {
  AuthenticateBindingKeys,
  Authentication,
  AuthenticationStrategyRegistry,
  BaseComponent,
  controller,
  CoreBindings,
  type IAuthenticateOptions,
  type IJWSTokenServiceOptions,
  inject,
  type IServiceAuthOptions,
  JOSEStandards,
  JWKSKeyFormats,
  JWKSModes,
  ServiceAssertion,
  type TBasicTokenServiceOptions,
  type TJWKSTokenServiceOptions,
} from '@venizia/ignis-kernel';
import { AuthControllerFactory, JWKSController } from '../controllers/index.ts';
import { ServiceCertsController } from '../controllers/service-certs/index.ts';
import {
  AbstractBearerTokenService,
  BasicTokenService,
  JWKSIssuerTokenService,
  JWKSVerifierTokenService,
  JWSTokenService,
} from '../services/index.ts';
import { JoseLoader } from '../services/jose-loader/index.ts';
import { JWKSURLPolicy } from '../services/jwks-url-policy/index.ts';
import { ServiceAssertionSignerService } from '../services/service/signer.service.ts';
import { ServiceAssertionVerifierService } from '../services/service/verifier.service.ts';
import { ServiceAuthenticationStrategy } from '../strategies/service.strategy.ts';

const DEFAULT_SECRET = 'unknown_secret';

/** Registers the authentication services and strategies from the options bound under `AuthenticateBindingKeys`. Throws at binding time unless JWT, basic or service options are provided. */
export class AuthenticateComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: AuthenticateComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [AuthenticateBindingKeys.REST_OPTIONS]: Binding.bind({
          key: AuthenticateBindingKeys.REST_OPTIONS,
        }).toValue({ useAuthController: false }),
      },
    });
  }

  override binding(): TValueOrPromise<void> {
    const jwtOptions = this.application.get({
      key: AuthenticateBindingKeys.JWT_OPTIONS,
      isOptional: true,
    });
    const basicOptions = this.application.get({
      key: AuthenticateBindingKeys.BASIC_OPTIONS,
      isOptional: true,
    });
    const restOptions = this.application.get({
      key: AuthenticateBindingKeys.REST_OPTIONS,
      isOptional: true,
    });
    const serviceOptions = this.application.get({
      key: AuthenticateBindingKeys.SERVICE_OPTIONS,
      isOptional: true,
    });

    // A service that only VERIFIES assertions needs neither jwt nor basic - and that application,
    // an IGNIS app consuming no user tokens at all, is exactly what the service strategy is for.
    if (!jwtOptions && !basicOptions && !serviceOptions) {
      throw getError({
        message:
          '[AuthenticateComponent] At least one of jwtOptions, basicOptions or serviceOptions must be provided',
      });
    }

    const options: IAuthenticateOptions = { restOptions, jwtOptions, basicOptions, serviceOptions };

    if (jwtOptions) {
      const standard: string = jwtOptions.standard;

      switch (jwtOptions.standard) {
        case JOSEStandards.JWS: {
          this.defineJWSAuth({ options: jwtOptions.options });
          break;
        }
        case JOSEStandards.JWKS: {
          this.defineJWKSAuth({ options: jwtOptions.options });
          break;
        }
        default: {
          throw getError({
            message: `[AuthenticateComponent] Unknown JOSE standard: ${standard}`,
          });
        }
      }
    }

    this.defineBasicAuth({ basicOptions });
    this.defineServiceAuth({ serviceOptions });

    this.defineControllers({ options });

    this.defineOAuth2();

    return this.preloadJose({ options });
  }

  /**
   * Loads `jose` at boot when a configured service signs or verifies with it, so a missing or broken
   * install fails the boot instead of answering every token check with a 401.
   */
  private async preloadJose(opts: { options: IAuthenticateOptions }): Promise<void> {
    const { jwtOptions, serviceOptions } = opts.options;

    if (!jwtOptions && !serviceOptions) {
      return;
    }

    try {
      await JoseLoader.load();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.for(this.preloadJose.name).error("Failed to load 'jose' | Error: %s", reason);

      throw getError({
        message: `[AuthenticateComponent] Cannot load 'jose', which JWT and service authentication need. Please install it | Error: ${reason}`,
        cause: error,
      });
    }
  }

  private defineJWSAuth(opts: { options: IJWSTokenServiceOptions }): void {
    const { options: jwsOptions } = opts;

    const { jwtSecret, getTokenExpiresFn } = jwsOptions;

    if (!jwtSecret || jwtSecret === DEFAULT_SECRET) {
      throw getError({
        message: `[defineJWSAuth] Invalid jwtSecret | Provided: ${jwtSecret}`,
      });
    }

    if (!getTokenExpiresFn) {
      throw getError({
        message: '[defineJWSAuth] getTokenExpiresFn is required',
      });
    }

    // The boot refuses a configuration without claims, and a service refuses the same when built.
    AbstractBearerTokenService.resolveClaimsConfig({
      scope: 'defineJWSAuth',
      options: jwsOptions,
      pinnedAlgorithms: [jwsOptions.headerAlgorithm ?? 'HS256'],
    });

    JWSTokenService.assertSecretStrength({ scope: 'defineJWSAuth', secret: jwtSecret });

    this.application.bind({ key: AuthenticateBindingKeys.JWS_OPTIONS }).toValue(jwsOptions);
    this.application.service(JWSTokenService);

    this.logger.for(this.defineJWSAuth.name).info('JWS authentication configured');
  }

  private defineJWKSAuth(opts: { options: TJWKSTokenServiceOptions }): void {
    const { options: jwksOptions } = opts;

    const mode: string = jwksOptions.mode;

    switch (jwksOptions.mode) {
      case JWKSModes.ISSUER: {
        const issuerOpts = jwksOptions;

        if (!issuerOpts.keys?.private || !issuerOpts.keys?.public) {
          throw getError({
            message: '[defineJWKSAuth] keys.private and keys.public are required for issuer mode',
          });
        }

        if (!issuerOpts.keys?.format || !JWKSKeyFormats.isValid(issuerOpts.keys.format)) {
          throw getError({
            message: `[defineJWKSAuth] keys.format is required and must be one of: ${JWKSKeyFormats.values().join(', ')}`,
          });
        }

        if (!issuerOpts.kid) {
          throw getError({ message: '[defineJWKSAuth] kid is required for issuer mode' });
        }

        if (!issuerOpts.getTokenExpiresFn) {
          throw getError({
            message: '[defineJWKSAuth] getTokenExpiresFn is required for issuer mode',
          });
        }

        AbstractBearerTokenService.resolveClaimsConfig({
          scope: 'defineJWKSAuth',
          options: issuerOpts,
          pinnedAlgorithms: [issuerOpts.algorithm],
        });

        this.application
          .bind({ key: AuthenticateBindingKeys.JWKS_ISSUER_OPTIONS })
          .toValue(issuerOpts);
        this.application.service(JWKSIssuerTokenService);

        // Path depends on a runtime option, so @controller can't be applied statically — decorate here instead.
        Reflect.decorate(
          [controller({ path: issuerOpts?.rest?.path ?? '/certs' })],
          JWKSController,
        );
        this.application.controller(JWKSController);

        this.logger
          .for(this.defineJWKSAuth.name)
          .info('JWKS issuer configured with /certs endpoint');
        break;
      }

      case JWKSModes.VERIFIER: {
        const verifierOpts = jwksOptions;

        if (!verifierOpts.jwksURL) {
          throw getError({ message: '[defineJWKSAuth] jwksURL is required for verifier mode' });
        }

        AbstractBearerTokenService.resolveClaimsConfig({
          scope: 'defineJWKSAuth',
          options: verifierOpts,
        });

        JWKSURLPolicy.assertURL({
          scope: 'defineJWKSAuth',
          label: 'jwksURL',
          url: verifierOpts.jwksURL,
          trusted: verifierOpts.jwks?.trusted,
        });

        this.application
          .bind({ key: AuthenticateBindingKeys.JWKS_VERIFIER_OPTIONS })
          .toValue(verifierOpts);
        this.application.service(JWKSVerifierTokenService);

        this.logger.for(this.defineJWKSAuth.name).info('JWKS verifier configured');
        break;
      }

      default: {
        // Same exhaustive-switch-narrows-to-never situation as the JOSE standard default above.
        throw getError({
          message: `[defineJWKSAuth] Invalid JWKS mode: ${mode}`,
        });
      }
    }
  }

  /**
   * Service-to-service authentication. Absent options mean no strategy is registered and no route is
   * mounted, so an application that never sets them is byte-identical to today.
   *
   * The certs route is mounted only when SIGNING keys are present. Most services are called and
   * never call; publishing a key set for a service that signs nothing advertises a capability it
   * does not have.
   */
  private defineServiceAuth(opts: { serviceOptions?: IServiceAuthOptions }): void {
    const { serviceOptions } = opts;

    if (!serviceOptions) {
      this.logger
        .for(this.defineServiceAuth.name)
        .debug('serviceOptions not provided, skipping service authentication');

      return;
    }

    if (!serviceOptions.name) {
      throw getError({
        message:
          '[defineServiceAuth] name is required | it is the issuer this service stamps and the audience it demands',
      });
    }

    if (!serviceOptions.resolvePrincipal) {
      throw getError({
        message:
          '[defineServiceAuth] resolvePrincipal is required | the framework proves WHICH SERVICE called, the application decides who that acts as',
      });
    }

    // A caller's key set decides who may call: https, loopback, or an origin listed in jwks.trusted. Checked at boot, so a bad URL never waits for its first request.
    JWKSURLPolicy.resolveTrustedOrigins({
      scope: 'defineServiceAuth',
      trusted: serviceOptions.jwks?.trusted,
    });

    const callerEntries = Object.entries(serviceOptions.callers ?? {});

    for (const [caller, entry] of callerEntries) {
      JWKSURLPolicy.assertURL({
        scope: 'defineServiceAuth',
        label: `callers[${JSON.stringify(caller)}].jwksURL`,
        url: typeof entry === 'string' ? entry : entry.jwksURL,
        trusted: serviceOptions.jwks?.trusted,
      });
    }

    this.application.service(ServiceAssertionVerifierService);

    if (serviceOptions.keys) {
      this.application.service(ServiceAssertionSignerService);

      const restPath = serviceOptions.rest?.path ?? ServiceAssertion.DEFAULT_REST_PATH;
      this.application.bind({ key: AuthenticateBindingKeys.SERVICE_CERTS_PATH }).toValue(restPath);

      // Path depends on a runtime option, so @controller cannot be applied statically.
      Reflect.decorate([controller({ path: restPath })], ServiceCertsController);
      this.application.controller(ServiceCertsController);
    }

    AuthenticationStrategyRegistry.getInstance().register({
      container: this.application,
      strategies: [
        { name: Authentication.STRATEGY_SERVICE, strategy: ServiceAuthenticationStrategy },
      ],
    });

    this.logger
      .for(this.defineServiceAuth.name)
      .info(
        'Service authentication configured | name: %s | signs: %s | callers: %s',
        serviceOptions.name,
        Boolean(serviceOptions.keys),
        Object.keys(serviceOptions.callers ?? {}).join(', ') || 'none',
      );
  }

  private defineBasicAuth(opts: { basicOptions?: TBasicTokenServiceOptions }): void {
    const { basicOptions } = opts;

    if (!basicOptions) {
      this.logger
        .for(this.defineBasicAuth.name)
        .debug('basicOptions not provided, skipping Basic configuration');

      return;
    }

    if (!basicOptions.verifyCredentials) {
      throw getError({
        message: '[defineBasicAuth] verifyCredentials function is required',
      });
    }

    this.application.bind({ key: AuthenticateBindingKeys.BASIC_OPTIONS }).toValue(basicOptions);
    this.application.service(BasicTokenService);

    this.logger.for(this.defineBasicAuth.name).info('Basic authentication configured');
  }

  private defineControllers(opts: { options: IAuthenticateOptions }): void {
    const { restOptions, jwtOptions } = opts.options;

    if (!restOptions?.useAuthController) {
      this.logger.for(this.defineControllers.name).debug('Auth controller disabled');

      return;
    }

    if (!jwtOptions) {
      throw getError({
        message: '[defineControllers] Auth controller requires jwtOptions to be configured',
      });
    }

    const AuthController = AuthControllerFactory.build(restOptions.controllerOpts);
    this.application.controller(AuthController);

    this.logger.for(this.defineControllers.name).info('Auth controller registered');
  }

  defineOAuth2() {
    // TODO Implement OAuth2
  }
}
