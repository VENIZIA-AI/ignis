import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { HTTP, SizeUnits } from '@venizia/ignis-helpers/common';
import { WorkerApplication } from '#src/applications/worker';
import { BFFEnvelope } from '#src/envelope/encode';
import type { IBFFResponseEnvelope } from '#src/envelope/common/index';

/** The real boot sequence, not an overridden `initialize()`: the check lives in its steps. */
class BodyLimitWorkerApplication extends WorkerApplication {
  lateMiddlewares?: IApplicationConfigs['middlewares'];

  getAppInfo(): IApplicationInfo {
    return { name: 'core-worker-body-limit-test', version: '0.0.0', description: '' };
  }

  staticConfigure() {
    if (this.lateMiddlewares) {
      this.configs.middlewares = this.lateMiddlewares;
    }
  }

  preConfigure() {}
  postConfigure() {}

  setupMiddlewares() {
    this.getServer().post('/echo', async (context) => {
      const text = await context.req.text();

      return context.json({ length: text.length });
    });
  }
}

const BASE_CONFIGS: IApplicationConfigs = {
  host: '127.0.0.1',
  port: 0,
  path: { base: '/', isStrict: false },
};

const BODY_LIMIT: IApplicationConfigs['middlewares'] = {
  bodyLimit: { enable: true, maxSize: { value: 10, unit: SizeUnits.BYTE } },
};

describe('WorkerApplication - configs.middlewares.bodyLimit', () => {
  test('passed through the constructor config, an oversized body is a 413', async () => {
    const application = new BodyLimitWorkerApplication({
      scope: BodyLimitWorkerApplication.name,
      config: { ...BASE_CONFIGS, middlewares: BODY_LIMIT },
    });
    const { port1, port2 } = new MessageChannel();
    await application.listen({ scope: port1 });

    const received = new Promise<IBFFResponseEnvelope>((resolve) => {
      port2.addEventListener('message', (event) => {
        resolve(event.data);
      });
      port2.start();
    });
    const result = await BFFEnvelope.encodeRequest({
      id: 'body-limit-1',
      request: new Request('http://ignis.internal/echo', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: 'x'.repeat(100),
      }),
    });
    port2.postMessage(result);

    const result2 = await received;
    expect(result2.status).toBe(HTTP.ResultCodes.RS_4.ContentTooLarge);
    await application.stop();
  });

  test('set in staticConfigure(), listen() is refused, naming the constructor config', async () => {
    const application = new BodyLimitWorkerApplication({
      scope: BodyLimitWorkerApplication.name,
      config: BASE_CONFIGS,
    });
    application.lateMiddlewares = BODY_LIMIT;
    const { port1 } = new MessageChannel();

    let refusal: unknown;

    try {
      await application.listen({ scope: port1 });
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeDefined();
    expect(String(refusal)).toContain('configs.middlewares.bodyLimit');
    expect(String(refusal)).toContain('constructor config');
    await application.stop();
  });
});
