import type {
  ICasbinPolicySource,
  IScopedCasbinEntities,
} from '#src/components/auth/authorize/adapters/common/index';
import { CustomGrantExpander } from '#src/components/auth/authorize/adapters/custom-grant-expander';
import { ScopedCasbinAdapter } from '#src/components/auth/authorize/adapters/scoped-casbin/index';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { CASBIN_RBAC_DOMAIN_SCOPED_MODEL } from '#src/components/auth/authorize/enforcers/models/rbac-domain.model';
import { CasbinEnforcerModelDrivers, type ICasbinEnforcerOptions } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { Context } from 'hono';

/** Options whose `cached` is written as a JSON or JavaScript config would write it, typed or not. */
const enforcerOptions = (cached: { use: unknown }): ICasbinEnforcerOptions => {
  const options: ICasbinEnforcerOptions = {
    model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: CASBIN_RBAC_DOMAIN_SCOPED_MODEL },
    cached: { use: false },
    isScoped: true,
  };
  Reflect.set(options, 'cached', cached);

  return options;
};

describe('CasbinAuthorizationEnforcer - the cached toggle', () => {
  test('configure refuses a use that is not a boolean', async () => {
    const enforcer = new CasbinAuthorizationEnforcer(enforcerOptions({ use: 'false' }));
    const [outcome] = await Promise.allSettled([enforcer.configure()]);

    expect(outcome).toMatchObject({
      status: 'rejected',
      reason: {
        statusCode: 500,
        message: expect.stringContaining('option: [CasbinAuthorizationEnforcer] options.cached |'),
      },
    });
  });

  test('configure still refuses options with no cached', async () => {
    const options = enforcerOptions({ use: false });
    Reflect.deleteProperty(options, 'cached');
    const enforcer = new CasbinAuthorizationEnforcer(options);
    const [outcome] = await Promise.allSettled([enforcer.configure()]);

    expect(outcome.status).toBe('rejected');
  });

  test('building rules and invalidating the cache refuse it too', async () => {
    const enforcer = new CasbinAuthorizationEnforcer(enforcerOptions({ use: 'false' }));
    const user = { userId: 'u1', principalType: 'User' };
    const calls = [
      () => {
        return enforcer.buildRules({
          user,
          context: new Context(new Request('http://localhost/')),
        });
      },
      () => {
        return enforcer.invalidateUserCache({ user });
      },
    ];

    for (const call of calls) {
      const [outcome] = await Promise.allSettled([call()]);

      expect(outcome).toMatchObject({
        status: 'rejected',
        reason: { message: expect.stringContaining('A toggle must be') },
      });
    }
  });
});

const dataSource: ICasbinPolicySource = {};

const entities = (softDelete: IScopedCasbinEntities['softDelete']): IScopedCasbinEntities => {
  return {
    policyDefinition: { tableName: 'PolicyDefinition' },
    permission: { tableName: 'Permission' },
    principals: { user: 'User', role: 'Role' },
    domainTypes: ['Merchant'],
    softDelete,
  };
};

/** The two builders of the soft-delete clause, built from one `softDelete` setting. */
const builders = [
  {
    scope: 'ScopedCasbinAdapter',
    build: (softDelete: IScopedCasbinEntities['softDelete']) => {
      const adapter = new ScopedCasbinAdapter({ dataSource, entities: entities(softDelete) });

      return () => {
        return adapter['softDeleteClause']({ alias: 'p' });
      };
    },
  },
  {
    scope: 'CustomGrantExpander',
    build: (softDelete: IScopedCasbinEntities['softDelete']) => {
      const expander = new CustomGrantExpander({ dataSource, entities: entities(softDelete) });

      return () => {
        return expander['softDeleteClause']({ alias: 'p' });
      };
    },
  },
];

describe('scoped casbin - the softDelete toggle', () => {
  test('both refuse a use that is not a boolean when they are built, naming the option', () => {
    for (const { scope, build } of builders) {
      for (const written of ['{"use":"false","columnName":"deleted_at"}', 'null', '{}']) {
        expect(() => {
          return build(JSON.parse(written));
        }).toThrow(`option: [${scope}] entities.softDelete |`);
      }
    }
  });

  test('both refuse a switch that is on with no column name when they are built', () => {
    for (const { scope, build } of builders) {
      for (const written of [
        '{"use":true}',
        '{"use":true,"columnName":""}',
        '{"use":true,"columnName":1}',
      ]) {
        expect(() => {
          return build(JSON.parse(written));
        }).toThrow(
          expect.objectContaining({
            statusCode: 500,
            message: expect.stringContaining(
              `[${scope}] entities.softDelete.columnName must be a non-empty string`,
            ),
          }),
        );
      }
    }
  });

  test('absent and off add no clause, on adds one', () => {
    const dialect = new PgDialect();

    const textOf = (softDelete: IScopedCasbinEntities['softDelete']) => {
      return builders.map(({ build }) => {
        return dialect.sqlToQuery(build(softDelete)()).sql;
      });
    };

    expect(textOf(undefined)).toEqual(['', '']);
    expect(textOf({ use: false })).toEqual(['', '']);

    const enabledTexts = textOf({ use: true, columnName: 'deleted_at' });

    for (const text of enabledTexts) {
      expect(text).toContain('"deleted_at" IS NULL');
    }
  });
});
