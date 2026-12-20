import { BaseFilteredAdapter } from '#src/components/auth/authorize/adapters/base-filtered';
import type {
  ICasbinPolicyFilter,
  ICasbinPolicySource,
} from '#src/components/auth/authorize/adapters/common/index';
import { describe, expect, test } from 'bun:test';
import { newModelFromString } from 'casbin';

/** The base is a thin, read-only template, so a tiny subclass exercises every branch - the only abstract member is loadFilteredPolicy. */

const MODEL = `
[request_definition]
r = sub, dom, obj, act
[policy_definition]
p = sub, dom, obj, act, eft
[role_definition]
g = _, _, _
[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))
[matchers]
m = g(r.sub, p.sub, r.dom) && r.obj == p.obj && r.act == p.act
`;

const fakeDataSource = (connector: unknown = { tag: 'connector' }) =>
  // TCasbinPolicyConnector is the full drizzle NodePgDatabase surface - no structural fake covers it.
  {
    return { connector } as ICasbinPolicySource;
  };

class TestFilteredAdapter extends BaseFilteredAdapter {
  lines: string[] = [];

  constructor(opts?: { dataSource?: ICasbinPolicySource }) {
    super({ scope: 'TestFilteredAdapter', dataSource: opts?.dataSource ?? fakeDataSource() });
  }

  async loadFilteredPolicy(
    model: Parameters<BaseFilteredAdapter['loadFilteredPolicy']>[0],
    _filter: ICasbinPolicyFilter,
  ): Promise<void> {
    await this.loadLines({ model, lines: this.lines });
  }

  // Expose protected members for direct testing.
  public exposeConnector(): Promise<unknown> {
    return this.resolveConnector();
  }
}

const createAdapter = (opts?: { dataSource?: ICasbinPolicySource }) => {
  return new TestFilteredAdapter(opts);
};

describe('BaseFilteredAdapter - FilteredAdapter contract', () => {
  test('isFiltered() returns true', () => {
    expect(createAdapter().isFiltered()).toBe(true);
  });

  test('loadPolicy() is a no-op resolving to undefined', async () => {
    const result = await createAdapter().loadPolicy();
    expect(result).toBeUndefined();
  });

  test('savePolicy() resolves true', async () => {
    const result = await createAdapter().savePolicy();
    expect(result).toBe(true);
  });

  test('addPolicy() / removePolicy() / removeFilteredPolicy() are no-ops', async () => {
    const adapter = createAdapter();
    const result = await adapter.addPolicy();
    expect(result).toBeUndefined();
    const result2 = await adapter.removePolicy();
    expect(result2).toBeUndefined();
    const result3 = await adapter.removeFilteredPolicy();
    expect(result3).toBeUndefined();
  });
});

describe('BaseFilteredAdapter - datasource plumbing', () => {
  test('the connector resolved is the datasource connector', async () => {
    const connector = { id: 'pg' };
    const resolved = await createAdapter({
      dataSource: fakeDataSource(connector),
    }).exposeConnector();

    expect(resolved).toBe(connector);
  });
});

describe('BaseFilteredAdapter - loadLines', () => {
  test('parses + loads casbin lines into the model', async () => {
    const adapter = createAdapter();
    adapter.lines = [
      'g, User_1, Role_5, Merchant_10',
      'p, User_1, Merchant_10, order, create, allow',
      'p, Role_5, Merchant_10, order, read, allow',
    ];

    const model = newModelFromString(MODEL);
    const filter: ICasbinPolicyFilter = { principal: { type: 'User', id: 1 } };
    await adapter.loadFilteredPolicy(model, filter);

    expect(model.getPolicy('g', 'g')).toContainEqual(['User_1', 'Role_5', 'Merchant_10']);
    const pRules = model.getPolicy('p', 'p');
    expect(pRules).toContainEqual(['User_1', 'Merchant_10', 'order', 'create', 'allow']);
    expect(pRules).toContainEqual(['Role_5', 'Merchant_10', 'order', 'read', 'allow']);
  });

  test('loading an empty line set leaves the model empty', async () => {
    const adapter = createAdapter();
    adapter.lines = [];
    const model = newModelFromString(MODEL);
    await adapter.loadFilteredPolicy(model, { principal: { type: 'User', id: 1 } });
    expect(model.getPolicy('g', 'g')).toEqual([]);
    expect(model.getPolicy('p', 'p')).toEqual([]);
  });
});
