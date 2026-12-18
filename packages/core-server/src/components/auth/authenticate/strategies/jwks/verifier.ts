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
import { JWKSVerifierTokenService } from '../../services/index.ts';

/** JWT authentication strategy that verifies the bearer token with `JWKSVerifierTokenService`, for an application that trusts a remote JWKS. */
export class JWKSVerifierAuthenticationStrategy<E extends Env = Env>
  extends BaseHelper
  implements IAuthenticationStrategy<E>
{
  name = Authentication.STRATEGY_JWT;
  standard = JOSEStandards.JWKS;

  constructor(
    @inject({
      key: BindingKey.build<JWKSVerifierTokenService>({
        namespace: BindingNamespaces.SERVICE,
        key: JWKSVerifierTokenService.name,
      }),
    })
    private service: JWKSVerifierTokenService<E>,
  ) {
    super({ scope: JWKSVerifierAuthenticationStrategy.name });
  }

  authenticate(context: TContext<E, string>): Promise<IAuthUser> {
    const token = this.service.extractCredentials(context);

    return this.service.verify(token);
  }
}
