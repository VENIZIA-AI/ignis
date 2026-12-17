import {
  Authentication,
  Authorization,
  AuthorizationDecisions,
  AuthorizationEnforcerRegistry,
  AuthorizationErrors,
  ContextUtility,
  extractUserRoles,
  ReadPermissionRegistry,
  RequestContextRegistry,
  RequestDomainResolver,
} from '@venizia/ignis-kernel';
import type { IAuthUser, IReadPermissionChecker } from '@venizia/ignis-kernel';
import { Execution, ExecutionModes, getError } from '@venizia/ignis-helpers/core';
import type { Context } from 'hono';

interface IRequestState {
  /** One answer per model, so a model is evaluated once per request. */
  answers: Map<string, Promise<boolean>>;
  /** One rule build per enforcer, so reads running at the same time build once. */
  rules: Map<string, Promise<unknown>>;
  domain?: Promise<string>;
}

/**
 * Answers a read's question "may the caller read these models?" the way the route middleware does, on a request whose
 * route runs the authorize middleware; a request whose route does not (public, `{ skip: true }`) reads unchecked. Then
 * the skip flag, the always-allow roles, then the default enforcer's `read` decision on each model's principal, in the
 * domain the global `domainResolver` gives. Rules are built once per request and each model is evaluated once, however many reads run.
 */
export class AuthorizeReadChecker implements IReadPermissionChecker {
  private static readonly ACTION = 'read';

  private readonly states = new WeakMap<Context, IRequestState>();

  static install(): void {
    ReadPermissionRegistry.set({ checker: new AuthorizeReadChecker() });
  }

  async assertRead(opts: { subjects: ReadonlyArray<string> }): Promise<void> {
    if (Execution.current()?.mode === ExecutionModes.SYSTEM) {
      return;
    }

    const context = RequestContextRegistry.resolve();

    // A read with no request has no caller to ask about, so it is not allowed to reach models that declare a subject.
    if (!context) {
      throw AuthorizeReadChecker.denied({ subjects: opts.subjects });
    }

    if (!context.get(Authorization.GUARDED)) {
      return;
    }

    if (context.get(Authorization.SKIP_AUTHORIZATION)) {
      return;
    }

    const user: IAuthUser | undefined = context.get(Authentication.CURRENT_USER);

    if (!user) {
      throw getError({
        error: AuthorizationErrors.UNAUTHENTICATED,
        message: '[include] Authorization failed: No authenticated user found',
      });
    }

    const registry = AuthorizationEnforcerRegistry.getInstance();
    const options = registry.resolveOptions();

    if (
      options?.alwaysAllowRoles?.length &&
      extractUserRoles({ user }).some((role) => {
        return options.alwaysAllowRoles?.includes(role);
      })
    ) {
      return;
    }

    const state = this.states.get(context) ?? { answers: new Map(), rules: new Map() };
    this.states.set(context, state);

    for (const subject of new Set(opts.subjects)) {
      const answer = state.answers.get(subject) ?? this.decide({ context, user, subject, state });
      state.answers.set(subject, answer);

      const result = await answer;

      if (!result) {
        throw AuthorizeReadChecker.denied({ subjects: [subject] });
      }
    }
  }

  private async decide(opts: {
    context: Context;
    user: IAuthUser;
    subject: string;
    state: IRequestState;
  }) {
    const { context, user, subject, state } = opts;
    const registry = AuthorizationEnforcerRegistry.getInstance();
    const defaultDecision =
      registry.resolveOptions()?.defaultDecision ?? AuthorizationDecisions.DENY;

    if (!registry.hasEnforcers()) {
      return defaultDecision === AuthorizationDecisions.ALLOW;
    }

    const name = registry.getDefaultEnforcerName();
    const enforcer = await registry.resolveEnforcer({ name });
    const typed = ContextUtility.asTypedContext({ context });
    const rules = await this.rulesOf({ context, user, name, enforcer, state });
    // eslint-disable-next-line @venizia/prefer-promise-all -- a failing rules step must not run the domain resolver (it may hit the database); the route middleware resolves them in this order too
    const domain = await this.domainOf({ context, subject, state });

    const decision = await enforcer.evaluate({
      rules,
      request: { action: AuthorizeReadChecker.ACTION, resource: subject, domain },
      context: typed,
    });

    return (
      (decision === AuthorizationDecisions.ABSTAIN ? defaultDecision : decision) ===
      AuthorizationDecisions.ALLOW
    );
  }

  /** The rules the route middleware already built on this request, else one build shared by every read of it. */
  private async rulesOf(opts: {
    context: Context;
    user: IAuthUser;
    name: string;
    enforcer: Awaited<ReturnType<AuthorizationEnforcerRegistry['resolveEnforcer']>>;
    state: IRequestState;
  }): Promise<unknown> {
    const { context, user, name, enforcer, state } = opts;
    const existing = context.get(Authorization.RULES);
    const byEnforcer = existing instanceof Map ? existing : new Map<string, unknown>();
    const built = byEnforcer.get(name);

    if (built) {
      return built;
    }

    if (typeof user.principalType !== 'string' || user.principalType.length === 0) {
      throw getError({
        error: AuthorizationErrors.PRINCIPAL_TYPE_MISSING,
        message:
          '[include] Authorization failed: user.principalType is required for enforcer-based authorization',
      });
    }

    const { principalType } = user;
    const pending =
      state.rules.get(name) ??
      (async () => {
        const rules = await enforcer.buildRules({
          user: { ...user, principalType },
          context: ContextUtility.asTypedContext({ context }),
        });
        byEnforcer.set(name, rules);
        context.set(Authorization.RULES, byEnforcer);

        return rules;
      })();
    state.rules.set(name, pending);

    return pending;
  }

  /** The domain the global `domainResolver` gives, as the route middleware resolves it; none when no resolver is set. */
  private domainOf(opts: {
    context: Context;
    subject: string;
    state: IRequestState;
  }): Promise<string> | undefined {
    const { context, subject, state } = opts;
    const options = AuthorizationEnforcerRegistry.getInstance().resolveOptions();

    if (!options?.domainResolver) {
      return undefined;
    }

    state.domain ??= RequestDomainResolver.resolveRequestDomain({
      spec: { action: AuthorizeReadChecker.ACTION, resource: subject },
      context: ContextUtility.asTypedContext({ context }),
      options,
    });

    return state.domain;
  }

  private static denied(opts: { subjects: ReadonlyArray<string> }) {
    const resource = opts.subjects.join(', ');

    return getError({
      error: AuthorizationErrors.DENIED,
      message: `[include] Authorization denied | action: ${AuthorizeReadChecker.ACTION} | resource: ${resource}`,
      messageArgs: { action: AuthorizeReadChecker.ACTION, resource },
    });
  }
}
