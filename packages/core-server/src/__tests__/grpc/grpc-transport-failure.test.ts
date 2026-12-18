import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import * as connect from '@connectrpc/connect';
import * as protocol from '@connectrpc/connect/protocol';
import { fileDesc, serviceDesc } from '@bufbuild/protobuf/codegenv2';
import { GRPC } from '@venizia/ignis-helpers/common';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { AppErrorMiddleware } from '#src/middlewares/app-error/app-error.middleware';
import { BaseGRPCController } from '#src/controllers/grpc/base';
import { GRPCRequestAdapter } from '#src/controllers/grpc/adapter';

/** `greeter.v1.GreeterService` with one unary method, `SayHello`: the descriptor `protoc-gen-es` writes. */
const GreeterService = serviceDesc(
  fileDesc(
    'Cg1ncmVldGVyLnByb3RvEgpncmVldGVyLnYxIh8KD1NheUhlbGxvUmVxdWVzdBIMCgRuYW1lGAEgASgJIiMKEFNheUhlbGxvUmVzcG9uc2USDwoHbWVzc2FnZRgBIAEoCTJXCg5HcmVldGVyU2VydmljZRJFCghTYXlIZWxsbxIbLmdyZWV0ZXIudjEuU2F5SGVsbG9SZXF1ZXN0GhwuZ3JlZXRlci52MS5TYXlIZWxsb1Jlc3BvbnNlYgZwcm90bzM',
  ),
  0,
);

/** A call whose ConnectRPC transport throws before the RPC handler runs: the application's error handler answers it. */
const call = async (opts: { env: string }) => {
  class GreeterController extends BaseGRPCController {
    override binding() {
      this.defineRoute({
        configs: { name: 'sayHello', method: GRPC.Methods.UNARY },
        handler: () => {
          return {};
        },
      });
    }
  }

  const controller = new GreeterController({ scope: 'GreeterController', path: '/grpc' });
  controller.service = GreeterService;
  await controller.configure();

  const adapter = await GRPCRequestAdapter.build({
    controller,
    module: {
      connect,
      protocol: {
        ...protocol,
        universalServerRequestFromFetch: () => {
          throw new Error('socket detail');
        },
      },
    },
  });
  const application = new Hono();
  application.onError(new AppErrorMiddleware().value());
  application.use(requestId());
  application.route('/grpc', adapter.router);

  const response = await application.request(
    '/grpc/greeter.v1.GreeterService/SayHello',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    { NODE_ENV: opts.env },
  );
  const body = await response.json();

  return { status: response.status, body };
};

describe('a failing gRPC transport', () => {
  for (const env of ['production', 'staging']) {
    test(`answers the generic message in ${env}`, async () => {
      const result = await call({ env });

      expect(result.status).toBe(500);
      expect(result.body).toHaveProperty('message', 'Internal Server Error');
    });
  }

  test('answers the thrown message in development', async () => {
    const result = await call({ env: 'development' });

    expect(result.body).toHaveProperty('message', 'socket detail');
  });
});
