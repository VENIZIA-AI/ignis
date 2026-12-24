import type {
  ICasbinPolicySource,
  IScopedCasbinEntities,
} from '#src/components/auth/authorize/adapters/common/index';
import { ScopedCasbinAdapter } from '#src/components/auth/authorize/adapters/scoped-casbin/index';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/index';
import { PGlite } from '@electric-sql/pglite';
import { DurationUnits } from '@venizia/ignis-helpers/common';
import {
  AuthorizationPolicyBuilder,
  CasbinEnforcerModelDrivers,
  type ICasbinEnforcerCachedRedis,
  TypedContext,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

/** A DENY row that cannot become all of its lines must not disappear: a wider allow would then win. */
const dialect = new PgDialect();

const entities: IScopedCasbinEntities = {
  policyDefinition: { tableName: 'PolicyDefinition', metadata: { columnName: 'metadata' } },
  permission: { tableName: 'Permission' },
  principals: { user: 'User', role: 'Role' },
  domainTypes: ['Merchant'],
  softDelete: { use: true, columnName: 'deleted_at' },
};

const db = new PGlite();

const connector = {
  execute: async (query: SQL) => {
    const { sql: text, params } = dialect.sqlToQuery(query);
    const result = await db.query(text, params);

    return { rows: result.rows };
  },
};

const addPermission = async (opts: {
  id: string;
  code: string;
  method: string;
  action: string;
  isDeleted?: boolean;
}) => {
  await db.query(
    `INSERT INTO "Permission" (id, code, subject, method, action, deleted_at)
     VALUES ($1, $2, 'Order', $3, $4, CASE WHEN $5 THEN now() END)`,
    [opts.id, opts.code, opts.method, opts.action, opts.isDeleted ?? false],
  );
};

const addGrant = async (opts: {
  targetId: string;
  action: string;
  effect: string | null;
  ops?: string[];
  subjectType?: string;
  subjectId?: string;
}): Promise<string> => {
  const result = await db.query<{ id: string }>(
    `INSERT INTO "PolicyDefinition"
       (variant, subject_type, subject_id, target_type, target_id, action, effect, metadata)
     VALUES ('grant', $1, $2, 'Permission', $3, $4, $5, $6) RETURNING id::text`,
    [
      opts.subjectType ?? 'User',
      opts.subjectId ?? 'u1',
      opts.targetId,
      opts.action,
      opts.effect,
      opts.ops ? JSON.stringify({ ops: opts.ops }) : null,
    ],
  );

  return result.rows[0].id;
};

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
      } as unknown as ICasbinEnforcerCachedRedis['options']['connection'],
      expiresIn: { value: 60_000, unit: DurationUnits.MILLISECOND },
      keyFn: ({ user }) => {
        return `authz:${user.userId}`;
      },
    },
  };
};

/** What the enforcer answers for u1 reading `Order.find`. */
const decide = async (opts?: { store: Map<string, string> }): Promise<string> => {
  const enforcer = new CasbinAuthorizationEnforcer({
    model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL },
    cached: opts ? buildCached(opts.store) : { use: false },
    adapter: new ScopedCasbinAdapter({
      dataSource: { connector } as unknown as ICasbinPolicySource,
      entities,
    }),
    isScoped: true,
  });
  await enforcer.configure();
  const context = TypedContext.as({ context: {} });
  const rules = await enforcer.buildRules({
    user: { principalType: 'User', userId: 'u1' },
    context,
  });

  return enforcer.evaluate({
    rules,
    request: { resource: 'Order.find', action: 'read', domain: 'Merchant_1' },
    context,
  });
};

const refusedLoad = async (grantId: string) => {
  const load = decide();

  await expect(load).rejects.toThrow(`grant id: ${grantId}`);
};

beforeAll(async () => {
  await db.exec(`
    CREATE TABLE "PolicyDefinition" (
      id serial PRIMARY KEY, variant text NOT NULL, subject_type text NOT NULL, subject_id text NOT NULL,
      target_type text NOT NULL, target_id text NOT NULL, action text, effect text,
      domain_type text, domain_id text, metadata jsonb, deleted_at timestamp);
    CREATE TABLE "Permission" (
      id text PRIMARY KEY, code text, subject text, method text, action text, deleted_at timestamp);
  `);
});

beforeEach(async () => {
  await db.exec('DELETE FROM "PolicyDefinition"; DELETE FROM "Permission";');
  await addPermission({ id: 'node', code: 'Order', method: '*', action: 'manage' });
  await addPermission({ id: 'find', code: 'Order.find', method: 'find', action: 'read' });
  await db.query(
    `INSERT INTO "PolicyDefinition" (variant, subject_type, subject_id, target_type, target_id)
     VALUES ('join_domain', 'User', 'u1', 'Merchant', '1'), ('action_inherits', 'Action', 'read', 'Action', 'manage')`,
  );
  // The wider allow every deny below is meant to carve a hole in.
  await addGrant({ targetId: 'node', action: 'manage', effect: 'allow' });
});

afterAll(async () => {
  await db.close();
});

describe('a deny that applies', () => {
  test('the wider allow alone allows, a well formed deny beside it denies', async () => {
    const decision1 = await decide();

    expect(decision1).toBe('allow');

    await addGrant({ targetId: 'find', action: 'read', effect: 'deny' });

    const decision2 = await decide();

    expect(decision2).toBe('deny');
  });

  test('on a soft-deleted permission', async () => {
    await addGrant({ targetId: 'find', action: 'read', effect: 'deny' });
    await db.query(`UPDATE "Permission" SET deleted_at = now() WHERE id = 'find'`);

    const decision3 = await decide();

    expect(decision3).toBe('deny');
  });

  test('custom, on an operation whose permission is soft-deleted', async () => {
    await addGrant({ targetId: 'node', action: 'custom', effect: 'deny', ops: ['find'] });
    await db.query(`UPDATE "Permission" SET deleted_at = now() WHERE id = 'find'`);

    const decision4 = await decide();

    expect(decision4).toBe('deny');
  });
});

describe('a deny that cannot become all of its lines refuses the load and names the grant', () => {
  const broken = [
    { name: 'a misspelled operation', targetId: 'node', action: 'custom', ops: ['find', 'fnid'] },
    {
      name: 'custom on an operation permission',
      targetId: 'find',
      action: 'custom',
      ops: ['find'],
    },
    { name: 'custom with no operations', targetId: 'node', action: 'custom' },
    {
      name: 'operations without the custom action',
      targetId: 'node',
      action: 'read',
      ops: ['find'],
    },
    { name: 'an empty action', targetId: 'find', action: '' },
    { name: 'a permission that does not exist', targetId: 'nowhere', action: 'read' },
  ];

  for (const { name, ...row } of broken) {
    test(name, async () => {
      const grantId = await addGrant({ ...row, effect: 'deny' });

      await refusedLoad(grantId);
    });
  }

  for (const effect of ['DENY', 'Deny', ' deny ', 'denied', 'forbid', '', ' allow x']) {
    test(`the effect written '${effect}'`, async () => {
      const grantId = await addGrant({ targetId: 'find', action: 'read', effect });

      await refusedLoad(grantId);
    });
  }

  for (const column of ['code', 'action']) {
    test(`a custom deny on an operation whose ${column} is empty or null`, async () => {
      const grantId = await addGrant({
        targetId: 'node',
        action: 'custom',
        effect: 'deny',
        ops: ['find'],
      });

      for (const value of ["''", 'NULL']) {
        await db.exec(`UPDATE "Permission" SET ${column} = ${value} WHERE id = 'find'`);

        await refusedLoad(grantId);
      }
    });
  }

  test('broken rows both on the user and on a role: one error, no unhandled rejection', async () => {
    await db.query(
      `INSERT INTO "PolicyDefinition" (variant, subject_type, subject_id, target_type, target_id)
       VALUES ('assign_role', 'User', 'u1', 'Role', 'r1')`,
    );
    await addGrant({ targetId: 'find', action: '', effect: 'deny' });
    await addGrant({
      targetId: 'find',
      action: '',
      effect: 'deny',
      subjectType: 'Role',
      subjectId: 'r1',
    });

    await expect(decide()).rejects.toThrow(/grant id: /);
  });
});

describe('the reach of a refusal', () => {
  test("a broken deny of another user or role does not block this user's request", async () => {
    await addGrant({ targetId: 'find', action: '', effect: 'deny', subjectId: 'u2' });
    await addGrant({
      targetId: 'find',
      action: '',
      effect: 'deny',
      subjectType: 'Role',
      subjectId: 'r2',
    });

    const decision5 = await decide();

    expect(decision5).toBe('allow');
  });

  test('a refused load is not cached, so a repaired row works at once', async () => {
    const store = new Map<string, string>();
    const grantId = await addGrant({ targetId: 'find', action: '', effect: 'deny' });

    await expect(decide({ store })).rejects.toThrow(`grant id: ${grantId}`);
    expect([...store.keys()]).toEqual([]);

    await db.query(`UPDATE "PolicyDefinition" SET action = 'read' WHERE id = $1`, [grantId]);

    const decision6 = await decide({ store });

    expect(decision6).toBe('deny');
    expect([...store.keys()]).toEqual(['authz:u1']);
  });
});

describe('a broken allow row is still skipped', () => {
  const broken = [
    { name: 'a misspelled operation', targetId: 'node', action: 'custom', ops: ['fnid'] },
    { name: 'an empty action', targetId: 'find', action: '' },
    { name: 'a permission that does not exist', targetId: 'nowhere', action: 'read' },
  ];

  for (const { name, ...row } of broken) {
    test(name, async () => {
      await addGrant({ ...row, effect: 'allow' });

      const decision7 = await decide();

      expect(decision7).toBe('allow');
    });
  }
});

describe('an effect that is not a refusal', () => {
  test('a misspelled allow gives nothing and does not refuse the load', async () => {
    await db.exec(`DELETE FROM "PolicyDefinition" WHERE variant = 'grant'`);
    await addGrant({ targetId: 'find', action: 'read', effect: 'ALLOW' });

    const answer = await decide();

    expect(answer).toBe('deny');
  });

  test('a null effect allows', async () => {
    await db.exec(`DELETE FROM "PolicyDefinition" WHERE variant = 'grant'`);
    await addGrant({ targetId: 'find', action: 'read', effect: null });

    const answer = await decide();

    expect(answer).toBe('allow');
  });
});

describe('the policy builders refuse what would become a broken row', () => {
  const edge = { subject: { type: 'User', id: 'u1' }, permission: { type: 'Permission', id: 'p' } };

  test('no operations, or an empty one', () => {
    for (const ops of [[], ['find', '']]) {
      expect(() => {
        return AuthorizationPolicyBuilder.customGrant({ ...edge, ops, effect: 'deny' });
      }).toThrow(/operation/);
    }
  });

  test('an empty action', () => {
    expect(() => {
      return AuthorizationPolicyBuilder.grant({ ...edge, action: '', effect: 'deny' });
    }).toThrow(/action/);
  });
});
