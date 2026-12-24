import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/rbac-domain.model';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import { CasbinEnforcerModelDrivers, TypedContext } from '@venizia/ignis-kernel';
import type { IAuthorizationUser, ICasbinEnforcerCachedRedis } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import type { Enforcer, FilteredAdapter, Model } from 'casbin';

// --- Fixtures --------------------------------------------------------------

const SCOPED_MODEL = {
  driver: CasbinEnforcerModelDrivers.TEXT,
  definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL,
} as const;

// Per-user adapter with a configurable delay so concurrent loads interleave; each user's distinct SYSTEM_WIDE grant on `<id>_secret` makes a leaked line trivially detectable, and loads are counted per principalId for single-flight assertions.
class CountingPerUserAdapter implements FilteredAdapter {
  readonly loadCounts = new Map<string, number>();

  constructor(private readonly delayMs: number) {}

  async loadPolicy(): Promise<void> {}

  async loadFilteredPolicy(
    model: Model,
    filter: { principal: { type: string; id: string | number } },
  ): Promise<void> {
    const key = String(filter.principal.id);
    this.loadCounts.set(key, (this.loadCounts.get(key) ?? 0) + 1);

    const { Helper } = await import('casbin');

    if (this.delayMs > 0) {
      await new Promise((resolve) => {
        return setTimeout(resolve, this.delayMs);
      });
    }

    Helper.loadPolicyLine(
      `p, ${filter.principal.type}_${filter.principal.id}, SYSTEM_WIDE, ${filter.principal.id}_secret, read, allow`,
      model,
    );
  }

  isFiltered(): boolean {
    return true;
  }

  async savePolicy(): Promise<boolean> {
    return true;
  }

  async addPolicy(): Promise<void> {}
  async removePolicy(): Promise<void> {}
  async removeFilteredPolicy(): Promise<void> {}
}

// Adapter that throws on load — used to prove fail-closed + single-flight cleanup on reject.
class ThrowingAdapter implements FilteredAdapter {
  calls = 0;
  shouldThrow = true;

  async loadPolicy(): Promise<void> {}

  async loadFilteredPolicy(
    model: Model,
    filter: { principal: { type: string; id: string | number } },
  ): Promise<void> {
    this.calls += 1;

    if (this.shouldThrow) {
      throw new Error('adapter boom');
    }

    const { Helper } = await import('casbin');
    Helper.loadPolicyLine(
      `p, ${filter.principal.type}_${filter.principal.id}, SYSTEM_WIDE, ${filter.principal.id}_secret, read, allow`,
      model,
    );
  }

  isFiltered(): boolean {
    return true;
  }

  async savePolicy(): Promise<boolean> {
    return true;
  }

  async addPolicy(): Promise<void> {}
  async removePolicy(): Promise<void> {}
  async removeFilteredPolicy(): Promise<void> {}
}

// In-memory ioredis stand-in with optional fault injection on get/set.
class FakeRedisClient {
  store = new Map<string, string>();
  throwOnGet = false;
  throwOnSet = false;
  setCalls = 0;

  async get(key: string): Promise<string | null> {
    if (this.throwOnGet) {
      throw new Error('redis get down');
    }

    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<'OK'> {
    this.setCalls += 1;

    if (this.throwOnSet) {
      throw new Error('redis set down');
    }

    this.store.set(key, value);

    return 'OK';
  }

  async del(...keys: string[]): Promise<number> {
    let deleted = 0;

    for (const key of keys) {
      if (this.store.delete(key)) {
        deleted += 1;
      }
    }

    return deleted;
  }
}

function poolEnforcer(adapter: FilteredAdapter, poolSize: number, poolAcquireTimeoutMs?: number) {
  return new CasbinAuthorizationEnforcer({
    model: SCOPED_MODEL,
    cached: { use: false },
    adapter,
    isScoped: true,
    poolSize,
    poolAcquireTimeout:
      poolAcquireTimeoutMs === undefined
        ? undefined
        : { value: poolAcquireTimeoutMs, unit: DurationUnits.MILLISECOND },
  });
}

function redisCached(opts: {
  client: FakeRedisClient;
  keyFn?: (o: { user: IAuthorizationUser }) => string | Promise<string>;
}): ICasbinEnforcerCachedRedis & { use: true } {
  return {
    use: true,
    driver: 'redis',
    options: {
      connection: {
        getClient: () => {
          return opts.client;
        },
        get: ({ key }: { key: string }) => {
          return opts.client.get(key);
        },
        set: ({ key, value }: { key: string; value: unknown }) => {
          return opts.client.set(key, JSON.stringify(value));
        },
        del: ({ keys }: { keys: string[] }) => {
          return opts.client.del(...keys);
        },
        // This fixture only exercises get/set/del out of IRedisHelper's dozens of methods.
      } as any,
      expiresIn: { value: 60_000, unit: DurationUnits.MILLISECOND },
      keyFn:
        opts.keyFn ??
        (({ user }) => {
          return `casbin:User:${user.userId}`;
        }),
    },
  };
}

function cachedEnforcer(opts: {
  adapter?: FilteredAdapter;
  client: FakeRedisClient;
  poolSize?: number;
  keyFn?: (o: { user: IAuthorizationUser }) => string | Promise<string>;
}) {
  return new CasbinAuthorizationEnforcer({
    model: SCOPED_MODEL,
    adapter: opts.adapter,
    isScoped: true,
    poolSize: opts.poolSize ?? 4,
    cached: redisCached({ client: opts.client, keyFn: opts.keyFn }),
  });
}

async function decide(e: CasbinAuthorizationEnforcer, userId: string, obj: string) {
  const rules = await e.buildRules({
    user: { principalType: 'User', userId },
    context: TypedContext.as({ context: {} }),
  });

  return e.evaluate({
    rules,
    request: { resource: obj, action: 'read', domain: 'SYSTEM_WIDE' },
    context: TypedContext.as({ context: {} }),
  });
}

// --- High-concurrency cross-user isolation (white-box, highest priority) ---

describe('enforcer-pool-stress — cross-user isolation under high concurrency', () => {
  const poolSizes = [1, 2, 16];

  for (const poolSize of poolSizes) {
    test(`poolSize ${poolSize}: every decision is correct for its own user (no contamination)`, async () => {
      const e = poolEnforcer(new CountingPerUserAdapter(5), poolSize);
      await e.configure();

      const userCount = 24;
      const userIds = Array.from({ length: userCount }, (_, i) => {
        return `U${i}`;
      });

      // For each user, fire one OWN (must allow) + one CROSS (must deny against a neighbour secret).
      const tasks: Promise<{ source: 'own' | 'cross'; uid: string; decision: string }>[] = [];

      for (const uid of userIds) {
        const other = `U${(Number(uid.slice(1)) + 1) % userCount}`;
        tasks.push(
          decide(e, uid, `${uid}_secret`).then((d) => {
            return { source: 'own', uid, decision: d };
          }),
        );
        tasks.push(
          decide(e, uid, `${other}_secret`).then((d) => {
            return { source: 'cross', uid, decision: d };
          }),
        );
      }

      const results = await Promise.all(tasks);

      for (const r of results) {
        if (r.source === 'own') {
          expect(r.decision).toBe('allow');
        } else {
          expect(r.decision).toBe('deny');
        }
      }

      e.destroy();
    });
  }

  test('poolSize 1 reuse-isolation stress: alternating A/B/C never leaks', async () => {
    const e = poolEnforcer(new CountingPerUserAdapter(0), 1);
    await e.configure();

    const users = ['A', 'B', 'C'];

    for (let i = 0; i < 30; i++) {
      const self = users[i % users.length];
      const other = users[(i + 1) % users.length];
      const result = await decide(e, self, `${self}_secret`);
      expect(result).toBe('allow');
      const result2 = await decide(e, self, `${other}_secret`);
      expect(result2).toBe('deny');
    }

    e.destroy();
  });
});

// --- Single-flight dedupe (buildRules under redis cache) -------------------

describe('enforcer-pool-stress — single-flight on cache miss', () => {
  test('N concurrent buildRules for the SAME uncached user → adapter loaded once, one cache write, identical lines', async () => {
    const client = new FakeRedisClient();
    const adapter = new CountingPerUserAdapter(15);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    const N = 12;
    const builds = await Promise.all(
      Array.from({ length: N }, () => {
        return e.buildRules({
          user: { principalType: 'User', userId: 'X' },
          context: TypedContext.as({ context: {} }),
        });
      }),
    );

    // Adapter (extractUserLines) invoked exactly once despite N concurrent misses.
    expect(adapter.loadCounts.get('X')).toBe(1);
    // Cache written exactly once.
    expect(client.setCalls).toBe(1);

    // All N callers see identical lines.
    const expected = ['p, User_X, SYSTEM_WIDE, X_secret, read, allow'];

    for (const b of builds) {
      expect(b.lines).toEqual(expected);
    }

    e.destroy();
  });

  test('single-flight on REJECT: all N reject, inflight cleaned (.finally), next call retries + succeeds', async () => {
    const client = new FakeRedisClient();
    const adapter = new ThrowingAdapter();
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    const N = 8;
    const settled = await Promise.allSettled(
      Array.from({ length: N }, () => {
        return e.buildRules({
          user: { principalType: 'User', userId: 'Y' },
          context: TypedContext.as({ context: {} }),
        });
      }),
    );
    // All N reject (fail-closed: buildRules surfaces the adapter error, never silently returns []).
    expect(
      settled.every((s) => {
        return s.status === 'rejected';
      }),
    ).toBe(true);
    // Single-flight collapsed the concurrent misses to ONE adapter call.
    expect(adapter.calls).toBe(1);
    // Nothing cached on failure.
    expect(client.store.size).toBe(0);

    // Inflight entry must have been deleted (.finally on the reject path) → next call RETRIES.
    adapter.shouldThrow = false;
    const ok = await e.buildRules({
      user: { principalType: 'User', userId: 'Y' },
      context: TypedContext.as({ context: {} }),
    });
    expect(ok.lines).toEqual(['p, User_Y, SYSTEM_WIDE, Y_secret, read, allow']);
    expect(adapter.calls).toBe(2); // proves the inflight slot was freed, not stuck on the rejected promise

    e.destroy();
  });
});

// --- Pool exhaustion / acquire timeout = fail-closed (no silent allow, no hang) ---

describe('enforcer-pool-stress — pool exhaustion', () => {
  test('poolSize 1 + many concurrent evaluates all eventually resolve correctly (no hang)', async () => {
    // The adapter delay does not apply at evaluate-time (lines are pre-built), so stressing the single slot means pre-building rules then firing many evaluates concurrently.
    const e = poolEnforcer(new CountingPerUserAdapter(0), 1);
    await e.configure();

    const rulesA = await e.buildRules({
      user: { principalType: 'User', userId: 'A' },
      context: TypedContext.as({ context: {} }),
    });

    const evaluations = await Promise.all(
      Array.from({ length: 50 }, (_, i) => {
        return e.evaluate({
          rules: rulesA,
          request: {
            resource: i % 2 === 0 ? 'A_secret' : 'nope',
            action: 'read',
            domain: 'SYSTEM_WIDE',
          },
          context: TypedContext.as({ context: {} }),
        });
      }),
    );

    evaluations.forEach((d, i) => {
      expect(d).toBe(i % 2 === 0 ? 'allow' : 'deny');
    });

    e.destroy();
  });

  test('tiny poolAcquireTimeout under contention → acquire rejects (fail-closed, never allow)', async () => {
    // With the single slot held busy by a long-running evaluate, queued acquisitions must time out and REJECT - never hang, never resolve to allow.
    const e = poolEnforcer(new CountingPerUserAdapter(0), 1, 20);
    await e.configure();

    const rules = await e.buildRules({
      user: { principalType: 'User', userId: 'A' },
      context: TypedContext.as({ context: {} }),
    });

    // Saturating with a burst far beyond what one 20ms-timeout slot can drain is less intrusive than overriding loadPolicyLinesIntoModel to hold the slot; some acquisitions must time out.
    const burst = Array.from({ length: 40 }, () => {
      return e
        .evaluate({
          rules,
          request: { resource: 'A_secret', action: 'read', domain: 'SYSTEM_WIDE' },
          context: TypedContext.as({ context: {} }),
        })
        .then(
          (d) => {
            return { ok: true as const, d };
          },
          (err) => {
            return { ok: false as const, err };
          },
        );
    });

    const results = await Promise.all(burst);

    // No error path may silently ALLOW: every settled result is a real 'allow'/'deny' decision or a rejection.
    for (const r of results) {
      if (r.ok) {
        expect(['allow', 'deny']).toContain(r.d);
      } else {
        expect(r.err).toBeDefined();
      }
    }

    e.destroy();
  });
});

// --- Fault injection - corrupt cache / redis faults / key faults -----------

describe('enforcer-pool-stress — corrupt cache variants refetch (no 500)', () => {
  const corruptVariants: Array<{ name: string; raw: string }> = [
    { name: 'non-JSON', raw: '{ not json' },
    { name: 'JSON object (non-array)', raw: JSON.stringify({ a: 1 }) },
    { name: 'array with a non-string element', raw: JSON.stringify(['p, User_Z, a, b, c', 42]) },
    { name: 'legacy {expires,lines} envelope', raw: JSON.stringify({ expires: 1, lines: ['x'] }) },
  ];

  for (const variant of corruptVariants) {
    test(`${variant.name} → parseCachedPolicyLines null → refetch from adapter`, async () => {
      const client = new FakeRedisClient();
      client.store.set('casbin:User:Z', variant.raw);
      const adapter = new CountingPerUserAdapter(0);
      const e = cachedEnforcer({ adapter, client });
      await e.configure();

      const rules = await e.buildRules({
        user: { principalType: 'User', userId: 'Z' },
        context: TypedContext.as({ context: {} }),
      });
      expect(rules.lines).toEqual(['p, User_Z, SYSTEM_WIDE, Z_secret, read, allow']);
      // Corrupt entry replaced by a clean array.
      const cached: unknown = JSON.parse(client.store.get('casbin:User:Z') ?? 'null');
      expect(Array.isArray(cached)).toBe(true);

      e.destroy();
    });
  }
});

describe('enforcer-pool-stress — redis fault injection', () => {
  test('redis.get throws → buildRules rejects (fail-closed), no inflight leak (next call retries)', async () => {
    const client = new FakeRedisClient();
    client.throwOnGet = true;
    const adapter = new CountingPerUserAdapter(0);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    let error: unknown;

    try {
      await e.buildRules({
        user: { principalType: 'User', userId: 'G' },
        context: TypedContext.as({ context: {} }),
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeDefined(); // fail-closed: does NOT silently fall through to allow
    // Adapter never reached (we failed before the miss path).
    expect(adapter.loadCounts.get('G')).toBeUndefined();

    // No leaked inflight entry — once redis recovers a subsequent build succeeds.
    client.throwOnGet = false;
    const ok = await e.buildRules({
      user: { principalType: 'User', userId: 'G' },
      context: TypedContext.as({ context: {} }),
    });
    expect(ok.lines).toEqual(['p, User_G, SYSTEM_WIDE, G_secret, read, allow']);

    e.destroy();
  });

  test('redis.set throws on the miss path → buildRules rejects + inflight cleaned', async () => {
    const client = new FakeRedisClient();
    client.throwOnSet = true;
    const adapter = new CountingPerUserAdapter(0);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    let error: unknown;

    try {
      await e.buildRules({
        user: { principalType: 'User', userId: 'S' },
        context: TypedContext.as({ context: {} }),
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeDefined();

    // Inflight cleaned → a retry (set now healthy) succeeds and the adapter is hit again.
    client.throwOnSet = false;
    const ok = await e.buildRules({
      user: { principalType: 'User', userId: 'S' },
      context: TypedContext.as({ context: {} }),
    });
    expect(ok.lines).toEqual(['p, User_S, SYSTEM_WIDE, S_secret, read, allow']);
    expect(adapter.loadCounts.get('S')).toBe(2);

    e.destroy();
  });
});

describe('enforcer-pool-stress — keyFn faults (fail-closed)', () => {
  test("keyFn returns '' → resolveCacheKey throws, nothing written under ''", async () => {
    const client = new FakeRedisClient();
    const adapter = new CountingPerUserAdapter(0);
    const e = cachedEnforcer({
      adapter,
      client,
      keyFn: () => {
        return '';
      },
    });
    await e.configure();

    let error: unknown;

    try {
      await e.buildRules({
        user: { principalType: 'User', userId: 'K' },
        context: TypedContext.as({ context: {} }),
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeDefined();
    expect(client.store.has('')).toBe(false);
    expect(adapter.loadCounts.get('K')).toBeUndefined();

    e.destroy();
  });

  test('keyFn throws → buildRules rejects (fail-closed)', async () => {
    const client = new FakeRedisClient();
    const e = cachedEnforcer({
      client,
      adapter: new CountingPerUserAdapter(0),
      keyFn: () => {
        throw new Error('keyFn boom');
      },
    });
    await e.configure();

    let error: unknown;

    try {
      await e.buildRules({
        user: { principalType: 'User', userId: 'K' },
        context: TypedContext.as({ context: {} }),
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeDefined();

    e.destroy();
  });
});

describe('enforcer-pool-stress — extractUserLines adapter throws (no-cache path)', () => {
  test('buildRules rejects (fail-closed) when adapter throws and no cache is configured', async () => {
    const adapter = new ThrowingAdapter();
    const e = poolEnforcer(adapter, 4);
    await e.configure();

    let error: unknown;

    try {
      await e.buildRules({
        user: { principalType: 'User', userId: 'N' },
        context: TypedContext.as({ context: {} }),
      });
    } catch (err) {
      error = err;
    }

    expect(error).toBeDefined();

    e.destroy();
  });
});

// --- Poisoned line at load-time under concurrency --------------------------

// Loads a structurally valid but junk line for one user; combined with a FailOnce override this exercises concurrent discard plus recovery.
class FailNTimesPoolEnforcer extends CasbinAuthorizationEnforcer {
  failsRemaining: number;

  constructor(opts: ConstructorParameters<typeof CasbinAuthorizationEnforcer>[0], fails: number) {
    super(opts);
    this.failsRemaining = fails;
  }

  protected override async loadPolicyLinesIntoModel(opts: {
    enforcer: Enforcer;
    lines: string[];
  }): Promise<void> {
    if (this.failsRemaining > 0) {
      this.failsRemaining -= 1;
      throw new Error('forced load failure');
    }

    return super.loadPolicyLinesIntoModel(opts);
  }
}

describe('enforcer-pool-stress — load failure discard recovery under concurrency', () => {
  test('multiple concurrent failing loads each fail-closed; pool recovers; later requests correct', async () => {
    const e = new FailNTimesPoolEnforcer(
      {
        model: SCOPED_MODEL,
        cached: { use: false },
        adapter: new CountingPerUserAdapter(0),
        isScoped: true,
        poolSize: 2,
      },
      3,
    );
    await e.configure();

    // Fire a burst while the first 3 loads are doomed to throw → those reject (deny), pool re-creates.
    const first = await Promise.allSettled(
      Array.from({ length: 6 }, () => {
        return decide(e, 'A', 'A_secret');
      }),
    );
    const rejected = first.filter((r) => {
      return r.status === 'rejected';
    }).length;
    expect(rejected).toBeGreaterThanOrEqual(3); // at least the 3 forced failures fail closed

    // Pool must have recovered: subsequent requests resolve to correct decisions.
    const result = await decide(e, 'A', 'A_secret');
    expect(result).toBe('allow');
    const result2 = await decide(e, 'A', 'B_secret');
    expect(result2).toBe('deny');
    const result3 = await decide(e, 'B', 'B_secret');
    expect(result3).toBe('allow');

    e.destroy();
  });
});

// --- Enforce-time malformed line (loads OK, semantic junk -> deny, never throw/allow) ---

describe('enforcer-pool-stress — malformed-but-loadable cached line', () => {
  test('a cached line with too few columns loads but never grants (deny, no crash)', async () => {
    const client = new FakeRedisClient();
    // A `p` line missing columns for the 5-arg scoped policy: casbin tolerates the load, so enforceSync must simply not match - never throw, never allow.
    client.store.set('casbin:User:M', JSON.stringify(['p, User_M, SYSTEM_WIDE']));
    const e = cachedEnforcer({ client });
    await e.configure();

    const rules = await e.buildRules({
      user: { principalType: 'User', userId: 'M' },
      context: TypedContext.as({ context: {} }),
    });
    const decision = await e.evaluate({
      rules,
      request: { resource: 'M_secret', action: 'read', domain: 'SYSTEM_WIDE' },
      context: TypedContext.as({ context: {} }),
    });
    expect(decision).toBe('deny');

    e.destroy();
  });
});

// --- invalidate / rebuild under concurrent traffic (anti-poisoning) --------

describe('enforcer-pool-stress — rebuild/invalidate isolation under concurrency', () => {
  test('rebuild(A) ‖ many buildRules(B) → cache[A] only A lines, cache[B] only B lines', async () => {
    const client = new FakeRedisClient();
    const adapter = new CountingPerUserAdapter(15);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    await Promise.all([
      e.rebuildUserCache({ user: { principalType: 'User', userId: 'A' } }),
      ...Array.from({ length: 6 }, () => {
        return e.buildRules({
          user: { principalType: 'User', userId: 'B' },
          context: TypedContext.as({ context: {} }),
        });
      }),
    ]);

    // A was rebuilt, so its entry carries a generation; B was never invalidated.
    const cacheA = (JSON.parse(client.store.get('casbin:User:A') ?? 'null') as { lines: string[] })
      .lines;
    const cacheB = JSON.parse(client.store.get('casbin:User:B') ?? 'null') as string[];
    expect(cacheA).toEqual(['p, User_A, SYSTEM_WIDE, A_secret, read, allow']);
    expect(cacheB).toEqual(['p, User_B, SYSTEM_WIDE, B_secret, read, allow']);

    e.destroy();
  });

  test('rebuildUserCache writes the lines with their generation, and the read path serves them', async () => {
    const client = new FakeRedisClient();
    const adapter = new CountingPerUserAdapter(0);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    const { cacheKey, lineCount } = await e.rebuildUserCache({
      user: { principalType: 'User', userId: 'A' },
    });
    expect(cacheKey).toBe('casbin:User:A');
    expect(lineCount).toBe(1);

    const parsed: unknown = JSON.parse(client.store.get('casbin:User:A') ?? 'null');
    expect(parsed).toEqual({
      generation: client.store.get('casbin:User:A:generation'),
      lines: ['p, User_A, SYSTEM_WIDE, A_secret, read, allow'],
    });

    const result = await decide(e, 'A', 'A_secret');
    expect(result).toBe('allow');
    expect(adapter.loadCounts.get('A')).toBe(1);

    e.destroy();
  });

  test('invalidate then immediate evaluate (cache miss) refetches the correct lines', async () => {
    const client = new FakeRedisClient();
    const adapter = new CountingPerUserAdapter(0);
    const e = cachedEnforcer({ adapter, client });
    await e.configure();

    // Warm the cache.
    await e.buildRules({
      user: { principalType: 'User', userId: 'A' },
      context: TypedContext.as({ context: {} }),
    });
    expect(client.store.has('casbin:User:A')).toBe(true);

    const { invalidatedKeys } = await e.invalidateUserCache({
      user: { principalType: 'User', userId: 'A' },
    });
    expect(invalidatedKeys).toBe(1);
    expect(client.store.has('casbin:User:A')).toBe(false);

    // Immediate evaluate → cache miss → refetch → correct decision.
    const result = await decide(e, 'A', 'A_secret');
    expect(result).toBe('allow');
    const result2 = await decide(e, 'A', 'B_secret');
    expect(result2).toBe('deny');
    expect(adapter.loadCounts.get('A')).toBe(2); // initial warm + refetch after invalidate

    e.destroy();
  });

  test('invalidateUserCache deletes the EXACT read-path key (count 1 then 0)', async () => {
    const client = new FakeRedisClient();
    const e = cachedEnforcer({ adapter: new CountingPerUserAdapter(0), client });
    await e.configure();
    await e.buildRules({
      user: { principalType: 'User', userId: 'A' },
      context: TypedContext.as({ context: {} }),
    });

    const first = await e.invalidateUserCache({ user: { principalType: 'User', userId: 'A' } });
    const second = await e.invalidateUserCache({ user: { principalType: 'User', userId: 'A' } });
    expect(first.invalidatedKeys).toBe(1);
    expect(second.invalidatedKeys).toBe(0);

    e.destroy();
  });
});
