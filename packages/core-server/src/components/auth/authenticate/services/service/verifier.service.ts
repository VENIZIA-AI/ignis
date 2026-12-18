import { inject } from '#src/metadata/index';
import {
  AuthenticateBindingKeys,
  AuthenticationErrors,
  BaseService,
  ServiceAssertion,
} from '@venizia/ignis-kernel';
import type { IServiceAssertionClaims, IServiceAuthOptions } from '@venizia/ignis-kernel';
import { DurationMultipliers, type IDuration } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { createRemoteJWKSet } from 'jose';
import { JoseLoader } from '../jose-loader/index.ts';
import { JWKSURLPolicy } from '../jwks-url-policy/index.ts';

type TRemoteKeySet = ReturnType<typeof createRemoteJWKSet>;

/**
 * Verifies an incoming service assertion against the CALLER's own JWKS.
 *
 * What the assertion covers, and nothing else: the HTTP method and the percent-encoded path. It does
 * NOT cover the query string, any header, or the body. Tenant selectors in particular are usually a
 * header or a query parameter, so an assertion alone does not authenticate which tenant a call acts
 * on - the caller allowlist and the application's own scoping have to do that. Stated because the
 * gap is invisible from the call site.
 */
export class ServiceAssertionVerifierService extends BaseService {
  /** One remote key set per caller, kept because `createRemoteJWKSet` owns its own cache. */
  private readonly keySets = new Map<string, TRemoteKeySet>();

  /** Per-caller accepted age, resolved once alongside its key set. */
  private readonly acceptMaxAges = new Map<string, number>();

  /** The service-wide accepted age and clock tolerance in the seconds `jose` reads, checked once at construction. */
  private readonly defaultAcceptMaxAge: number;
  private readonly clockTolerance: number;

  constructor(
    @inject({ key: AuthenticateBindingKeys.SERVICE_OPTIONS })
    private readonly options: IServiceAuthOptions,
  ) {
    super({ scope: ServiceAssertionVerifierService.name });

    this.defaultAcceptMaxAge = this.readAcceptMaxAge({});
    this.clockTolerance = DurationMultipliers.requireSeconds({
      duration: options.clockTolerance ?? ServiceAssertion.DEFAULT_CLOCK_TOLERANCE,
      name: 'clockTolerance',
    });
  }

  /**
   * @param path The percent-ENCODED pathname, from `new URL(context.req.url).pathname`. Never
   * `context.req.path` - Hono decodes that one, and the caller signed the encoded form.
   */
  async verify(opts: { token: string; method: string; path: string }): Promise<{ issuer: string }> {
    const { token, method, path } = opts;

    const jose = await JoseLoader.load();
    const issuer = this.readIssuer({ token, jose });
    const keySet = this.resolveKeySet({ issuer, jose });
    const payload = await this.runVerify({ token, issuer, keySet, jose });

    this.assertRequestBinding({ payload, method, path });

    return { issuer };
  }

  /**
   * Reads `iss` WITHOUT verifying, only to choose which key set checks the signature. The same value
   * is then enforced as the expected issuer, so a forged `iss` buys nothing beyond selecting the key
   * set that will reject it.
   */
  private readIssuer(opts: { token: string; jose: typeof import('jose') }): string {
    let issuer: unknown;

    try {
      ({ iss: issuer } = opts.jose.decodeJwt(opts.token));
    } catch (error) {
      this.logger.for(this.readIssuer.name).warn('Undecodable assertion | error: %s', error);
      throw getError({ error: AuthenticationErrors.ASSERTION_INVALID });
    }

    // Typed, not merely present: a numeric `iss` would index the caller map by coercion.
    if (typeof issuer !== 'string' || issuer.length === 0) {
      this.logger
        .for(this.readIssuer.name)
        .warn('Undecodable assertion | iss is missing or not a string');
      throw getError({ error: AuthenticationErrors.ASSERTION_INVALID });
    }

    return issuer;
  }

  private resolveKeySet(opts: { issuer: string; jose: typeof import('jose') }): TRemoteKeySet {
    const { issuer, jose } = opts;

    const cached = this.keySets.get(issuer);

    if (cached) {
      return cached;
    }

    const callers = this.options.callers ?? {};

    // `Object.hasOwn`, never a truthiness check on the index: the map arrives as a plain object, so
    // `iss: 'constructor'` would otherwise return `Function` - truthy - walk past this guard, and
    // reach `new URL(<function>)` as an uncaught TypeError.
    if (!Object.hasOwn(callers, issuer)) {
      this.logger
        .for(this.resolveKeySet.name)
        .warn('Caller not on the allowlist | iss: %s', issuer);
      throw getError({ error: AuthenticationErrors.CALLER_NOT_ALLOWED });
    }

    const entry = callers[issuer];
    const jwksURL = typeof entry === 'string' ? entry : entry.jwksURL;

    this.acceptMaxAges.set(
      issuer,
      this.readAcceptMaxAge({
        callerOverride: typeof entry === 'string' ? undefined : entry.acceptMaxAge,
      }),
    );

    const keySet = jose.createRemoteJWKSet(
      JWKSURLPolicy.assertURL({
        scope: ServiceAssertionVerifierService.name,
        label: 'the caller jwksURL',
        url: jwksURL,
        trusted: this.options.jwks?.trusted,
      }),
      {
        cacheMaxAge: DurationMultipliers.requireMilliseconds({
          duration: this.options.jwks?.cacheMaxAge ?? ServiceAssertion.DEFAULT_JWKS_CACHE_MAX_AGE,
          name: 'jwks.cacheMaxAge',
        }),
        cooldownDuration: DurationMultipliers.requireMilliseconds({
          duration: this.options.jwks?.cooldown ?? ServiceAssertion.DEFAULT_JWKS_COOLDOWN,
          name: 'jwks.cooldown',
        }),
      },
    );

    this.keySets.set(issuer, keySet);

    return keySet;
  }

  /** The accepted age in the seconds `jose` reads: the caller's own override, then the service default. */
  private readAcceptMaxAge(opts: { callerOverride?: IDuration }): number {
    return DurationMultipliers.requireSeconds({
      duration: ServiceAssertion.resolveAcceptMaxAge({
        callerOverride: opts.callerOverride,
        serviceDefault: this.options.acceptMaxAge,
      }),
      name: 'acceptMaxAge',
    });
  }

  private async runVerify(opts: {
    token: string;
    issuer: string;
    keySet: TRemoteKeySet;
    jose: typeof import('jose');
  }): Promise<IServiceAssertionClaims> {
    const { token, issuer, keySet, jose } = opts;

    // Resolved when the key set was, so a per-caller override is already folded in.
    const maxTokenAge = this.acceptMaxAges.get(issuer) ?? this.defaultAcceptMaxAge;

    try {
      const { payload } = await jose.jwtVerify<IServiceAssertionClaims>(token, keySet, {
        algorithms: [ServiceAssertion.ALGORITHM],
        typ: ServiceAssertion.TYP,
        issuer,
        audience: this.options.name,
        // NOT redundant with `exp`, though it looks it. An honest caller stamps `exp = iat +
        // lifetime`, so the two are numerically tied and jose reaches `exp` first - measured.
        // `maxTokenAge` is the only bound that still holds when the CALLER is the attacker and picks
        // its own `exp`, which is precisely the case it exists for. Do not delete it as dead config.
        //
        // And it is the CALLEE's number, never one the caller may request: a caller that could ask
        // for a longer window would be choosing its own replay window, which is the whole thing this
        // is here to deny.
        //
        // TWO NUMBERS, and they answer different questions. Measured at the defaults, 60 + 5:
        //   - 65s is the ACCEPTANCE window on this machine's clock. Age 64 passes, 65 does not.
        //   - 70s is the REPLAY window in wall-clock time, when the caller's clock runs the full
        //     tolerance fast: we accept an `iat` up to 5s in our future, then keep accepting for
        //     another 64. Measured: still accepted 69s after minting.
        // The second is the one a threat model asks for. Widening `clockTolerance` widens it
        // second for second, so it is a security knob, not an operational one.
        maxTokenAge,
        clockTolerance: this.clockTolerance,
        requiredClaims: ['htm', 'htu', 'jti'],
      });

      return payload;
    } catch (error) {
      // One code out, the reason on `cause`: a wrong audience, clock skew and a rotated key are
      // otherwise the same string to whoever is reading the log at 2am.
      const cause = error instanceof Object && 'cause' in error ? error.cause : undefined;
      const reason = cause ?? error;
      this.logger.for(this.runVerify.name).warn('Rejected | iss: %s | reason: %s', issuer, reason);

      throw getError({ error: AuthenticationErrors.ASSERTION_INVALID, cause: error });
    }
  }

  private assertRequestBinding(opts: {
    payload: IServiceAssertionClaims;
    method: string;
    path: string;
  }): void {
    const { payload, method, path } = opts;

    const signed = `${payload.htm} ${payload.htu}`;
    const actual = `${method.toUpperCase()} ${path}`;

    if (signed === actual) {
      return;
    }

    this.logger
      .for(this.assertRequestBinding.name)
      .warn('Request binding mismatch | signed: %s | actual: %s', signed, actual);

    throw getError({ error: AuthenticationErrors.REQUEST_BINDING_MISMATCH });
  }
}
