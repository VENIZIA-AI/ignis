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
import { JWSTokenService } from '../services/index.ts';

/** JWT authentication strategy that verifies the bearer token with `JWSTokenService` (JWS, HS256 by default). */
export class JWSAuthenticationStrategy<E extends Env = Env>
  extends BaseHelper
  implements IAuthenticationStrategy<E>
{
  name = Authentication.STRATEGY_JWT;
  standard = JOSEStandards.JWS;

  constructor(
    @inject({
      key: BindingKey.build<JWSTokenService>({
        namespace: BindingNamespaces.SERVICE,
        key: JWSTokenService.name,
      }),
    })
    private service: JWSTokenService<E>,
  ) {
    super({ scope: JWSAuthenticationStrategy.name });
  }

  authenticate(context: TContext<E, string>): Promise<IAuthUser> {
    const token = this.service.extractCredentials(context);

    return this.service.verify(token);
  }
}
