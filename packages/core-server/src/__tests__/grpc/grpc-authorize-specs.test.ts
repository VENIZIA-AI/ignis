import 'reflect-metadata';
import { BaseGRPCController } from '#src/controllers/grpc/base';
import { GRPC } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

class ProbeController extends BaseGRPCController {
  override binding() {}
}

describe('a gRPC method whose authorize names no spec', () => {
  test('[] is refused at boot', () => {
    const controller = new ProbeController({ scope: 'ProbeController', path: '/grpc' });

    expect(() => {
      return controller.buildRPCMiddlewares({
        configs: { name: 'sayHello', method: GRPC.Methods.UNARY, authorize: [] },
      });
    }).toThrow('[ProbeController] RPC "sayHello": authorize names no spec');
  });
});
