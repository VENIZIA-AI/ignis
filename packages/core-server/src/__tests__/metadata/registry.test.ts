// Import order guard: see controllers/route-registration.test.ts.
import '#src/applications/index';

import { describe, expect, test } from 'bun:test';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';

import { ControllerTransports } from '@venizia/ignis-kernel';
import { controller, get, model, post, repository, unary } from '#src/metadata/index';
import { OpenAPIResponse } from '@venizia/ignis-kernel';
import { BasePostgresDataSource, BasePostgresEntity } from '@venizia/ignis-connectors/postgres';
import { MetadataRegistry } from '@venizia/ignis-kernel';
import { z } from '@hono/zod-openapi';
import { applyMethodDecorator } from '../controllers/fixtures.ts';

const okResponse = OpenAPIResponse.json({
  schema: z.object({ hit: z.string() }),
  description: 'ok',
});

const registry = MetadataRegistry.getInstance();

// --- Route metadata across a class hierarchy -------------------------------------------------

class RegistryBaseController {
  baseRoute() {}
}

class RegistryFirstController extends RegistryBaseController {
  firstRoute() {}
}

class RegistrySecondController extends RegistryBaseController {
  secondRoute() {}
}

applyMethodDecorator({
  decorator: get({ configs: { path: '/base', responses: okResponse } }),
  target: RegistryBaseController.prototype,
  methodName: 'baseRoute',
});

applyMethodDecorator({
  decorator: get({ configs: { path: '/first', responses: okResponse } }),
  target: RegistryFirstController.prototype,
  methodName: 'firstRoute',
});

applyMethodDecorator({
  decorator: post({ configs: { path: '/second', responses: okResponse } }),
  target: RegistrySecondController.prototype,
  methodName: 'secondRoute',
});

// Same shape, gRPC branch.
class RegistryBaseRPCController {
  baseRPC() {}
}

class RegistryChildRPCController extends RegistryBaseRPCController {
  childRPC() {}
}

applyMethodDecorator({
  decorator: unary({ configs: { name: 'BaseRPC' } }),
  target: RegistryBaseRPCController.prototype,
  methodName: 'baseRPC',
});

applyMethodDecorator({
  decorator: unary({ configs: { name: 'ChildRPC' } }),
  target: RegistryChildRPCController.prototype,
  methodName: 'childRPC',
});

// --- Model / repository / datasource metadata ------------------------------------------------

class RegistryDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

class RegistryEmptyDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

@model({ type: 'entity', settings: { properties: { hidden: ['secret'] } } })
class RegistryAccount extends BasePostgresEntity<typeof RegistryAccount.schema> {
  static override schema = pgTable('registry_account', {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }),
    secret: varchar('secret', { length: 255 }),
  });
}

@repository({ model: RegistryAccount, dataSource: RegistryDataSource })
class RegistryAccountRepository {}

@controller({ path: '/registry-accounts', transport: ControllerTransports.REST })
class RegistryAccountController {}

// ---------------------------------------------------------------------------------------------

describe('MetadataRegistry - routes', () => {
  test('rest.routes preserves registration order', () => {
    const routes = registry.controllers.rest.routes({ target: RegistryFirstController.prototype });
    const paths = Array.from(routes?.values() ?? []).map((route) => {
      return route.path;
    });

    expect(paths).toEqual(['/base', '/first']);
  });

  test('a subclass route does NOT leak back onto its base class', () => {
    const baseRoutes = registry.controllers.rest.routes({
      target: RegistryBaseController.prototype,
    });

    expect(Array.from(baseRoutes?.keys() ?? [])).toEqual(['baseRoute']);
  });

  test('sibling subclasses do NOT see each other routes', () => {
    const firstRoutes = registry.controllers.rest.routes({
      target: RegistryFirstController.prototype,
    });
    const secondRoutes = registry.controllers.rest.routes({
      target: RegistrySecondController.prototype,
    });

    expect(Array.from(firstRoutes?.keys() ?? [])).toEqual(['baseRoute', 'firstRoute']);
    expect(Array.from(secondRoutes?.keys() ?? [])).toEqual(['baseRoute', 'secondRoute']);
  });

  test('a subclass rpc does NOT leak back onto its base class', () => {
    const baseRPCs = registry.controllers.grpc.rpcs({
      target: RegistryBaseRPCController.prototype,
    });
    const childRPCs = registry.controllers.grpc.rpcs({
      target: RegistryChildRPCController.prototype,
    });

    expect(Array.from(baseRPCs?.keys() ?? [])).toEqual(['baseRPC']);
    expect(Array.from(childRPCs?.keys() ?? [])).toEqual(['baseRPC', 'childRPC']);
  });

  test('re-registering the same method overwrites instead of accumulating', () => {
    class ReRegisteredController {
      route() {}
    }

    applyMethodDecorator({
      decorator: get({ configs: { path: '/v1', responses: okResponse } }),
      target: ReRegisteredController.prototype,
      methodName: 'route',
    });
    applyMethodDecorator({
      decorator: get({ configs: { path: '/v2', responses: okResponse } }),
      target: ReRegisteredController.prototype,
      methodName: 'route',
    });

    const routes = registry.controllers.rest.routes({ target: ReRegisteredController.prototype });
    expect(routes?.size).toBe(1);
    expect(routes?.get('route')?.path).toBe('/v2');
  });

  test('rest.has and rest.route round-trip a registered route', () => {
    expect(registry.controllers.rest.has({ target: RegistryFirstController.prototype })).toBe(true);
    expect(
      registry.controllers.rest.route({
        target: RegistryFirstController.prototype,
        methodName: 'firstRoute',
      })?.path,
    ).toBe('/first');
    expect(registry.controllers.rest.has({ target: RegistryAccountController.prototype })).toBe(
      false,
    );
  });
});

describe('MetadataRegistry - controller metadata', () => {
  test('controllers.setMetadata round-trips path + transport', () => {
    const metadata = registry.controllers.rest.metadata({ target: RegistryAccountController });

    expect(metadata?.path).toBe('/registry-accounts');
    expect(registry.controllers.rest.metadata({ target: RegistryAccountController })).toBeDefined();
    expect(
      registry.controllers.grpc.metadata({ target: RegistryAccountController }),
    ).toBeUndefined();
  });
});

describe('MetadataRegistry - models, repositories, schema', () => {
  test('the model registry keys the entry by class name (no @model tableName / TABLE_NAME) and keeps its settings', () => {
    const entry = registry.models.get({ name: RegistryAccount.name });

    expect(entry).toBeDefined();
    expect(entry?.metadata.settings?.properties?.hidden).toEqual(['secret']);
    expect(registry.models.get({ name: 'registry_account' })).toBeUndefined();
  });

  test('models.register twice for the same class does not duplicate the entry', () => {
    const before = registry.models.list().size;

    model({ type: 'entity', settings: { properties: { hidden: ['secret'] } } })(RegistryAccount);

    expect(registry.models.list().size).toBe(before);
  });

  test('@repository registers the binding and maps the model onto its datasource', () => {
    const binding = registry.repositories.binding({ name: RegistryAccountRepository.name });

    expect(binding?.model).toBe(RegistryAccount);
    expect(binding?.dataSource).toBe(RegistryDataSource);
    expect(registry.datasources.has({ dataSource: RegistryDataSource })).toBe(true);
  });

  test('datasources.schema assembles the datasource models keyed by registry name', () => {
    const built = registry.datasources.schema({ dataSource: RegistryDataSource });

    expect(built.schema[RegistryAccount.name]).toBe(RegistryAccount.schema);
  });

  test('datasources.schema on a datasource with zero models returns empty schema + relations', () => {
    const built = registry.datasources.schema({ dataSource: RegistryEmptyDataSource });

    expect(built).toEqual({ schema: {}, relations: {} });
    expect(registry.datasources.has({ dataSource: RegistryEmptyDataSource })).toBe(false);
    expect(registry.datasources.models({ dataSource: RegistryEmptyDataSource })).toEqual([]);
  });
});
