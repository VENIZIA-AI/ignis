import { ControllerTransports } from '@/base/controllers/common/constants';
import type { IAuthRouteConfig } from '@/base/controllers/common/types';
import { MetadataRegistry } from '@/helpers/inversion';
import { GRPC } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

const { controllers } = MetadataRegistry.getInstance();

const route = (path: string): IAuthRouteConfig => ({ path, method: 'get', responses: {} });

describe('MetadataRegistry.controllers', () => {
  test('metadata is stored on the class and read along the prototype chain', () => {
    class Parent {}
    class Child extends Parent {}
    controllers.setMetadata({ target: Parent, metadata: { path: '/parent' } });

    expect(controllers.metadata({ target: Parent })).toEqual({ path: '/parent' });
    expect(controllers.metadata({ target: Child })).toEqual({ path: '/parent' });
    expect(controllers.metadata({ target: class Bare {} })).toBeUndefined();
  });

  test('setMetadata merges over what the class already reads, parent included', () => {
    class Parent {}
    class Child extends Parent {}
    controllers.setMetadata({ target: Parent, metadata: { path: '/parent', tags: ['a'] } });
    controllers.setMetadata({ target: Child, metadata: { path: '/child' } });

    expect(controllers.metadata({ target: Child })).toEqual({ path: '/child', tags: ['a'] });
    expect(controllers.metadata({ target: Parent })).toEqual({ path: '/parent', tags: ['a'] });
  });

  test('rest.metadata answers for a REST or transport-less controller, not for a gRPC one', () => {
    class Plain {}
    class Explicit {}
    class Remote {}
    controllers.setMetadata({ target: Plain, metadata: { path: '/plain' } });
    controllers.setMetadata({
      target: Explicit,
      metadata: { path: '/explicit', transport: ControllerTransports.REST },
    });
    controllers.setMetadata({
      target: Remote,
      metadata: { path: '/remote', transport: ControllerTransports.GRPC, service: {} },
    });

    expect(controllers.rest.metadata({ target: Plain })?.path).toBe('/plain');
    expect(controllers.rest.metadata({ target: Explicit })?.path).toBe('/explicit');
    expect(controllers.rest.metadata({ target: Remote })).toBeUndefined();
    expect(controllers.rest.metadata({ target: class Bare {} })).toBeUndefined();
  });

  test('grpc.metadata answers only for a gRPC controller', () => {
    class Plain {}
    class Remote {}
    controllers.setMetadata({ target: Plain, metadata: { path: '/plain' } });
    controllers.setMetadata({
      target: Remote,
      metadata: { path: '/remote', transport: ControllerTransports.GRPC, service: {} },
    });

    expect(controllers.grpc.metadata({ target: Remote })?.path).toBe('/remote');
    expect(controllers.grpc.metadata({ target: Plain })).toBeUndefined();
    expect(controllers.grpc.metadata({ target: class Bare {} })).toBeUndefined();
  });

  test('routes keep registration order, base first, and one route is found by method name', () => {
    class Base {}
    class Sub extends Base {}
    controllers.rest.addRoute({ target: Base.prototype, methodName: 'one', configs: route('/1') });
    controllers.rest.addRoute({ target: Sub.prototype, methodName: 'two', configs: route('/2') });

    expect([...(controllers.rest.routes({ target: Sub.prototype })?.keys() ?? [])]).toEqual([
      'one',
      'two',
    ]);
    expect(controllers.rest.route({ target: Sub.prototype, methodName: 'two' })?.path).toBe('/2');
    expect(controllers.rest.route({ target: Sub.prototype, methodName: 'none' })).toBeUndefined();
    expect(controllers.rest.routes({ target: class Bare {} })).toBeUndefined();
  });

  test('a subclass route does not leak onto its base or its siblings', () => {
    class Base {}
    class First extends Base {}
    class Second extends Base {}
    controllers.rest.addRoute({ target: Base.prototype, methodName: 'base', configs: route('/b') });
    controllers.rest.addRoute({
      target: First.prototype,
      methodName: 'first',
      configs: route('/f'),
    });
    controllers.rest.addRoute({
      target: Second.prototype,
      methodName: 'second',
      configs: route('/s'),
    });

    expect([...(controllers.rest.routes({ target: Base.prototype })?.keys() ?? [])]).toEqual([
      'base',
    ]);
    expect([...(controllers.rest.routes({ target: First.prototype })?.keys() ?? [])]).toEqual([
      'base',
      'first',
    ]);
    expect([...(controllers.rest.routes({ target: Second.prototype })?.keys() ?? [])]).toEqual([
      'base',
      'second',
    ]);
  });

  test('a route added again under one method name replaces the first', () => {
    class Same {}
    controllers.rest.addRoute({ target: Same.prototype, methodName: 'm', configs: route('/old') });
    controllers.rest.addRoute({ target: Same.prototype, methodName: 'm', configs: route('/new') });

    expect(controllers.rest.routes({ target: Same.prototype })?.size).toBe(1);
    expect(controllers.rest.route({ target: Same.prototype, methodName: 'm' })?.path).toBe('/new');
  });

  test('rest.has says whether any route is stored', () => {
    class With {}
    class Without {}
    controllers.rest.addRoute({ target: With.prototype, methodName: 'm', configs: route('/m') });

    expect(controllers.rest.has({ target: With.prototype })).toBe(true);
    expect(controllers.rest.has({ target: Without.prototype })).toBe(false);
  });

  test('rpcs follow the same rules: order, lookup, no leak, replace, has', () => {
    class Base {}
    class First extends Base {}
    class Second extends Base {}
    const unary = { name: 'Base', method: GRPC.Methods.UNARY };
    controllers.grpc.addRpc({ target: Base.prototype, methodName: 'base', configs: unary });
    controllers.grpc.addRpc({
      target: First.prototype,
      methodName: 'first',
      configs: { name: 'First', method: GRPC.Methods.UNARY },
    });
    controllers.grpc.addRpc({
      target: Second.prototype,
      methodName: 'second',
      configs: { name: 'Second', method: GRPC.Methods.UNARY },
    });
    controllers.grpc.addRpc({
      target: Second.prototype,
      methodName: 'second',
      configs: { name: 'Again', method: GRPC.Methods.UNARY },
    });

    expect([...(controllers.grpc.rpcs({ target: Base.prototype })?.keys() ?? [])]).toEqual([
      'base',
    ]);
    expect([...(controllers.grpc.rpcs({ target: First.prototype })?.keys() ?? [])]).toEqual([
      'base',
      'first',
    ]);
    expect(controllers.grpc.rpcs({ target: Second.prototype })?.size).toBe(2);
    expect(controllers.grpc.rpc({ target: Second.prototype, methodName: 'second' })?.name).toBe(
      'Again',
    );
    expect(controllers.grpc.rpc({ target: Base.prototype, methodName: 'first' })).toBeUndefined();
    expect(controllers.grpc.has({ target: Base.prototype })).toBe(true);
    expect(controllers.grpc.has({ target: class Bare {}.prototype })).toBe(false);
    expect(controllers.grpc.rpcs({ target: class Bare {} })).toBeUndefined();
  });

  test('a subclass that re-registers an inherited method name changes only its own copy', () => {
    class Base {}
    class Sub extends Base {}
    controllers.rest.addRoute({ target: Base.prototype, methodName: 'a', configs: route('/a') });
    controllers.rest.addRoute({ target: Base.prototype, methodName: 'b', configs: route('/b') });
    controllers.rest.addRoute({ target: Sub.prototype, methodName: 'a', configs: route('/a-sub') });

    expect([...(controllers.rest.routes({ target: Sub.prototype })?.keys() ?? [])]).toEqual([
      'a',
      'b',
    ]);
    expect(controllers.rest.route({ target: Sub.prototype, methodName: 'a' })?.path).toBe('/a-sub');
    expect(controllers.rest.route({ target: Base.prototype, methodName: 'a' })?.path).toBe('/a');
  });

  test('two setMetadata calls on one class merge, the later value winning', () => {
    class Twice {}
    controllers.setMetadata({ target: Twice, metadata: { path: '/one', tags: ['x'] } });
    controllers.setMetadata({ target: Twice, metadata: { path: '/two', description: 'd' } });

    expect(controllers.metadata({ target: Twice })).toEqual({
      path: '/two',
      tags: ['x'],
      description: 'd',
    });
  });

  test('the flat members answer from the same stores until they are removed', () => {
    const registry = MetadataRegistry.getInstance();
    class Flat {}
    registry.setControllerMetadata({ target: Flat, metadata: { path: '/flat' } });
    registry.addRoute({ target: Flat.prototype, methodName: 'r', configs: route('/r') });
    registry.addRpc({
      target: Flat.prototype,
      methodName: 'p',
      configs: { name: 'P', method: GRPC.Methods.UNARY },
    });

    expect(registry.getControllerMetadata({ target: Flat })).toBe(
      controllers.metadata({ target: Flat }),
    );
    expect(registry.getRestControllerMetadata({ target: Flat })).toBe(
      controllers.rest.metadata({ target: Flat }),
    );
    expect(registry.getGrpcControllerMetadata({ target: Flat })).toBeUndefined();
    expect(registry.getRoutes({ target: Flat.prototype })).toBe(
      controllers.rest.routes({ target: Flat.prototype }),
    );
    expect(registry.getRoute({ target: Flat.prototype, methodName: 'r' })).toBe(
      controllers.rest.route({ target: Flat.prototype, methodName: 'r' }),
    );
    expect(registry.hasRoutes({ target: Flat.prototype })).toBe(true);
    expect(registry.getRpcs({ target: Flat.prototype })).toBe(
      controllers.grpc.rpcs({ target: Flat.prototype }),
    );
    expect(registry.getRpc({ target: Flat.prototype, methodName: 'p' })).toBe(
      controllers.grpc.rpc({ target: Flat.prototype, methodName: 'p' }),
    );
    expect(registry.hasRpcs({ target: Flat.prototype })).toBe(true);
  });

  test('the flat members answer empty for a class with nothing stored', () => {
    const registry = MetadataRegistry.getInstance();
    class Bare {}
    class Remote {}
    controllers.setMetadata({
      target: Remote,
      metadata: { path: '/remote', transport: ControllerTransports.GRPC, service: {} },
    });

    expect(registry.getControllerMetadata({ target: Bare })).toBeUndefined();
    expect(registry.getRoutes({ target: Bare.prototype })).toBeUndefined();
    expect(registry.getRoute({ target: Bare.prototype, methodName: 'x' })).toBeUndefined();
    expect(registry.hasRoutes({ target: Bare.prototype })).toBe(false);
    expect(registry.getRpcs({ target: Bare.prototype })).toBeUndefined();
    expect(registry.getRpc({ target: Bare.prototype, methodName: 'x' })).toBeUndefined();
    expect(registry.hasRpcs({ target: Bare.prototype })).toBe(false);
    expect(registry.getRestControllerMetadata({ target: Remote })).toBeUndefined();
    expect(registry.getGrpcControllerMetadata({ target: Remote })?.path).toBe('/remote');
  });
});
