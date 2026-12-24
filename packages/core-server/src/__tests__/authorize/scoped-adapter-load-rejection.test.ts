import type { ICasbinPolicySource } from '#src/components/auth/authorize/adapters/common/index';
import { ScopedCasbinAdapter } from '#src/components/auth/authorize/adapters/scoped-casbin/adapter';
import { describe, expect, test } from 'bun:test';
import { newModelFromString } from 'casbin';
import { type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

const dialect = new PgDialect();

/** The principal query answers or fails first; the structural-edges query fails after it. */
const buildAdapter = (opts: { failPrincipal: boolean; failHook: boolean }) => {
  const connector = {
    execute: async (query: SQL) => {
      if (dialect.sqlToQuery(query).sql.includes('WITH RECURSIVE')) {
        await Bun.sleep(1);

        if (opts.failPrincipal) {
          throw new Error('principal query failed');
        }

        return { rows: [] };
      }

      await Bun.sleep(5);
      throw new Error('edge query failed');
    },
  };

  return new ScopedCasbinAdapter({
    dataSource: { connector } as ICasbinPolicySource,
    entities: {
      policyDefinition: { tableName: 'PolicyDefinition' },
      permission: { tableName: 'Permission' },
      principals: { user: 'User', role: 'Role' },
      domainTypes: ['Merchant'],
    },
    resolveDomainEdges: async () => {
      if (opts.failHook) {
        throw new Error('hook failed');
      }

      return [];
    },
  });
};

/** A rejection nobody handles fails the running test, so the wait at the end is the assertion. */
const load = async (opts: { failPrincipal: boolean; failHook: boolean }): Promise<string> => {
  const adapter = buildAdapter(opts);
  const model = newModelFromString(
    '[request_definition]\nr = sub\n[policy_definition]\np = sub\n[policy_effect]\ne = some(where (p.eft == allow))\n[matchers]\nm = true',
  );
  let message = '';

  try {
    await adapter.loadFilteredPolicy(model, { principal: { type: 'User', id: 1 } });
  } catch (error) {
    message = String(error);
  }

  await Bun.sleep(20);

  return message;
};

describe('ScopedCasbinAdapter load - every started promise has a handler', () => {
  test('the database is down: the first failure is thrown, the second is not unhandled', async () => {
    const message = await load({ failPrincipal: true, failHook: false });

    expect(message).toContain('principal query failed');
  });

  test('the hook fails first: it is thrown, the later query failure is not unhandled', async () => {
    const message = await load({ failPrincipal: false, failHook: true });

    expect(message).toContain('hook failed');
  });
});
