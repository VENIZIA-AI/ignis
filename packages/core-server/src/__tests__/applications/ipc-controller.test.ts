import 'reflect-metadata';
import { BaseApplication } from '@/applications';
import { BaseRestController, type TRouteContext } from '@/controllers';
import { controller } from '@/metadata';
import { OpenApiResponses } from '@venizia/ignis-kernel';
import {
  ControllerTransports,
  MetadataRegistry,
  type IApplicationConfigs,
  type IApplicationInfo,
  type TControllerTransport,
} from '@venizia/ignis-kernel';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { z } from '@hono/zod-openapi';
import { beforeEach, describe, expect, test } from 'bun:test';

@controller({ transport: ControllerTransports.IPC, contract: { name: 'panel' } })
class PanelController {}

@controller({ path: '/status' })
class StatusController extends BaseRestController {
  constructor() {
    super({ scope: StatusController.name, path: '/status' });
  }

  override binding(): TValueOrPromise<void> {
    this.bindRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/',
        responses: OpenApiResponses.jsonResponse({
          schema: z.object({ status: z.string() }),
          description: 'Status',
        }),
      },
    }).to({
      handler: (context: TRouteContext) => {
        return context.json({ status: 'running' }, 200);
      },
    });
  }
}

@controller({ transport: ControllerTransports.IPC, contract: { name: 'dialog' } })
class DialogController extends BaseRestController {
  constructor() {
    super({ scope: DialogController.name, path: '/fallback' });
  }

  override binding(): TValueOrPromise<void> {}
}

class TestApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'test-app', version: '0.0.0', description: 'IPC controller test app' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

const TRANSPORT_CASES: Array<{
  label: string;
  transports?: TControllerTransport[];
  restStatus: number;
}> = [
  { label: 'the default transports', restStatus: 200 },
  { label: 'ipc only', transports: [ControllerTransports.IPC], restStatus: 404 },
  {
    label: 'transports that name ipc',
    transports: [ControllerTransports.REST, ControllerTransports.IPC],
    restStatus: 200,
  },
];

const configsOf = (opts: { transports?: TControllerTransport[] }): IApplicationConfigs => {
  return {
    host: '0.0.0.0',
    port: 0,
    path: { base: '/', isStrict: false },
    ...opts,
  };
};

describe('a REST controller class that carries IPC metadata', () => {
  test('takes its path from its constructor, as IPC metadata has none', () => {
    expect(new DialogController().path).toBe('/fallback');
  });
});

describe('an IPC controller on a server application', () => {
  beforeEach(() => {
    MetadataRegistry.getInstance().clearAll();
  });

  test.each(TRANSPORT_CASES)(
    'is ignored, not mounted and not an error, with $label',
    async ({ transports, restStatus }) => {
      const app = new TestApplication({ scope: 'TestApp', config: configsOf({ transports }) });
      app.init();
      app.controller(PanelController);
      app.controller(StatusController);

      await app['registerControllers']();

      const router = app.getRootRouter();
      const status = await router.request('/status');
      const panel = await router.request('/panel');
      const root = await router.request('/');

      expect(status.status).toBe(restStatus);
      expect(panel.status).toBe(404);
      expect(root.status).toBe(404);
    },
  );
});
