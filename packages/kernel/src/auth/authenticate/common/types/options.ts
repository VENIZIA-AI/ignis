import type { TBasicTokenServiceOptions } from './basic.ts';
import type { TJWTTokenServiceOptions } from './jwt.ts';
import type { TAuthenticationRESTOptions } from './rest.ts';
import type { IServiceAuthOptions } from './service.ts';

/**
 * Composes the four topic option types into the framework's single authenticate config knob.
 * The only file in this folder allowed more than one sibling import - it is their parent.
 */
export interface IAuthenticateOptions {
  restOptions?: TAuthenticationRESTOptions;
  jwtOptions?: TJWTTokenServiceOptions;
  basicOptions?: TBasicTokenServiceOptions;
  serviceOptions?: IServiceAuthOptions;
}
