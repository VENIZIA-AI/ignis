import { type TContext } from '@venizia/ignis-kernel';
import { inject } from '@venizia/ignis-kernel';
import { BaseHelper, BasePoolHelper, getError, Toggle } from '@venizia/ignis-helpers/core';
import {
  DurationMultipliers,
  DurationUnits,
  type IDuration,
  type TNullable,
} from '@venizia/ignis-helpers/common';
import type { Enforcer as CasbinEnforcerType, Helper as CasbinHelperType } from 'casbin';
import { type Env } from 'hono';
import { AuthorizationPermissionBuilder } from '@venizia/ignis-kernel';
import {
  AuthorizationDecisions,
  AuthorizationDomainScopes,
  AuthorizationEnforcerTypes,
  AuthorizationPolicyVariants,
  AuthorizeBindingKeys,
  CasbinDomainMatchingFunctions,
  CasbinEnforcerModelDrivers,
  CasbinRuleVariants,
  type IAuthorizationEnforcer,
  type IAuthorizationUser,
  type ICasbinEnforcerOptions,
  type ICasbinRules,
  type IAuthorizationRequest,
  type TAuthorizationDecision,
  type TCasbinDomainMatchingFunction,
} from '@venizia/ignis-kernel';
import { DomainHierarchyRoleManager } from '../role-managers/domain-hierarchy.ts';
import { CasbinModule } from './casbin-module.ts';
import { MembershipRoleManager } from '../role-managers/membership.ts';
import { ResourceRoleManager } from '../role-managers/resource.ts';
import { PolicyLineCodec } from './policy-line-codec.ts';
import { UserPolicyLineCache } from './user-policy-line-cache.ts';

/** Payload shape for the scoped/custom path, matching defaultScopedPayloadFn(). */
type TNormalizePayloadFn<E extends Env, TAction, TResource> = (opts: {
  user: IAuthorizationUser;
  action: TAction;
  resource: TResource;
  context: TContext<E, string>;
}) => { subject: string; resource: string; action: string; domain?: string };

const CACHED_OPTION = { name: '[CasbinAuthorizationEnforcer] options.cached' };

// Wraps casbin (optional peer dep). Each request borrows its own pooled enforcer; any error during use destroys it (fail-closed). Pooled enforcers carry no adapter - only extractUserLines uses one.

/** Authorization enforcer backed by casbin (an optional peer dependency); `configure()` throws when `options.model` is missing. */
export class CasbinAuthorizationEnforcer<
  E extends Env = Env,
  TAction extends string = string,
  TResource extends string = string,
>
  extends BaseHelper
  implements IAuthorizationEnforcer<E, TAction, TResource, ICasbinRules>
{
  name = CasbinAuthorizationEnforcer.name;
  private readonly MIN_EXPIRES_IN_MS = 10_000;
  private readonly DEFAULT_POOL_ACQUIRE_TIMEOUT: IDuration = {
    value: 5,
    unit: DurationUnits.SECOND,
  };

  private pool: TNullable<BasePoolHelper<CasbinEnforcerType>> = null;
  private helper: TNullable<typeof CasbinHelperType> = null;
  // Lazily created on first cache use (see requireRedisCache) - one instance for the enforcer's lifetime so its single-flight de-dup map actually dedupes.
  private userPolicyLineCache: TNullable<UserPolicyLineCache> = null;

  // Memoized in configure() (options are fixed after) to avoid rebuilding this closure on every evaluate() (hot path).
  private resolvedPayloadFn: TNullable<TNormalizePayloadFn<E, TAction, TResource>> = null;

  constructor(
    @inject({ key: AuthorizeBindingKeys.enforcerOptions(AuthorizationEnforcerTypes.CASBIN) })
    private options: ICasbinEnforcerOptions<E, TAction, TResource>,
  ) {
    super({ scope: CasbinAuthorizationEnforcer.name });
  }

  // Lifecycle

  async configure(): Promise<void> {
    const casbin = await CasbinModule.load();

    if (!this.options.model) {
      throw getError({
        message: '[CasbinAuthorizationEnforcer] options.model is required.',
      });
    }

    this.helper = casbin.Helper;

    this.resolvedPayloadFn = this.options.normalizePayloadFn ?? this.defaultScopedPayloadFn();

    const { cached } = this.options;

    // `isUsed` reads an absent toggle as off; `cached` is required.
    if (cached === undefined) {
      throw getError({
        message: '[CasbinAuthorizationEnforcer] options.cached is required.',
      });
    }

    if (Toggle.isUsed(cached, CACHED_OPTION)) {
      this.validateExpiresIn({ expiresIn: cached.options.expiresIn });
    }

    this.pool = new BasePoolHelper<CasbinEnforcerType>({
      scope: `${CasbinAuthorizationEnforcer.name}.Pool`,
      size: this.options.poolSize ?? 16,
      acquireTimeout: this.options.poolAcquireTimeout ?? this.DEFAULT_POOL_ACQUIRE_TIMEOUT,
      create: async () => {
        const model = this.resolveModel({ casbin, model: this.options.model });

        const enforcer = await casbin.newEnforcer(model);
        await this.registerMatchers({ enforcer, casbin });
        this.assertMatcherCompilesSync({ enforcer });

        return enforcer;
      },
    });
    await this.pool.warmup();

    this.logger
      .for(this.configure.name)
      .info(
        'Casbin enforcer pool ready (size: %s, cached: %s)',
        this.options.poolSize ?? 16,
        Toggle.isUsed(cached, CACHED_OPTION) ? cached.driver : 'none',
      );
  }

  destroy(): void {
    this.pool?.destroy().catch((error) => {
      this.logger.for(this.destroy.name).warn('Pool destroy failed: %s', error);
    });
  }

  /** casbin compiles the matcher lazily (first enforce, not newEnforcer/buildRoleLinks); this dummy enforceSync forces the compile at warmup so syntax / unregistered-function / arity errors fail boot. */
  protected assertMatcherCompilesSync(opts: { enforcer: CasbinEnforcerType }) {
    try {
      if (this.options.isScoped || this.options.normalizePayloadFn) {
        opts.enforcer.enforceSync('::warmup', '::warmup', '::warmup', '::warmup');

        return;
      }

      opts.enforcer.enforceSync('::warmup', '::warmup', '::warmup');
    } catch (error) {
      throw getError({
        message: `[CasbinAuthorizationEnforcer] Matcher smoke test failed at warmup - the model matcher did not compile (check matcher syntax, that every referenced function is registered, and the request arity). ${String(error)}`,
      });
    }
  }

  // IAuthorizationEnforcer - public API

  async buildRules(opts: {
    user: IAuthorizationUser;
    context: TContext<E, string>;
  }): Promise<ICasbinRules> {
    const { user } = opts;
    const cached = this.options.cached;

    let lines: string[];

    if (Toggle.isUsed(cached, CACHED_OPTION)) {
      const fetched = await this.requireRedisCache().fetch({ user });
      lines = fetched;
    } else {
      const extracted = await this.extractUserLines({ user });
      lines = extracted;
    }

    return { user, lines };
  }

  async evaluate(opts: {
    rules: ICasbinRules;
    request: IAuthorizationRequest<TAction, TResource>;
    context: TContext<E, string>;
  }): Promise<TAuthorizationDecision> {
    if (!this.pool) {
      throw getError({
        message: '[CasbinAuthorizationEnforcer] Not configured. Call configure() first.',
      });
    }

    if (!opts.request?.action || !opts.request?.resource) {
      throw getError({
        message: '[CasbinAuthorizationEnforcer] request.action and request.resource are required.',
      });
    }

    const { rules, request, context } = opts;
    const { user, lines } = rules;

    return this.pool.use({
      execution: async (enforcer) => {
        await this.loadPolicyLinesIntoModel({ enforcer, lines });

        const normalizePayloadFn = this.resolvedPayloadFn;

        if (!normalizePayloadFn) {
          const subject = `${user.principalType}_${user.userId}`;
          const isAllowed = this.enforceWithExplain({
            enforcer,
            vals: [subject, String(request.resource), String(request.action)],
          });

          return isAllowed ? AuthorizationDecisions.ALLOW : AuthorizationDecisions.DENY;
        }

        const normalized = normalizePayloadFn({
          user,
          action: request.action,
          resource: request.resource,
          context,
        });

        // Scoped model is 4-token (sub, dom, obj, act): a request with no resolvable domain still needs one - default SYSTEM_WIDE, never the 3-arg path, which misaligns args and silently misjudges.
        const domain =
          normalized.domain ??
          request.domain ??
          (this.options.isScoped ? AuthorizationDomainScopes.SYSTEM_WIDE : undefined);

        const vals = domain
          ? [normalized.subject, domain, normalized.resource, normalized.action]
          : [normalized.subject, normalized.resource, normalized.action];
        const isAllowed = this.enforceWithExplain({ enforcer, vals });

        return isAllowed ? AuthorizationDecisions.ALLOW : AuthorizationDecisions.DENY;
      },
    });
  }

  /** On DENY, logs the deciding policy rule; matchedPolicy is `[]` when nothing matched (default-deny). */
  protected enforceWithExplain(opts: { enforcer: CasbinEnforcerType; vals: string[] }): boolean {
    const [isAllowed, matchedPolicy] = opts.enforcer.enforceExSync(...opts.vals);

    if (!isAllowed) {
      this.logger
        .for(this.evaluate.name)
        .info(
          'DENY | request: [%s] | matchedPolicy: %s',
          opts.vals.join(', '),
          matchedPolicy.length ? matchedPolicy.join(', ') : '<none - default-deny>',
        );
    }

    return isAllowed;
  }

  // Cache management - optional IAuthorizationEnforcer members (on-demand)
  async invalidateUserCache(opts: {
    user: IAuthorizationUser;
  }): Promise<{ invalidatedKeys: number }> {
    const { cacheKey, invalidatedKeys } = await this.requireRedisCache().invalidate({
      user: opts.user,
    });

    this.logger
      .for(this.invalidateUserCache.name)
      .info(
        'Invalidated authz cache | user: %s | key: %s | deleted: %s',
        opts.user.userId,
        cacheKey,
        invalidatedKeys,
      );

    return { invalidatedKeys };
  }

  async rebuildUserCache(opts: {
    user: IAuthorizationUser;
  }): Promise<{ cacheKey: string; lineCount: number }> {
    // Extraction runs on an isolated throwaway enforcer (not a serving model), so a concurrent request cannot make us cache another user's policies under this key.
    const { cacheKey, lines } = await this.requireRedisCache().rebuild({ user: opts.user });

    this.logger
      .for(this.rebuildUserCache.name)
      .info(
        'Rebuilt authz cache | user: %s | key: %s | lines: %s',
        opts.user.userId,
        cacheKey,
        lines.length,
      );

    return { cacheKey, lineCount: lines.length };
  }

  /** Narrow `options.cached` to the redis variant and lazily create the per-user line cache - memoized so its single-flight de-dup map is shared across calls rather than reset on every access. */
  protected requireRedisCache(): UserPolicyLineCache {
    const { cached } = this.options;

    if (!Toggle.isUsed(cached, CACHED_OPTION)) {
      throw getError({
        message:
          '[CasbinAuthorizationEnforcer] Cache management requires the redis cache driver, but caching is disabled.',
      });
    }

    return (this.userPolicyLineCache ??= new UserPolicyLineCache({
      cached,
      loadLines: (opts) => {
        return this.extractUserLines(opts);
      },
    }));
  }

  // Matchers & model resolvers

  protected async registerMatchers(opts: {
    enforcer: CasbinEnforcerType;
    casbin: typeof import('casbin');
  }): Promise<void> {
    const { enforcer, casbin } = opts;
    const { domainMatching, isScoped } = this.options;

    if (domainMatching) {
      if (!enforcer.getNamedRoleManager(domainMatching.roleDefinition)) {
        throw getError({
          message: `[registerMatchers] Role definition "${domainMatching.roleDefinition}" is not declared in the Casbin model. Declare it under [role_definition] (e.g. \`g = _, _, _\`) before enabling domainMatching.`,
        });
      }

      const matchFn = this.resolveDomainMatchingFn({ casbin, name: domainMatching.fn });
      await enforcer.addNamedDomainMatchingFunc(domainMatching.roleDefinition, matchFn);
    }

    if (isScoped) {
      await enforcer.addNamedDomainMatchingFunc(CasbinRuleVariants.G, casbin.Util.keyMatchFunc);
      await enforcer.addFunction('objectMatch', AuthorizationPermissionBuilder.objectMatch);

      // A dedicated role manager for the resource axis, NOT addNamedMatchingFunc: a matching func sets casbin's `hasPattern`, which makes every hasLink rebuild the whole g4 graph.
      enforcer.setNamedRoleManager(
        AuthorizationPolicyVariants.RESOURCE_INHERITS.rule,
        new ResourceRoleManager(),
      );

      // Shared across g2, g3, and the reversed `g` instance below: casbin never puts the
      // `g`-axis hierarchy manager in rmMap, so it never receives addLink and would miss
      // per-request g3 edges - g2 needs the same freshness for a just-created child domain.
      // This is a per-REQUEST overlay: `clear()` empties it every buildRoleLinks cycle, and it is
      // repopulated from whatever `g3` lines this principal's own policy line set carries.
      const domainHierarchyOverlay = new Map<string, Set<string>>();

      // g2 (membership) and g3 (domain nesting, request-domain-first) sit on their own axes.
      enforcer.setNamedRoleManager(
        CasbinRuleVariants.G2,
        new MembershipRoleManager({ overlay: domainHierarchyOverlay }),
      );

      enforcer.setNamedRoleManager(
        CasbinRuleVariants.G3,
        new DomainHierarchyRoleManager({ overlay: domainHierarchyOverlay }),
      );

      // addNamedDomainMatchingFunc(G, keyMatchFunc) above must stay: generateTempRoles ORs
      // hasDomainPattern with hasDomainHierarchy, and role_inherits `*` rides the keyMatch path.
      const gRoleManager = enforcer.getNamedRoleManager(CasbinRuleVariants.G);

      // `addDomainHierarchy` lives on casbin's `DefaultRoleManager`, not on the `RoleManager` interface
      // or the `Enforcer` facade: it is detected on whatever `getNamedRoleManager` returns.
      if (
        !gRoleManager ||
        !('addDomainHierarchy' in gRoleManager) ||
        typeof gRoleManager.addDomainHierarchy !== 'function'
      ) {
        throw getError({
          message:
            '[registerMatchers] The "g" role manager does not expose addDomainHierarchy() - the scoped model requires casbin\'s DefaultRoleManager on the g axis (present in casbin ^5.51.1, this package\'s pinned range). Upgrade casbin, or check that a custom role manager was not substituted for "g".',
        });
      }

      await gRoleManager.addDomainHierarchy(
        new DomainHierarchyRoleManager({ reversed: true, overlay: domainHierarchyOverlay }),
      );
    }

    await enforcer.buildRoleLinks();
  }

  /** Map a CasbinDomainMatchingFunctions value to casbin's Util.*Func matcher. */
  protected resolveDomainMatchingFn(opts: {
    casbin: typeof import('casbin');
    name: TCasbinDomainMatchingFunction;
  }): (arg1: string, arg2: string) => boolean {
    // casbin Util built-ins: (requestValue, policyValue) => match. keyMatchFunc only special-cases `*` (never splits on `/` or `:`), so it cannot pattern-match a `Merchant_<uuid>`; see CasbinDomainMatchingFunctions for per-function semantics.
    const { Util } = opts.casbin;

    switch (opts.name) {
      case CasbinDomainMatchingFunctions.KEY_MATCH: {
        return Util.keyMatchFunc;
      }
      case CasbinDomainMatchingFunctions.KEY_MATCH_2: {
        return Util.keyMatch2Func;
      }
      case CasbinDomainMatchingFunctions.KEY_MATCH_3: {
        return Util.keyMatch3Func;
      }
      case CasbinDomainMatchingFunctions.KEY_MATCH_4: {
        return Util.keyMatch4Func;
      }
      case CasbinDomainMatchingFunctions.REGEX_MATCH: {
        return Util.regexMatchFunc;
      }
      default: {
        throw getError({
          message: `[resolveDomainMatchingFn] Unsupported func: ${opts.name} | Valids: [${CasbinDomainMatchingFunctions.values().join(', ')}]`,
        });
      }
    }
  }

  /** Default (sub,dom,obj,act) payload for the scoped model; domain comes from request.domain. */
  protected defaultScopedPayloadFn(): TNormalizePayloadFn<E, TAction, TResource> | undefined {
    if (!this.options.isScoped) {
      return undefined;
    }

    return (opts: {
      user: IAuthorizationUser;
      action: TAction;
      resource: TResource;
    }): { subject: string; resource: string; action: string; domain?: string } => {
      // No domain here - evaluate() fills it from request.domain (set by the provider).
      return {
        subject: `${opts.user.principalType}_${opts.user.userId}`,
        resource: String(opts.resource),
        action: String(opts.action),
      };
    };
  }

  protected resolveModel(opts: {
    casbin: typeof import('casbin');
    model: ICasbinEnforcerOptions['model'];
  }) {
    const { casbin, model } = opts;

    switch (model.driver) {
      case CasbinEnforcerModelDrivers.FILE: {
        return casbin.newModelFromFile(model.definition);
      }
      case CasbinEnforcerModelDrivers.TEXT: {
        return casbin.newModelFromString(model.definition);
      }
      default: {
        throw getError({
          message: `[resolveModel] Invalid model.driver | Valids: [${CasbinEnforcerModelDrivers.FILE}, ${CasbinEnforcerModelDrivers.TEXT}]`,
        });
      }
    }
  }

  protected validateExpiresIn(opts: { expiresIn: IDuration }): void {
    const expiresInMs = DurationMultipliers.toMilliseconds(opts.expiresIn);

    if (expiresInMs !== null && expiresInMs >= this.MIN_EXPIRES_IN_MS) {
      return;
    }

    throw getError({
      message: `[CasbinAuthorizationEnforcer] cached.options.expiresIn must be at least ${this.MIN_EXPIRES_IN_MS} milliseconds | Received: ${JSON.stringify(opts.expiresIn)}`,
    });
  }

  // Policy loading internals

  /** Resolves this enforcer's model, then delegates the isolated-enforcer extraction (own model + adapter, never a pooled serving one, so concurrent requests cannot change what we cache) to PolicyLineCodec. */
  protected async extractUserLines(opts: { user: IAuthorizationUser }): Promise<string[]> {
    const casbin = await CasbinModule.load();
    const model = this.resolveModel({ casbin, model: this.options.model });

    return PolicyLineCodec.extractUserLines({
      casbin,
      model,
      adapter: this.options.adapter,
      user: opts.user,
    });
  }

  /** Requires configure() to have resolved the casbin Helper; the clearPolicy + loadPolicyLine + buildRoleLinks ordering lives in PolicyLineCodec. */
  protected async loadPolicyLinesIntoModel(opts: {
    enforcer: CasbinEnforcerType;
    lines: string[];
  }): Promise<void> {
    if (!this.helper) {
      throw getError({
        message: '[loadPolicyLinesIntoModel] Not configured. Call configure() first.',
      });
    }

    await PolicyLineCodec.loadLinesIntoModel({
      enforcer: opts.enforcer,
      lines: opts.lines,
      helper: this.helper,
    });
  }
}
