import type {
  ICasbinPolicySource,
  IScopedCasbinEntities,
} from '#src/components/auth/authorize/adapters/common/index';
import type { TPrincipalPolicyRow } from '#src/components/auth/authorize/adapters/scoped-casbin/index';
import { ScopedCasbinAdapter } from '#src/components/auth/authorize/adapters/scoped-casbin/index';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/rbac-domain.model';
import { UserPolicyLineCache } from '#src/components/auth/authorize/enforcers/user-policy-line-cache';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import {
  CasbinEnforcerModelDrivers,
  type ICasbinEnforcerCachedRedis,
  TypedContext,
} from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const USER = { principalType: 'User', userId: 1 };

/** One Redis shared by every process of a test. */
const buildCached = (store: Map<string, string>): ICasbinEnforcerCachedRedis & { use: true } => {
  return {
    use: true,
    driver: 'redis',
    options: {
      // Only get, set and del are on the cache path.
      connection: {
        get: async ({ key }: { key: string }) => {
          return store.get(key) ?? null;
        },
        set: async ({ key, value }: { key: string; value: unknown }) => {
          store.set(key, JSON.stringify(value));
        },
        del: async ({ keys }: { keys: string[] }) => {
          return keys.filter((key) => {
            return store.delete(key);
          }).length;
        },
      } as any,
      expiresIn: { value: 60_000, unit: DurationUnits.MILLISECOND },
      keyFn: ({ user }) => {
        return `authz:${user.userId}`;
      },
    },
  };
};

const BEFORE = ['p, User_1, data, read, allow'];

const AFTER: string[] = [];

/** A policy table whose FIRST read is taken before the revoke and answers only when released. */
const buildDatabase = () => {
  let rows = BEFORE;
  let reads = 0;
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();

  return {
    started: started.promise,
    release: () => {
      gate.resolve();
    },
    revoke: () => {
      rows = AFTER;
    },
    loadLines: async () => {
      const snapshot = rows;
      reads += 1;

      if (reads === 1) {
        started.resolve();
        await gate.promise;
      }

      return snapshot;
    },
  };
};

describe('a revoked permission stays revoked', () => {
  const race = async (opts: { sameProcess: boolean; action: 'fetch' | 'rebuild' }) => {
    const store = new Map<string, string>();
    const database = buildDatabase();
    const serving = new UserPolicyLineCache({
      cached: buildCached(store),
      loadLines: database.loadLines,
    });
    const admin = opts.sameProcess
      ? serving
      : new UserPolicyLineCache({ cached: buildCached(store), loadLines: database.loadLines });

    const inFlight = serving[opts.action]({ user: USER });
    await database.started;
    database.revoke();
    await admin.invalidate({ user: USER });
    database.release();
    await inFlight;

    return serving.fetch({ user: USER });
  };

  test('a fetch in flight does not write the old lines back', async () => {
    const lines = await race({ sameProcess: true, action: 'fetch' });

    expect(lines).toEqual(AFTER);
  });

  test('nor when another process invalidates', async () => {
    const lines = await race({ sameProcess: false, action: 'fetch' });

    expect(lines).toEqual(AFTER);
  });

  test('nor does a rebuild in flight', async () => {
    const lines = await race({ sameProcess: false, action: 'rebuild' });

    expect(lines).toEqual(AFTER);
  });

  test('a request that arrives after invalidate does not join the older read', async () => {
    const database = buildDatabase();
    const cache = new UserPolicyLineCache({
      cached: buildCached(new Map()),
      loadLines: database.loadLines,
    });

    const older = cache.fetch({ user: USER });
    await database.started;
    database.revoke();
    await cache.invalidate({ user: USER });
    const newer = cache.fetch({ user: USER });
    // Let the newer call reach the pending map before the older read ends.
    await Bun.sleep(0);
    database.release();
    await older;

    const lines = await newer;

    expect(lines).toEqual(AFTER);
  });
});

describe('a mark and an entry read on two sides of an invalidate', () => {
  test('the old mark beside the new entry is a miss, and what it loads is not served', async () => {
    const store = new Map<string, string>();
    const cached = buildCached(store);
    let lines = BEFORE;
    let loads = 0;

    const loadLines = async () => {
      loads += 1;

      return lines;
    };

    const cache = new UserPolicyLineCache({ cached, loadLines });
    await cache.invalidate({ user: USER });

    // The next GET of the mark answers the value from before a second invalidate that the entry GET sees.
    const oldMark = store.get('authz:1:generation')!;
    lines = AFTER;
    await cache.rebuild({ user: USER });
    const get = cached.options.connection.get.bind(cached.options.connection);
    let isStale = true;
    cached.options.connection.get = (async (opts: { key: string }) => {
      if (isStale && opts.key.endsWith(':generation')) {
        isStale = false;

        return oldMark;
      }

      return get(opts);
    }) as typeof cached.options.connection.get;

    loads = 0;
    const mixed = await cache.fetch({ user: USER });
    expect(mixed).toEqual(AFTER);
    expect(loads).toBe(1);

    // What that request stored carries the old mark, so the next one loads again.
    const next = await cache.fetch({ user: USER });
    expect(next).toEqual(AFTER);
    expect(loads).toBe(2);
  });
});

describe('a load that takes as long as an entry lives', () => {
  const EXPIRES_IN_MS = 20;

  const buildSlowCache = (store: Map<string, string>) => {
    const cached = buildCached(store);
    cached.options.expiresIn = { value: EXPIRES_IN_MS, unit: DurationUnits.MILLISECOND };

    const loadLines = async () => {
      await Bun.sleep(EXPIRES_IN_MS * 2);

      return BEFORE;
    };

    return new UserPolicyLineCache({ cached, loadLines });
  };

  test('returns its lines to the caller and does not write them', async () => {
    const store = new Map<string, string>();
    const lines = await buildSlowCache(store).fetch({ user: USER });

    expect(lines).toEqual(BEFORE);
    expect(store.has('authz:1')).toBe(false);
  });

  test('the same for a rebuild', async () => {
    const store = new Map<string, string>();
    const rebuilt = await buildSlowCache(store).rebuild({ user: USER });

    expect(rebuilt.lines).toEqual(BEFORE);
    expect(store.has('authz:1')).toBe(false);
  });
});

const ENTITIES: IScopedCasbinEntities = {
  policyDefinition: { tableName: 'PolicyDefinition' },
  permission: { tableName: 'Permission' },
  principals: { user: 'User', role: 'Role' },
  domainTypes: ['Merchant', 'Organizer'],
};

const row = (opts: Partial<TPrincipalPolicyRow>): TPrincipalPolicyRow => {
  return {
    edge: 'direct',
    variant: 'grant',
    subjectId: '1',
    targetType: null,
    targetId: 'p1',
    action: null,
    effect: null,
    domain: null,
    objectCode: null,
    objectSubject: null,
    objectMethod: null,
    ...opts,
  };
};

const grant = (opts: { effect: string; domain: string }) => {
  return row({
    ...opts,
    action: 'read',
    objectCode: 'Activation',
    objectSubject: 'Activation',
    objectMethod: 'find',
  });
};

/** Allowed everywhere the user is a member, denied under Organizer_A. Merchant_new is under it by the hook only. */
const ROWS = [
  row({ variant: 'join_domain', targetType: 'Merchant', targetId: 'new' }),
  grant({ effect: 'allow', domain: 'ANY_MEMBER' }),
  grant({ effect: 'deny', domain: 'Organizer_A' }),
];

const dialect = new PgDialect();

const buildEnforcer = (opts: { failures: number; store?: Map<string, string> }) => {
  let calls = 0;
  const connector = {
    execute: async (query: SQL) => {
      return { rows: dialect.sqlToQuery(query).sql.includes('WITH RECURSIVE') ? ROWS : [] };
    },
  };

  return new CasbinAuthorizationEnforcer({
    model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL },
    cached: opts.store ? buildCached(opts.store) : { use: false },
    isScoped: true,
    adapter: new ScopedCasbinAdapter({
      dataSource: { connector } as ICasbinPolicySource,
      entities: ENTITIES,
      resolveDomainEdges: async () => {
        calls += 1;

        if (calls <= opts.failures) {
          throw new Error('tenant table unreachable');
        }

        return [{ child: 'Merchant_new', parent: 'Organizer_A' }];
      },
    }),
  });
};

/** The decision for one request, or `failed` when the request errors. */
const decide = async (enforcer: CasbinAuthorizationEnforcer): Promise<string> => {
  const context = TypedContext.as({ context: {} });

  try {
    const rules = await enforcer.buildRules({ user: USER, context });

    const decision = await enforcer.evaluate({
      rules,
      request: { resource: 'Activation', action: 'read', domain: 'Merchant_new' },
      context,
    });

    return decision;
  } catch (error) {
    return `failed: ${String(error)}`;
  }
};

describe('a failed resolveDomainEdges lookup', () => {
  test('with the edge, the deny applies', async () => {
    const enforcer = buildEnforcer({ failures: 0 });
    await enforcer.configure();

    const decision = await decide(enforcer);

    expect(decision).toBe('deny');
  });

  test('does not turn that deny into an allow', async () => {
    const enforcer = buildEnforcer({ failures: 1 });
    await enforcer.configure();

    const decision = await decide(enforcer);

    expect(decision).not.toBe('allow');
  });

  test('is not cached: the next request sees the edge', async () => {
    const enforcer = buildEnforcer({ failures: 1, store: new Map() });
    await enforcer.configure();
    await decide(enforcer);

    const decision = await decide(enforcer);

    expect(decision).toBe('deny');
  });
});
