// Import order guard: see route-registration.test.ts.
import '#src/applications/index';

import { BaseApplication } from '#src/applications/index';
import type { IApplicationConfigs } from '#src/applications/index';
import { controller, model, repository } from '#src/metadata/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { AuthorizeComponent } from '#src/components/auth/authorize/component/index';
import { CasbinAuthorizationEnforcer } from '#src/components/auth/authorize/enforcers/casbin.enforcer';
import { PGlite } from '@electric-sql/pglite';
import {
  BasePostgresDataSource,
  BasePostgresEntity,
  DefaultCRUDRepository,
  ModelFactory,
  one,
} from '@venizia/ignis-connectors/postgres';
import { PGliteDriver } from '@venizia/ignis-connectors/postgres/pglite';
import type { TRelationConfig } from '@venizia/ignis-connectors';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Execution, ExecutionModes } from '@venizia/ignis-helpers/core';
import {
  Authentication,
  BindingKey,
  BindingNamespaces,
  AuthorizationEnforcerRegistry,
  AuthorizationEnforcerTypes,
  AuthorizeBindingKeys,
  CasbinEnforcerModelDrivers,
  ControllerTransports,
  CRUDControllerFactory,
  CRUDRoutes,
  datasource,
  MetadataRegistry,
  ReadPermissionRegistry,
  RelationTypes,
  ScopeThrough,
  type IApplicationInfo,
  type IAuthorizeOptions,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { BaseGRPCController } from '#src/controllers/grpc/base';
import { fileDesc, serviceDesc } from '@bufbuild/protobuf/codegenv2';
import { GRPC } from '@venizia/ignis-helpers/common';
import type { FilteredAdapter, Model } from 'casbin';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';

/**
 * The example of the issue end to end: GET /orders?filter={"include":[{"relation":"invoices"}]} through a CRUD controller, with the real
 * AuthorizeComponent and a Casbin enforcer. Sales may read orders and nothing else, so the request is a 403 and the
 * database sees no statement; granted the right to read invoices, it is a 200 with the invoices.
 */
const MODEL = `
[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act, eft

[role_definition]
g = _, _

[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))

[matchers]
m = g(r.sub, p.sub) && r.obj == p.obj && r.act == p.act
`;

const ordersTable = pgTable('IncludeReadOrder', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
});

const invoicesTable = pgTable('IncludeReadInvoice', {
  id: integer('id').primaryKey(),
  orderId: integer('order_id').notNull(),
  amount: integer('amount').notNull(),
});

const orderRelations: TRelationConfig[] = [
  {
    name: 'invoices',
    type: RelationTypes.MANY,
    schema: invoicesTable,
    metadata: { relationName: 'order' },
  },
];

const invoiceRelations: TRelationConfig[] = [
  {
    name: 'order',
    type: RelationTypes.ONE,
    schema: ordersTable,
    metadata: { fields: [invoicesTable.orderId], references: [ordersTable.id] },
  },
];

@model({ type: 'entity', settings: { authorize: { principal: 'order' } } })
class IncludeReadOrder extends BasePostgresEntity<typeof ordersTable> {
  static override schema = ordersTable;
  static override relations = () => {
    return orderRelations;
  };
}

@model({ type: 'entity', settings: { authorize: { principal: 'invoice' } } })
class IncludeReadInvoice extends BasePostgresEntity<typeof invoicesTable> {
  static override schema = invoicesTable;
  static override relations = () => {
    return invoiceRelations;
  };
}

/** A shop is scoped to its owner; an item has no owner of its own and is scoped through its shop. */
const shopsTable = pgTable('IncludeReadShop', {
  id: integer('id').primaryKey(),
  ownerId: integer('owner_id').notNull(),
});

const shopItemsTable = pgTable('IncludeReadShopItem', {
  id: integer('id').primaryKey(),
  shopId: integer('shop_id')
    .notNull()
    .references((): AnyPgColumn => {
      return shopsTable.id;
    }),
});

@model({
  type: 'entity',
  settings: {
    authorize: { principal: 'shop' },
    access: {
      resolve: () => {
        return { ownerId: 1 };
      },
    },
  },
})
class IncludeReadShop extends BasePostgresEntity<typeof shopsTable> {
  static override schema = shopsTable;
}

const ShopItemBase = ModelFactory.defineEntity({
  table: shopItemsTable,
  relations: () => {
    return { shop: one(shopsTable) };
  },
});

@model({
  type: 'entity',
  settings: {
    authorize: { principal: 'shop-item' },
    access: { through: ScopeThrough.of({ entity: ShopItemBase, relation: 'shop' }) },
  },
})
class IncludeReadShopItem extends ShopItemBase {}

let client: PGlite;

@datasource({ driver: PGliteDriver })
class IncludeReadDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor() {
    super({ name: IncludeReadDataSource.name, config: {} });
  }

  override async configure(): Promise<void> {
    client = new PGlite();
    await client.waitReady;
    await client.exec(
      'CREATE TABLE "IncludeReadOrder" (id integer PRIMARY KEY, title text NOT NULL);' +
        'CREATE TABLE "IncludeReadInvoice" (id integer PRIMARY KEY, order_id integer NOT NULL, amount integer NOT NULL);' +
        'INSERT INTO "IncludeReadOrder" VALUES (1, \'first\');' +
        'INSERT INTO "IncludeReadInvoice" VALUES (10, 1, 500);' +
        'CREATE TABLE "IncludeReadShop" (id integer PRIMARY KEY, owner_id integer NOT NULL);' +
        'CREATE TABLE "IncludeReadShopItem" (id integer PRIMARY KEY, shop_id integer NOT NULL);' +
        'INSERT INTO "IncludeReadShop" VALUES (1, 1), (2, 2);' +
        'INSERT INTO "IncludeReadShopItem" VALUES (100, 1), (200, 2);',
    );
    this.client = client;
  }

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

@repository({ model: IncludeReadOrder, dataSource: IncludeReadDataSource })
class IncludeReadOrderRepository extends DefaultCRUDRepository<typeof ordersTable> {}

@repository({ model: IncludeReadInvoice, dataSource: IncludeReadDataSource })
class IncludeReadInvoiceRepository extends DefaultCRUDRepository<typeof invoicesTable> {}

@repository({ model: IncludeReadShop, dataSource: IncludeReadDataSource })
class IncludeReadShopRepository extends DefaultCRUDRepository<typeof shopsTable> {}

@repository({ model: IncludeReadShopItem, dataSource: IncludeReadDataSource })
class IncludeReadShopItemRepository extends DefaultCRUDRepository<typeof shopItemsTable> {}

/** Items are read with the right to read items; the shop's own `read` is never asked. */
@controller({ path: '/shop-items' })
class IncludeReadShopItemController extends CRUDControllerFactory.build({
  repository: IncludeReadShopItemRepository,
  routes: CRUDRoutes.READ,
  authorize: { action: 'read', resource: 'shop-item' },
}) {}

const OrderCRUDController = CRUDControllerFactory.build({
  repository: IncludeReadOrderRepository,
  routes: CRUDRoutes.READ,
  authorize: { action: 'read', resource: 'order' },
});

@controller({ path: '/orders' })
class IncludeReadOrderController extends OrderCRUDController {}

/** No authorize at all: a public catalog. */
@controller({ path: '/public-orders' })
class IncludeReadPublicOrderController extends CRUDControllerFactory.build({
  repository: IncludeReadOrderRepository,
  routes: CRUDRoutes.READ,
}) {}

/** The controller authorizes reads, but `find` opts out with `{ skip: true }`. */
@controller({ path: '/skip-orders' })
class IncludeReadSkipOrderController extends CRUDControllerFactory.build({
  repository: IncludeReadOrderRepository,
  routes: { ...CRUDRoutes.READ, find: { authorize: { skip: true } } },
  authorize: { action: 'read', resource: 'order' },
}) {}

/** The policy lines the enforcer loads for whoever asks; each test sets what sales may read. */
let policy: string[] = [];

class PolicyAdapter implements FilteredAdapter {
  async loadPolicy(): Promise<void> {}

  async loadFilteredPolicy(casbinModel: Model): Promise<void> {
    const { Helper } = await import('casbin');

    for (const line of policy) {
      Helper.loadPolicyLine(line, casbinModel);
    }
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

let application: IncludeReadApplication;

let authorizeOptions: IAuthorizeOptions = { defaultDecision: 'deny' };

const orders = () => {
  return application.get<IncludeReadOrderRepository>({
    key: BindingKey.build({
      namespace: BindingNamespaces.REPOSITORY,
      key: IncludeReadOrderRepository.name,
    }),
  });
};

/** `greeter.v1.GreeterService` with one unary method, `SayHello`: the descriptor `protoc-gen-es` writes. */
const GreeterService = serviceDesc(
  fileDesc(
    'Cg1ncmVldGVyLnByb3RvEgpncmVldGVyLnYxIh8KD1NheUhlbGxvUmVxdWVzdBIMCgRuYW1lGAEgASgJIiMKEFNheUhlbGxvUmVzcG9uc2USDwoHbWVzc2FnZRgBIAEoCTJXCg5HcmVldGVyU2VydmljZRJFCghTYXlIZWxsbxIbLmdyZWV0ZXIudjEuU2F5SGVsbG9SZXF1ZXN0GhwuZ3JlZXRlci52MS5TYXlIZWxsb1Jlc3BvbnNlYgZwcm90bzM',
  ),
  0,
);

/** The orders with their invoices, read in the RPC handler, as the reply message. */
const readOrdersWithInvoices = async () => {
  const rows = await orders().find({ filter: { include: [{ relation: 'invoices' }] } });

  return { message: JSON.stringify(rows) };
};

@controller({ path: '/rpc-guarded', transport: ControllerTransports.GRPC, service: GreeterService })
class IncludeReadGuardedRPCController extends BaseGRPCController {
  constructor() {
    super({ scope: 'IncludeReadGuardedRPCController' });
  }

  override binding() {
    this.defineRoute({
      configs: {
        name: 'sayHello',
        method: GRPC.Methods.UNARY,
        authorize: { action: 'read', resource: 'order' },
      },
      handler: () => {
        return readOrdersWithInvoices();
      },
    });
  }
}

@controller({ path: '/rpc-public', transport: ControllerTransports.GRPC, service: GreeterService })
class IncludeReadPublicRPCController extends BaseGRPCController {
  constructor() {
    super({ scope: 'IncludeReadPublicRPCController' });
  }

  override binding() {
    this.defineRoute({
      configs: { name: 'sayHello', method: GRPC.Methods.UNARY },
      handler: () => {
        return readOrdersWithInvoices();
      },
    });
  }
}

const CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: false },
  transports: [ControllerTransports.REST, ControllerTransports.GRPC],
};

class IncludeReadApplication extends BaseApplication {
  constructor() {
    super({
      scope: 'IncludeReadApplication',
      config: CONFIGS,
    });
  }

  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'include-read', version: '0.0.0', description: '' };
  }

  staticConfigure(): void {}

  preConfigure(): void {
    this.bind({ key: AuthorizeBindingKeys.OPTIONS }).toValue(authorizeOptions);
    this.dataSource(IncludeReadDataSource);
    this.repository(IncludeReadOrderRepository);
    this.repository(IncludeReadInvoiceRepository);
    this.repository(IncludeReadShopRepository);
    this.repository(IncludeReadShopItemRepository);
    this.controller(IncludeReadOrderController);
    this.controller(IncludeReadPublicOrderController);
    this.controller(IncludeReadSkipOrderController);
    this.controller(IncludeReadShopItemController);
    this.controller(IncludeReadGuardedRPCController);
    this.controller(IncludeReadPublicRPCController);
    this.component(AuthorizeComponent);
  }

  postConfigure(): void {}
  setupMiddlewares(): void {}
}

const SELECTS = ['query', 'exec', 'execute', 'transaction'] as const;

/** Boots the application with `authorize` as its authorize options; requests carry user 1 unless `x-anonymous: 1`. */
const boot = async (opts: { authorize: IAuthorizeOptions }) => {
  authorizeOptions = opts.authorize;
  AuthorizationEnforcerRegistry.getInstance().reset();
  ReadPermissionRegistry.clear();
  application = new IncludeReadApplication();
  application.init();
  AuthorizationEnforcerRegistry.getInstance().register({
    container: application,
    enforcers: [
      {
        enforcer: CasbinAuthorizationEnforcer,
        name: AuthorizationEnforcerTypes.CASBIN,
        type: AuthorizationEnforcerTypes.CASBIN,
        options: {
          model: { driver: CasbinEnforcerModelDrivers.TEXT, definition: MODEL },
          adapter: new PolicyAdapter(),
          cached: { use: false },
        },
      },
    ],
  });
  MetadataRegistry.getInstance().setInjectMetadata({
    target: CasbinAuthorizationEnforcer,
    index: 0,
    metadata: {
      key: AuthorizeBindingKeys.enforcerOptions(AuthorizationEnforcerTypes.CASBIN),
      index: 0,
      isOptional: false,
    },
  });
  await application.initialize();

  const server = application.getServer();
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.use('*', async (context, next) => {
    if (context.req.header('x-anonymous') !== '1') {
      context.set(Authentication.CURRENT_USER, { userId: 1, principalType: 'User' });
    }

    await next();
  });
  server.route('/', application.getRootRouter());

  return server;
};

describe('an include through a CRUD controller asks the read permission of the related model', () => {
  let server: Awaited<ReturnType<typeof boot>>;

  beforeAll(async () => {
    const booted = await boot({ authorize: { defaultDecision: 'deny' } });
    server = booted;
  });

  afterAll(async () => {
    ReadPermissionRegistry.clear();
    await application.stop();
  });

  const statements: string[] = [];

  const originals = new Map<string, unknown>();

  afterEach(() => {
    for (const [name, original] of originals) {
      Reflect.set(client, name, original);
    }

    originals.clear();
  });

  beforeEach(() => {
    statements.length = 0;

    for (const name of SELECTS) {
      const original: unknown = Reflect.get(client, name);

      if (typeof original === 'function') {
        originals.set(name, original);
        Reflect.set(client, name, (...args: unknown[]) => {
          statements.push(`${name}: ${String(args[0]).slice(0, 80)}`);

          return Reflect.apply(original, client, args);
        });
      }
    }
  });

  const withInclude = `?filter=${encodeURIComponent(JSON.stringify({ include: [{ relation: 'invoices' }] }))}`;
  const include = `/orders${withInclude}`;

  test('sales may read orders only: 403, naming the model, and no statement reaches the database', async () => {
    policy = ['p, User_1, order, read, allow'];

    const response = await server.request(include);
    const result = await response.json();
    const body = JSON.stringify(result);

    expect(response.status).toBe(403);
    expect(body).toContain('resource: invoice');
    expect(body).not.toContain('first');
    expect(statements.join(',')).toBe('');
  });

  test('a plain read of orders is still a 200: the route itself is granted', async () => {
    policy = ['p, User_1, order, read, allow'];

    const response = await server.request('/orders');

    expect(response.status).toBe(200);
    expect(statements.length).toBeGreaterThan(0);
  });

  test('with the right to read invoices the same request is a 200 with the invoices', async () => {
    policy = ['p, User_1, order, read, allow', 'p, User_1, invoice, read, allow'];

    const response = await server.request(include);
    const result2 = await response.json();
    const body = JSON.stringify(result2);

    expect(response.status).toBe(200);
    expect(body).toContain('500');
    expect(statements.length).toBeGreaterThan(0);
  });

  test('a rule that denies invoice wins over a grant', async () => {
    policy = [
      'p, User_1, order, read, allow',
      'p, User_1, invoice, read, allow',
      'p, User_1, invoice, read, deny',
    ];

    const response = await server.request(include);

    expect(response.status).toBe(403);
    expect(statements).toEqual([]);
  });

  test('a public route reads the include unchecked, with no user: 200 with the invoices', async () => {
    policy = [];

    const response = await server.request(`/public-orders${withInclude}`, {
      headers: { 'x-anonymous': '1' },
    });
    const result = await response.json();
    const body = JSON.stringify(result);

    expect(response.status).toBe(200);
    expect(body).toContain('500');
  });

  test('a route with authorize { skip: true } reads the include unchecked, for a user with no grant', async () => {
    policy = [];

    const response = await server.request(`/skip-orders${withInclude}`);
    const result = await response.json();
    const body = JSON.stringify(result);

    expect(response.status).toBe(200);
    expect(body).toContain('500');
  });

  test('a guarded route with no user is still a 401', async () => {
    policy = ['p, User_1, order, read, allow', 'p, User_1, invoice, read, allow'];

    const response = await server.request(include, { headers: { 'x-anonymous': '1' } });

    expect(response.status).toBe(401);
    expect(statements).toEqual([]);
  });

  test('a read with include outside any request (a job) is still a 403', async () => {
    policy = [];

    let failure: unknown;

    try {
      await orders().find({ filter: { include: [{ relation: 'invoices' }] } });
    } catch (error) {
      failure = error;
    }

    expect(failure).toMatchObject({ statusCode: 403 });
    expect(statements).toEqual([]);
  });

  test('the same read in a SYSTEM frame is allowed', async () => {
    policy = [];

    const rows = await Execution.run({
      mode: ExecutionModes.SYSTEM,
      reason: 'include read e2e: a job that reads every model',
      task: () => {
        return orders().find({ filter: { include: [{ relation: 'invoices' }] } });
      },
    });

    expect(JSON.stringify(rows)).toContain('500');
  });

  const callRPC = async (opts: { path: string; isAnonymous?: boolean }) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };

    if (opts.isAnonymous) {
      headers['x-anonymous'] = '1';
    }

    const response = await server.request(`${opts.path}/greeter.v1.GreeterService/SayHello`, {
      method: 'POST',
      headers,
      body: '{}',
    });
    const result = await response.json();

    return { status: response.status, body: JSON.stringify(result) };
  };

  test('a guarded ConnectRPC method that reads an include without the grant is refused, and no statement runs', async () => {
    policy = ['p, User_1, order, read, allow'];

    const result = await callRPC({ path: '/rpc-guarded' });

    expect(result.status).toBe(403);
    expect(result.body).toContain('permission_denied');
    expect(result.body).not.toContain('first');
    expect(statements).toEqual([]);
  });

  test('a public ConnectRPC method reads the include unchecked, with no user', async () => {
    policy = [];

    const result = await callRPC({ path: '/rpc-public', isAnonymous: true });

    expect(result.status).toBe(200);
    expect(result.body).toContain('500');
  });

  const filterOf = (filter: object) => {
    return `filter=${encodeURIComponent(JSON.stringify(filter))}`;
  };

  const relationWheres = [
    { name: 'a relation name', where: { invoices: { amount: 500 } } },
    { name: 'a dotted path into a relation', where: { 'invoices.amount': 500 } },
  ];
  const routes = [
    {
      name: 'find',
      url: (where: object) => {
        return `/orders?${filterOf({ where })}`;
      },
    },
    {
      name: 'findOne',
      url: (where: object) => {
        return `/orders/find-one?${filterOf({ where })}`;
      },
    },
    {
      name: 'count',
      url: (where: object) => {
        return `/orders/count?where=${encodeURIComponent(JSON.stringify(where))}`;
      },
    },
  ];

  for (const route of routes) {
    for (const relationWhere of relationWheres) {
      test(`a where on ${route.name} naming ${relationWhere.name} is a 400 before any statement`, async () => {
        policy = ['p, User_1, order, read, allow', 'p, User_1, invoice, read, allow'];

        const response = await server.request(route.url(relationWhere.where));

        expect(response.status).toBe(400);
        expect(statements).toEqual([]);
      });
    }
  }

  for (const relationWhere of [
    { name: 'a relation name', where: { order: { title: 'first' } } },
    { name: 'a dotted path into a relation', where: { 'order.title': 'first' } },
  ]) {
    test(`an include's own where naming ${relationWhere.name} is a 400 before any statement`, async () => {
      policy = ['p, User_1, order, read, allow', 'p, User_1, invoice, read, allow'];

      const response = await server.request(
        `/orders?${filterOf({ include: [{ relation: 'invoices', scope: { where: relationWhere.where } }] })}`,
      );

      expect(response.status).toBe(400);
      expect(statements).toEqual([]);
    });
  }

  test("a read scoped by access.through is not a read of the parent: no shop grant, only the visible shop's items", async () => {
    policy = ['p, User_1, shop-item, read, allow'];

    const response = await server.request('/shop-items');
    const rows: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(rows).toEqual({ count: 1, data: [{ id: 100, shopId: 1 }] });
  });
});

describe('authorize options includeCheck { use: false }: the include is read without its own check', () => {
  let server: Awaited<ReturnType<typeof boot>>;

  beforeAll(async () => {
    const booted = await boot({
      authorize: { defaultDecision: 'deny', includeCheck: { use: false } },
    });
    server = booted;
  });

  afterAll(async () => {
    authorizeOptions = { defaultDecision: 'deny' };
    await application.stop();
  });

  const include = `/orders?filter=${encodeURIComponent(JSON.stringify({ include: [{ relation: 'invoices' }] }))}`;

  test('no checker is installed after boot', () => {
    expect(ReadPermissionRegistry.resolve()).toBeUndefined();
  });

  test('a role granted the route only reads the include: 200 with the invoices', async () => {
    policy = ['p, User_1, order, read, allow'];

    const response = await server.request(include);
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result).toMatchObject({
      data: [{ id: 1, invoices: [{ id: 10, orderId: 1, amount: 500 }] }],
    });
  });

  test('the route itself is still authorized: no route grant is a 403', async () => {
    policy = ['p, User_1, invoice, read, allow'];

    const response = await server.request(include);
    const result = await response.json();
    const body = JSON.stringify(result);

    expect(response.status).toBe(403);
    expect(body).toContain('resource: order');
  });
});
