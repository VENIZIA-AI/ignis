import 'reflect-metadata';
import { beforeEach, describe, expect, test } from 'bun:test';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { BaseRESTController, controller, OpenAPIResponse } from '@venizia/ignis-kernel';
import { getError } from '@venizia/ignis-helpers/core';
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from '@hono/zod-openapi';
import type { IWorkerMessageScope } from '#src/applications/worker';
import { WorkerApplication } from '#src/applications/worker';
import { BFFEnvelope } from '#src/envelope/encode';
import type {
  IBFFErrorEnvelope,
  IBFFRequestEnvelope,
  IBFFResponseEnvelope,
} from '#src/envelope/common/index';

/** Counts how many times the route handler actually ran, which is what a duplicate listener costs: a POST inserting two rows. */
let helloHandlerRunCount = 0;

@controller({ path: '/hello' })
class HelloController extends BaseRESTController {
  constructor() {
    super({ scope: HelloController.name, path: '/hello' });
  }

  override binding() {
    this.defineRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/',
        responses: OpenAPIResponse.json({
          description: 'Greeting',
          schema: z.object({ message: z.string() }),
        }),
      },
      handler: (context) => {
        helloHandlerRunCount += 1;

        return context.json({ message: 'hello from the worker' }, 200);
      },
    });
  }
}

/**
 * A dedicated worker's global scope, not a `MessagePort`: its message queue is enabled when the
 * module script is EVALUATED, so an envelope is dispatched to whatever listeners exist at that
 * instant and is simply lost when there are none. A `MessagePort` buffers until `start()` instead,
 * and Bun auto-starts one - so no `MessageChannel` test can reproduce a dropped boot-time request.
 */
class FakeWorkerScope implements IWorkerMessageScope {
  readonly posted: unknown[] = [];
  private readonly listeners = new Set<(event: MessageEvent) => void>();

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  addEventListener(_type: 'message', listener: (event: MessageEvent) => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: 'message', listener: (event: MessageEvent) => void): void {
    this.listeners.delete(listener);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  dispatch(envelope: unknown): void {
    const listenersList = [...this.listeners];

    for (const listener of listenersList) {
      listener({ data: envelope } as MessageEvent);
    }
  }
}

const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => {
    return setTimeout(resolve, ms);
  });
};

/** Polls instead of racing a fixed delay: a passing run costs one tick, a failing one still ends. */
const waitFor = async (opts: { condition: () => boolean; timeoutMs: number }): Promise<boolean> => {
  const { condition, timeoutMs } = opts;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (condition()) {
      return true;
    }

    await sleep(5);
  }

  return condition();
};

class TestWorkerApplication extends WorkerApplication {
  getAppInfo(): IApplicationInfo {
    return {
      name: 'core-worker-worker-application-test',
      version: '0.0.0',
      description: 'Proves WorkerApplication.listen() round-trips a real MessagePort',
    };
  }

  preConfigure() {}
  postConfigure() {}
  staticConfigure() {}
  setupMiddlewares() {}

  override async initialize(): Promise<void> {
    this.controller(HelloController);
    await this.registerControllers();
  }
}

const buildConfigs = (): IApplicationConfigs => {
  return {
    host: '127.0.0.1',
    port: 0,
    path: { base: '/', isStrict: false },
  };
};

describe('WorkerApplication.listen()', () => {
  test('a real MessagePort round-trips a request through app.fetch() and posts a response back', async () => {
    const app = new TestWorkerApplication({
      scope: 'TestWorkerApplication',
      config: buildConfigs(),
    });

    // A real `MessageChannel`/`MessagePort`, not a hand-rolled fake: what this covers is that
    // `listen()` accepts a genuine port and round-trips a request through it, against the real
    // event and transfer semantics a fake would let us assume. It does NOT prove the `start()` call
    // - Bun auto-starts a port on `addEventListener`, so the test still passes with that call
    // deleted, and nothing here can falsify it under this runtime.
    const { port1, port2 } = new MessageChannel();

    await app.listen({ scope: port1 });

    const received = new Promise<IBFFResponseEnvelope>((resolve) => {
      // Left uninferred deliberately: `MessagePort`'s own `addEventListener` overloads resolve to a
      // slightly different `MessageEvent` type than the ambient global one, and an explicit
      // annotation here forces a mismatch between the two that inference alone avoids.
      port2.addEventListener('message', (event) => {
        resolve(event.data as IBFFResponseEnvelope);
      });
      port2.start();
    });

    const request = new Request('http://ignis.internal/hello');
    const envelope: IBFFRequestEnvelope = await BFFEnvelope.encodeRequest({
      request,
      id: 'worker-app-1',
    });
    port2.postMessage(envelope);

    const response = await received;

    expect(response.id).toBe('worker-app-1');
    expect(response.status).toBe(200);

    const body = JSON.parse(new TextDecoder().decode(response.body));
    expect(body).toEqual({ message: 'hello from the worker' });
  });
});

/** Boots as slowly as a real one does - `examples/browser-bff` spends ~350ms starting PGlite before `initialize()` resolves. */
class SlowBootWorkerApplication extends TestWorkerApplication {
  override async initialize(): Promise<void> {
    await sleep(50);
    await super.initialize();
  }
}

const buildRequestEnvelope = async (opts: { id: string }): Promise<IBFFRequestEnvelope> => {
  return BFFEnvelope.encodeRequest({
    request: new Request('http://ignis.internal/hello'),
    id: opts.id,
  });
};

describe('WorkerApplication.listen() - the boot window', () => {
  beforeEach(() => {
    helloHandlerRunCount = 0;
  });

  test('a request posted while initialize() is still booting is answered, not dropped', async () => {
    const app = new SlowBootWorkerApplication({
      scope: 'SlowBootWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();
    const envelope = await buildRequestEnvelope({ id: 'boot-window-1' });

    // Deliberately not awaited: this is the window a UI's first request lands in, and the reason
    // `examples/browser-bff` hand-rolls a ready handshake and calls it a FRAMEWORK GAP.
    const listening = app.listen({ scope });
    scope.dispatch(envelope);

    await listening;

    const result = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result).toBe(true);

    const response = scope.posted[0] as IBFFResponseEnvelope;
    expect(response.id).toBe('boot-window-1');
    expect(response.status).toBe(200);
    expect(JSON.parse(new TextDecoder().decode(response.body))).toEqual({
      message: 'hello from the worker',
    });
  });

  test('every request from the boot window is answered, not just the first', async () => {
    const app = new SlowBootWorkerApplication({
      scope: 'SlowBootWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();
    const envelopes = await Promise.all([
      buildRequestEnvelope({ id: 'boot-window-a' }),
      buildRequestEnvelope({ id: 'boot-window-b' }),
      buildRequestEnvelope({ id: 'boot-window-c' }),
    ]);

    const listening = app.listen({ scope });

    for (const envelope of envelopes) {
      scope.dispatch(envelope);
    }

    await listening;

    const result = await waitFor({
      condition: () => {
        return scope.posted.length === 3;
      },
      timeoutMs: 500,
    });
    expect(result).toBe(true);

    const answeredIds = (scope.posted as IBFFResponseEnvelope[]).map((response) => {
      return response.id;
    });
    expect(answeredIds).toEqual(['boot-window-a', 'boot-window-b', 'boot-window-c']);
    expect(helloHandlerRunCount).toBe(3);
  });

  test('a request that arrives after a failed boot is answered with an error envelope', async () => {
    class FailingBootWorkerApplication extends TestWorkerApplication {
      override async initialize(): Promise<void> {
        await sleep(10);
        throw getError({ message: 'deliberate boot failure' });
      }
    }

    const app = new FailingBootWorkerApplication({
      scope: 'FailingBootWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();
    const envelope = await buildRequestEnvelope({ id: 'failed-boot-1' });

    const listening = app.listen({ scope });
    scope.dispatch(envelope);

    let caught: unknown;

    try {
      await listening;
    } catch (error) {
      caught = error;
    }

    // The caller of `listen()` still hears the failure...
    expect(caught).toBeDefined();
    // ...and so does the UI, instead of waiting out the transport's full timeout.
    const result = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result).toBe(true);

    const errorEnvelope = scope.posted[0] as IBFFErrorEnvelope;
    expect(errorEnvelope.id).toBe('failed-boot-1');
    expect(errorEnvelope.error.text).toContain('deliberate boot failure');
  });

  test('listen() twice attaches one listener, so an envelope runs its handler once', async () => {
    const app = new TestWorkerApplication({
      scope: 'TestWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();

    // Vite HMR re-evaluating the worker module is the everyday trigger.
    await app.listen({ scope });
    await app.listen({ scope });

    expect(scope.listenerCount()).toBe(1);

    const result = await buildRequestEnvelope({ id: 'idempotent-1' });
    scope.dispatch(result);

    const result2 = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result2).toBe(true);
    await sleep(50);

    expect(helloHandlerRunCount).toBe(1);
    expect(scope.posted).toHaveLength(1);
  });

  test('stop() drains the post-stop hooks and stops answering', async () => {
    const app = new TestWorkerApplication({
      scope: 'TestWorkerApplication',
      config: buildConfigs(),
    });

    let drainedIdentifiers: string[] = [];
    app.registerPostStopHook({
      identifier: 'test.datasource.close',
      hook: () => {
        drainedIdentifiers = [...drainedIdentifiers, 'test.datasource.close'];
      },
    });

    const scope = new FakeWorkerScope();
    await app.listen({ scope });
    await app.stop();

    // Without this the OPFS exclusive lock a PGlite datasource holds is never released, and the
    // next Worker fails with `NoModificationAllowedError` until a full page reload.
    expect(drainedIdentifiers).toEqual(['test.datasource.close']);

    const result = await buildRequestEnvelope({ id: 'after-stop-1' });
    scope.dispatch(result);
    await sleep(50);

    expect(scope.posted).toHaveLength(0);
    expect(helloHandlerRunCount).toBe(0);
  });

  test('a request still waiting on the boot when stop() runs is answered, not left hanging', async () => {
    const app = new SlowBootWorkerApplication({
      scope: 'SlowBootWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();

    const listening = app.listen({ scope });
    const result = await buildRequestEnvelope({ id: 'stopped-mid-boot-1' });
    scope.dispatch(result);
    await app.stop();
    await listening;

    const result2 = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result2).toBe(true);

    const errorEnvelope = scope.posted[0] as IBFFErrorEnvelope;
    expect(errorEnvelope.id).toBe('stopped-mid-boot-1');
    expect(errorEnvelope.statusCode).toBe(HTTP.ResultCodes.RS_5.ServiceUnavailable);
    expect(helloHandlerRunCount).toBe(0);
  });
});

describe('WorkerApplication - a failure that escapes the HTTP layer', () => {
  test('the error envelope carries a 500-class status code, not a fabricated 400', async () => {
    const app = new TestWorkerApplication({
      scope: 'TestWorkerApplication',
      config: buildConfigs(),
    });

    const scope = new FakeWorkerScope();
    await app.listen({ scope });

    // `decodeRequest` throws on this before Hono ever sees it - the class of failure that produces
    // an error envelope at all. Nothing about it is a client's bad request.
    scope.dispatch({ id: 'escaped-1', method: 'GET', url: 'ignis.internal/hello', headers: [] });

    const result = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result).toBe(true);

    const errorEnvelope = scope.posted[0] as IBFFErrorEnvelope;
    expect(errorEnvelope.id).toBe('escaped-1');
    expect(errorEnvelope.statusCode).toBe(HTTP.ResultCodes.RS_5.InternalServerError);
  });
});

describe('WorkerApplication - a malformed request', () => {
  const listen = async (): Promise<FakeWorkerScope> => {
    const app = new TestWorkerApplication({
      scope: 'TestWorkerApplication',
      config: buildConfigs(),
    });
    const scope = new FakeWorkerScope();
    await app.listen({ scope });

    return scope;
  };

  test('one with a readable id is answered with an error envelope', async () => {
    const scope = await listen();

    scope.dispatch({ id: 'malformed-1', method: 'GET' });

    const result = await waitFor({
      condition: () => {
        return scope.posted.length > 0;
      },
      timeoutMs: 500,
    });
    expect(result).toBe(true);
    const errorEnvelope = scope.posted[0] as IBFFErrorEnvelope;
    expect(errorEnvelope.id).toBe('malformed-1');
    expect(errorEnvelope.error.text).toContain('malformed request envelope');
    expect(errorEnvelope.statusCode).toBe(HTTP.ResultCodes.RS_5.InternalServerError);
  });

  test('one with no readable id is ignored', async () => {
    const scope = await listen();

    for (const data of [undefined, null, 'ping', {}, { id: '' }, { id: 7 }]) {
      scope.dispatch(data);
    }

    await sleep(30);
    expect(scope.posted).toHaveLength(0);
  });
});
