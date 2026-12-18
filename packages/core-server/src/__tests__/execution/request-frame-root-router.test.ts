import { RequestFrameMiddleware } from '#src/execution/index';
import { useRequestContext } from '#src/metadata/request-context';
import { BaseApplication, BaseRESTController, controller } from '#src/index';
import { ExecutionTestHarness } from '#src/testing/index';
import { Execution, ExecutionModes, type IExecutionFrame } from '@venizia/ignis-helpers/core';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Hono } from 'hono';

/** A request has a frame of its own through the root router, as through the server. */
const read = (frame: IExecutionFrame | undefined) => {
  const tenant: unknown = Reflect.get(frame?.values ?? {}, 'frameTenant');

  return { mode: frame?.mode, tenant: typeof tenant === 'string' ? tenant : undefined };
};

@controller({ path: '/frames' })
class FrameController extends BaseRESTController {
  constructor() {
    super({ scope: FrameController.name });
  }

  override binding() {
    this.defineRoute({
      configs: { method: 'get', path: '/', responses: {} },
      handler: (context) => {
        const isOwnRequest = useRequestContext() === context;

        return context.json({ ...read(Execution.current()), isOwnRequest });
      },
    });
  }
}

class FrameApplication extends BaseApplication {
  override getAppInfo() {
    return { name: 'frames', version: '1.0.0', description: 'frames' };
  }

  staticConfigure() {}

  preConfigure() {
    this.controller(FrameController);
  }

  postConfigure() {}

  setupMiddlewares() {
    this.getServer().use((context, next) => {
      const tenant = context.req.header('x-tenant');

      if (!tenant) {
        return next();
      }

      return Execution.run({
        mode: ExecutionModes.SCOPED,
        values: Object.fromEntries([['frameTenant', tenant]]),
        task: next,
      });
    });
  }
}

const buildApplication = () => {
  return new FrameApplication({
    scope: FrameApplication.name,
    config: { host: '127.0.0.1', port: 0, path: { base: '/api', isStrict: true } },
  });
};

/** Inside a system frame, so a request that took the frame around it would show it. */
const asCaller = async (call: () => Response | Promise<Response>) => {
  const response = await Execution.run({
    mode: ExecutionModes.SYSTEM,
    reason: 'frame test caller',
    task: call,
  });
  const body: unknown = await response.json();

  return body;
};

const OWN_FRAME = { mode: ExecutionModes.SCOPED, isOwnRequest: true };

describe('the root router of a booted application', () => {
  test('runs each request in a scoped frame of its own', async () => {
    const application = buildApplication();
    application.init();
    await application.initialize();

    const body = await asCaller(() => {
      return application.getRootRouter().request('/frames');
    });

    expect(body).toEqual(OWN_FRAME);
  });
});

describe('a started application', () => {
  const application = buildApplication();

  beforeAll(async () => {
    application.init();
    await application.start();
  });

  afterAll(async () => {
    await application.stop();
  });

  test('frames a request sent to the root router', async () => {
    const body = await asCaller(() => {
      return application.getRootRouter().request('/frames');
    });

    expect(body).toEqual(OWN_FRAME);
  });

  test('frames a request sent through the server', async () => {
    const body = await asCaller(() => {
      return fetch(`http://${application.getServerAddress()}/api/frames`);
    });

    expect(body).toEqual(OWN_FRAME);
  });

  test('keeps the values a server middleware set around the rest of the request', async () => {
    const body = await asCaller(() => {
      return fetch(`http://${application.getServerAddress()}/api/frames`, {
        headers: { 'x-tenant': 't-1' },
      });
    });

    expect(body).toEqual({ ...OWN_FRAME, tenant: 't-1' });
  });
});

describe('a second RequestFrameMiddleware', () => {
  test('keeps the frame of the first', async () => {
    ExecutionTestHarness.install();
    const frames: Array<IExecutionFrame | undefined> = [];
    const app = new Hono();
    app.use(RequestFrameMiddleware.create());
    app.use((_context, next) => {
      frames.push(Execution.current());

      return next();
    });
    app.use(RequestFrameMiddleware.create());
    app.get('/frame', (context) => {
      frames.push(Execution.current());

      return context.text('ok');
    });

    await app.request('/frame');

    expect(frames[0]).toBeDefined();
    expect(frames[1]).toBe(frames[0]);
  });
});
