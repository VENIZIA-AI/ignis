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
} from '@venizia/ignis-kernel';
import type { IAuthUser, IReadPermissionChecker } from '@venizia/ignis-kernel';
import { Execution, ExecutionModes, getError } from '@venizia/ignis-helpers/core';
import type { Context } from 'hono';

/**
 * Answers a read's question "may the caller read these models?" with the rules of the route middleware: the skip flag,
 * the always-allow roles, then the default enforcer's `read` decision on each model's principal. The rules are built
 * once per request and each model is evaluated once, whatever the number of reads the request makes.
 */
export class AuthorizeReadChecker implements IReadPermissionChecker {
  private static readonly ACTION = 'read';

  private readonly answers = new WeakMap<Context, Map<string, Promise<boolean>>>();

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
      extractUserRoles({ user }).some((role) => options.alwaysAllowRoles?.includes(role))
    ) {
      return;
    }

    const cached = this.answers.get(context) ?? new Map<string, Promise<boolean>>();
    this.answers.set(context, cached);

    for (const subject of new Set(opts.subjects)) {
      const answer = cached.get(subject) ?? this.decide({ context, user, subject });
      cached.set(subject, answer);

      const result = await answer;

      if (!result) {
        throw AuthorizeReadChecker.denied({ subjects: [subject] });
      }
    }
  }

  private async decide(opts: { context: Context; user: IAuthUser; subject: string }) {
    const { context, user, subject } = opts;
    const registry = AuthorizationEnforcerRegistry.getInstance();
    const defaultDecision =
      registry.resolveOptions()?.defaultDecision ?? AuthorizationDecisions.DENY;

    if (!registry.hasEnforcers()) {
      return defaultDecision === AuthorizationDecisions.ALLOW;
    }

    const name = registry.getDefaultEnforcerName();
    const enforcer = await registry.resolveEnforcer({ name });
    const typed = ContextUtility.asTypedContext({ context });
    const existing = context.get(Authorization.RULES);
    const byEnforcer = existing instanceof Map ? existing : new Map<string, unknown>();
    let rules = byEnforcer.get(name);

    if (!rules) {
      if (typeof user.principalType !== 'string' || user.principalType.length === 0) {
        throw getError({
          error: AuthorizationErrors.PRINCIPAL_TYPE_MISSING,
          message:
            '[include] Authorization failed: user.principalType is required for enforcer-based authorization',
        });
      }

      const result = await enforcer.buildRules({
        user: { ...user, principalType: user.principalType },
        context: typed,
      });
      rules = result;
      byEnforcer.set(name, rules);
      context.set(Authorization.RULES, byEnforcer);
    }

    const decision = await enforcer.evaluate({
      rules,
      request: { action: AuthorizeReadChecker.ACTION, resource: subject },
      context: typed,
    });

    return (
      (decision === AuthorizationDecisions.ABSTAIN ? defaultDecision : decision) ===
      AuthorizationDecisions.ALLOW
    );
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
