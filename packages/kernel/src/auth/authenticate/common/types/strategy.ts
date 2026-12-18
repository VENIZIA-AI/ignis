import type { TContext } from '#src/controllers/common/types/index';
import type { IdType } from '#src/models/common/index';
import type { Env, MiddlewareHandler } from 'hono';
import type {
  TChangePasswordRequest,
  TSignInRequest,
  TSignUpRequest,
} from '../../../models/requests/index.ts';
import type { TAuthMode } from '../constants/index.ts';

/** The authenticated identity a strategy returns and the request context stores. Carries at least `userId`. */
export interface IAuthUser {
  userId: IdType;
  [extra: string | symbol]: unknown;
}

/** A strategy that authenticates a request. `name` is the name it is registered under; `authenticate` returns the user or throws. */
export interface IAuthenticationStrategy<E extends Env = Env> {
  name: string;
  authenticate(context: TContext<E, string>): Promise<IAuthUser>;
}

/** Builds the authentication middleware for the listed strategy names. */
export type TAuthenticateFn<RouteEnv extends Env = Env> = (opts: {
  strategies: string[];

  /** @default 'any' */
  mode?: TAuthMode;
}) => MiddlewareHandler<RouteEnv>;

/** The service behind the auth controller routes. `getUserInformation` and `refreshToken` are optional. The type parameters set each route's request and response types. */
export interface IAuthService<
  E extends Env = Env,
  // SignIn types
  SIRQ = TSignInRequest,
  SIRS = Record<string, unknown>,
  // SignUp types
  SURQ = TSignUpRequest,
  SURS = Record<string, unknown>,
  // ChangePassword types
  CPRQ = TChangePasswordRequest,
  CPRS = Record<string, unknown>,
  // UserInformation types
  UIRQ = Record<string, unknown>,
  UIRS = Record<string, unknown>,
  // RefreshToken types
  RTRS = Record<string, unknown>,
> {
  signIn(context: TContext<E>, opts: SIRQ): Promise<SIRS>;
  signUp(context: TContext<E>, opts: SURQ): Promise<SURS>;
  changePassword(context: TContext<E>, opts: CPRQ): Promise<CPRS>;
  getUserInformation?(context: TContext<E>, opts: UIRQ): Promise<UIRS>;
  refreshToken?(context: TContext<E>): Promise<RTRS>;
}
