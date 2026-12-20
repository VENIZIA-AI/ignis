import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BindingKey } from '@venizia/ignis-inversion';
import {
  AuthenticateBindingKeys,
  BaseRESTController,
  BindingNamespaces,
  inject,
} from '@venizia/ignis-kernel';
import { ServiceAssertionSignerService } from '../../services/service/signer.service.ts';
import { ServiceCertsRouteConfigs } from './definitions.ts';

/** Publishes this service's assertion-signing public key. Mounted only when signing keys are configured. */
export class ServiceCertsController extends BaseRESTController {
  constructor(
    @inject({
      key: BindingKey.build<ServiceAssertionSignerService>({
        namespace: BindingNamespaces.SERVICE,
        key: ServiceAssertionSignerService.name,
      }),
    })
    private readonly signer: ServiceAssertionSignerService,
    @inject({ key: AuthenticateBindingKeys.SERVICE_CERTS_PATH })
    path: string,
  ) {
    super({ scope: ServiceCertsController.name, path, isStrict: true });
  }

  override binding(): TValueOrPromise<void> {
    this.defineRoute({
      configs: ServiceCertsRouteConfigs.GET_SERVICE_CERTS,
      handler: async (context) => {
        const jwks = await this.signer.getPublicJWKS();
        context.header('Cache-Control', 'public, max-age=600, stale-while-revalidate=86400');

        return context.json(jwks, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  }
}
