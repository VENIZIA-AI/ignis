import {
  type TChangePasswordResponse,
  type TSignInResponse,
  type TSignUpResponse,
} from '#src/models/auth.schema';
import { UserRepository } from '#src/repositories/user.repository';
import {
  Authentication,
  BaseService,
  type IAuthService,
  inject,
  JWSTokenService,
  service,
  type TChangePasswordRequest,
  type TContext,
  type TSignInRequest,
  type TSignUpRequest,
} from '@venizia/ignis';
import { getError, HTTP } from '@venizia/ignis-helpers';
import { type Env } from 'hono';

/** What the auth controller calls. Passwords are hashed with `Bun.password` (argon2id). */
@service()
export class AuthenticationService
  extends BaseService
  implements
    IAuthService<
      Env,
      TSignInRequest,
      TSignInResponse,
      TSignUpRequest,
      TSignUpResponse,
      TChangePasswordRequest,
      TChangePasswordResponse
    >
{
  constructor(
    @inject({ target: UserRepository }) private readonly userRepository: UserRepository,
    @inject({ target: JWSTokenService }) private readonly tokenService: JWSTokenService,
  ) {
    super({ scope: AuthenticationService.name });
  }

  async signUp(_context: TContext<Env>, opts: TSignUpRequest): Promise<TSignUpResponse> {
    const existing = await this.userRepository.findOne({
      filter: { where: { username: opts.username } },
    });

    if (existing) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Conflict,
        message: 'Username already exists',
      });
    }

    // This check has a race; the unique constraint on `username` is the real guard against two
    // concurrent sign-ups.
    const passwordHash = await Bun.password.hash(opts.credential);
    const { data: user } = await this.userRepository.create({
      data: { username: opts.username, password: passwordHash },
    });

    return { id: user.id, username: user.username };
  }

  async signIn(_context: TContext<Env>, opts: TSignInRequest): Promise<TSignInResponse> {
    const user = await this.userRepository.findOne({
      filter: { where: { username: opts.identifier.value } },
    });
    let isPasswordValid = false;

    if (user) {
      const passwordMatches = await Bun.password.verify(opts.credential.value, user.password);
      isPasswordValid = passwordMatches;
    }

    if (!user || !isPasswordValid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid username or password',
      });
    }

    const token = await this.tokenService.generate({ payload: { userId: user.id, roles: [] } });

    return { token };
  }

  /** The route is JWT-protected; the user comes from the token, never from the body. */
  async changePassword(
    context: TContext<Env>,
    opts: TChangePasswordRequest,
  ): Promise<TChangePasswordResponse> {
    const { userId } = context.get(Authentication.CURRENT_USER);
    const user = await this.userRepository.findById({ id: String(userId) });

    let isPasswordValid = false;

    if (user) {
      const passwordMatches = await Bun.password.verify(opts.oldCredential, user.password);
      isPasswordValid = passwordMatches;
    }

    if (!user || !isPasswordValid) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.Unauthorized,
        message: 'Invalid old password',
      });
    }

    const passwordHash = await Bun.password.hash(opts.newCredential);
    await this.userRepository.updateById({
      id: user.id,
      data: { password: passwordHash },
    });

    return { id: user.id };
  }
}
