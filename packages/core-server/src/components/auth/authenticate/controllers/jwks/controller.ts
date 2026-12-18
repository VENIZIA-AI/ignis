import { BaseRESTController } from '@venizia/ignis-kernel';
import { inject } from '@venizia/ignis-kernel';
import { BindingNamespaces } from '@venizia/ignis-kernel';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BindingKey } from '@venizia/ignis-inversion';
import { JWKSIssuerTokenService } from '../../services/index.ts';
import { RouteConfigs } from './definitions.ts';

/** Serves the public JWKS from `JWKSIssuerTokenService` for external verifiers, with a one-hour `Cache-Control` max-age. Mounted at `/certs` unless the issuer options set `rest.path`. */
export class JWKSController extends BaseRESTController {
  constructor(
    @inject({
      key: BindingKey.build<JWKSIssuerTokenService>({
        namespace: BindingNamespaces.SERVICE,
        key: JWKSIssuerTokenService.name,
      }),
    })
    private jwksService: JWKSIssuerTokenService,
  ) {
    super({
      scope: JWKSController.name,
      path: '/certs',
      isStrict: true,
    });
  }

  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: RouteConfigs.GET_JWKS_CERTS,
      handler: async (context) => {
        const jwks = await this.jwksService.getJWKSAsync();
        context.header('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');

        return context.json(jwks, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
