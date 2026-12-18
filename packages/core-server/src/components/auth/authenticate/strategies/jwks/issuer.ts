import { type TContext } from '@venizia/ignis-kernel';
import { inject } from '@venizia/ignis-kernel';
import { BindingNamespaces } from '@venizia/ignis-kernel';
import { BaseHelper } from '@venizia/ignis-helpers/core';
import { BindingKey } from '@venizia/ignis-inversion';
import { type Env } from 'hono';
import {
  Authentication,
  type IAuthUser,
  type IAuthenticationStrategy,
  JOSEStandards,
} from '@venizia/ignis-kernel';
import { JWKSIssuerTokenService } from '../../services/index.ts';

/** JWT authentication strategy that verifies the bearer token with `JWKSIssuerTokenService`, for an application that issues its own tokens. */
export class JWKSIssuerAuthenticationStrategy<E extends Env = Env>
  extends BaseHelper
  implements IAuthenticationStrategy<E>
{
  name = Authentication.STRATEGY_JWT;
  standard = JOSEStandards.JWKS;

  constructor(
    @inject({
      key: BindingKey.build<JWKSIssuerTokenService>({
        namespace: BindingNamespaces.SERVICE,
        key: JWKSIssuerTokenService.name,
      }),
    })
    private service: JWKSIssuerTokenService<E>,
  ) {
    super({ scope: JWKSIssuerAuthenticationStrategy.name });
  }

  authenticate(context: TContext<E, string>): Promise<IAuthUser> {
    const token = this.service.extractCredentials(context);

    return this.service.verify(token);
  }
}
