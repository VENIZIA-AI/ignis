import { ControllerTransports } from '#src/controllers/common/constants';
import type { IAuthRouteConfig } from '#src/controllers/common/types/index';
import { MetadataRegistry } from '#src/helpers/inversion/index';
import type { TControllerMetadata } from '#src/helpers/inversion/index';
import { GRPC } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

const { controllers } = MetadataRegistry.getInstance();

const route = (path: string): IAuthRouteConfig => {
  return { path, method: 'get', responses: {} };
};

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

  test('an IPC controller keeps its contract, has no path and is neither a REST nor a gRPC controller', () => {
    class Panel {}
    const contract = { open: 'open' };
    controllers.setMetadata({
      target: Panel,
      metadata: { transport: ControllerTransports.IPC, contract },
    });

    expect(controllers.metadata({ target: Panel })).toEqual({
      transport: ControllerTransports.IPC,
      contract,
    });
    expect(controllers.rest.metadata({ target: Panel })).toBeUndefined();
    expect(controllers.grpc.metadata({ target: Panel })).toBeUndefined();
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
    controllers.grpc.addRPC({ target: Base.prototype, methodName: 'base', configs: unary });
    controllers.grpc.addRPC({
      target: First.prototype,
      methodName: 'first',
      configs: { name: 'First', method: GRPC.Methods.UNARY },
    });
    controllers.grpc.addRPC({
      target: Second.prototype,
      methodName: 'second',
      configs: { name: 'Second', method: GRPC.Methods.UNARY },
    });
    controllers.grpc.addRPC({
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
});

describe('TControllerMetadata', () => {
  test('path is read after narrowing on transport, because an IPC controller has none', () => {
    const readPath = (metadata: TControllerMetadata): string | undefined => {
      // @ts-expect-error an IPC member has no path
      const unnarrowed: string = metadata.path;

      if (metadata.transport === ControllerTransports.IPC) {
        return undefined;
      }

      return metadata.path ?? unnarrowed;
    };

    expect(readPath({ path: '/a' })).toBe('/a');
    expect(readPath({ path: '/b', transport: ControllerTransports.GRPC, service: {} })).toBe('/b');
    expect(readPath({ transport: ControllerTransports.IPC, contract: {} })).toBeUndefined();
  });
});
