import 'reflect-metadata';
import { GRPC } from '@venizia/ignis-helpers/common';
import { MetadataRegistry } from '@venizia/ignis-kernel';
import type { IRPCMetadata } from '@venizia/ignis-kernel';
import { beforeEach, describe, expect, test } from 'bun:test';

describe('MetadataRegistry.controllers.grpc', () => {
  const registry = MetadataRegistry.getInstance();

  beforeEach(() => {
    registry.clearAll();
  });

  describe('addRPC / rpc', () => {
    test('should store unary RPC metadata', () => {
      class Ctrl1 {}
      const configs: IRPCMetadata = {
        name: 'sayHello',
        method: GRPC.Methods.UNARY,
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl1.prototype,
        methodName: 'sayHello',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl1.prototype,
        methodName: 'sayHello',
      });

      expect(result).toBeDefined();
      expect(result!.name).toBe('sayHello');
      expect(result!.method).toBe('unary');
    });

    test('should store streaming RPC metadata', () => {
      class Ctrl2 {}
      const configs: IRPCMetadata = {
        name: 'streamMessages',
        method: GRPC.Methods.SERVER_STREAMING,
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl2.prototype,
        methodName: 'streamMessages',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl2.prototype,
        methodName: 'streamMessages',
      });

      expect(result).toBeDefined();
      expect(result!.method).toBe('server_streaming');
    });

    test('should store RPC metadata with authenticate config', () => {
      class Ctrl3 {}
      const configs: IRPCMetadata = {
        name: 'secureMethod',
        method: GRPC.Methods.UNARY,
        authenticate: { strategies: ['jwt'], mode: 'any' },
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl3.prototype,
        methodName: 'secureMethod',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl3.prototype,
        methodName: 'secureMethod',
      });

      expect(result).toBeDefined();
      expect(result!.authenticate?.strategies).toEqual(['jwt']);
      expect(result!.authenticate?.mode).toBe('any');
    });

    test('should store RPC metadata with authorize config', () => {
      class Ctrl4 {}
      const configs: IRPCMetadata = {
        name: 'authorizedMethod',
        method: GRPC.Methods.UNARY,
        authorize: { action: 'read', resource: 'users' },
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl4.prototype,
        methodName: 'authorizedMethod',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl4.prototype,
        methodName: 'authorizedMethod',
      });

      expect(result).toBeDefined();
      expect(result!.authorize).toEqual({ action: 'read', resource: 'users' });
    });

    test('should store RPC metadata with authorize array config', () => {
      class Ctrl5 {}
      const configs: IRPCMetadata = {
        name: 'multiAuthMethod',
        method: GRPC.Methods.UNARY,
        authorize: [
          { action: 'read', resource: 'users' },
          { action: 'list', resource: 'users' },
        ],
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl5.prototype,
        methodName: 'multiAuthMethod',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl5.prototype,
        methodName: 'multiAuthMethod',
      });

      expect(result).toBeDefined();
      expect(Array.isArray(result!.authorize)).toBe(true);

      if (Array.isArray(result!.authorize)) {
        expect(result!.authorize.length).toBe(2);
      }
    });

    test('should store RPC metadata with both authenticate and authorize', () => {
      class Ctrl6 {}
      const configs: IRPCMetadata = {
        name: 'fullySecuredMethod',
        method: GRPC.Methods.UNARY,
        authenticate: { strategies: ['jwt', 'basic'], mode: 'all' },
        authorize: { action: 'write', resource: 'orders', allowedRoles: ['admin'] },
      };

      registry.controllers.grpc.addRPC({
        target: Ctrl6.prototype,
        methodName: 'fullySecuredMethod',
        configs,
      });

      const result = registry.controllers.grpc.rpc({
        target: Ctrl6.prototype,
        methodName: 'fullySecuredMethod',
      });

      expect(result).toBeDefined();
      expect(result!.authenticate?.strategies).toEqual(['jwt', 'basic']);
      expect(result!.authenticate?.mode).toBe('all');
      expect(result!.authorize).toEqual({
        action: 'write',
        resource: 'orders',
        allowedRoles: ['admin'],
      });
    });
  });

  describe('controllers.grpc.rpcs', () => {
    test('should return all RPCs for a controller', () => {
      class MultiRPCCtrl {}

      registry.controllers.grpc.addRPC({
        target: MultiRPCCtrl.prototype,
        methodName: 'method1',
        configs: { name: 'Method1', method: GRPC.Methods.UNARY },
      });

      registry.controllers.grpc.addRPC({
        target: MultiRPCCtrl.prototype,
        methodName: 'method2',
        configs: { name: 'Method2', method: GRPC.Methods.SERVER_STREAMING },
      });

      const rpcs = registry.controllers.grpc.rpcs({ target: MultiRPCCtrl.prototype });

      expect(rpcs).toBeDefined();
      expect(rpcs!.size).toBe(2);
      expect(rpcs!.has('method1')).toBe(true);
      expect(rpcs!.has('method2')).toBe(true);
    });

    test('should return undefined for class with no RPCs', () => {
      class EmptyController {}
      const rpcs = registry.controllers.grpc.rpcs({ target: EmptyController.prototype });
      expect(rpcs).toBeUndefined();
    });
  });

  describe('controllers.grpc.has', () => {
    test('should return true when RPCs exist', () => {
      class HasRPCsCtrl {}
      registry.controllers.grpc.addRPC({
        target: HasRPCsCtrl.prototype,
        methodName: 'someMethod',
        configs: { name: 'SomeMethod', method: GRPC.Methods.UNARY },
      });

      expect(registry.controllers.grpc.has({ target: HasRPCsCtrl.prototype })).toBe(true);
    });

    test('should return false when no RPCs exist', () => {
      class NoRPCsCtrl {}
      expect(registry.controllers.grpc.has({ target: NoRPCsCtrl.prototype })).toBe(false);
    });
  });
});
