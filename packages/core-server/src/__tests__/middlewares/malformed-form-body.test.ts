import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import type { TRouteContext } from '#src/controllers/index';
import { BaseRESTController } from '#src/controllers/index';
import { controller } from '#src/metadata/index';
import { StaticAssetControllerFactory } from '#src/components/static-asset/controller/index';
import { RequestTrackerComponent } from '#src/components/request-tracker/index';
import { z } from '@hono/zod-openapi';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { Multipart } from '@venizia/ignis-helpers';
import { HTTP, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports, OpenAPIResponse, MetadataRegistry } from '@venizia/ignis-kernel';
import { afterEach, describe, expect, test } from 'bun:test';
import { FakeStorageHelper } from '../components/static-asset/fake-storage.helper.ts';

/**
 * A malformed form body is the caller's fault in every environment. The request spy used to parse
 * every form first and answer 400; it parses forms only in development now, so the framework's own
 * form readers must give the same answer wherever the parse happens.
 */
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;

const BODY_MALFORMED_CODE = 'core.request.body_malformed';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  path: { base: '/', isStrict: false },
  transports: [ControllerTransports.REST],
};

@controller({ path: '/hand' })
class HandParsedController extends BaseRESTController {
  constructor() {
    super({ scope: HandParsedController.name, path: '/hand', isStrict: false });
  }

  override binding(): TValueOrPromise<void> {
    // Declares no body, so no validator runs: the handler is the first to read the form.
    this.bindRoute({
      configs: {
        method: HTTP.Methods.POST,
        path: '/',
        responses: OpenAPIResponse.json({
          schema: z.object({ count: z.number() }),
          description: 'Files',
        }),
      },
    }).to({
      handler: async (context: TRouteContext) => {
        const { files } = await Multipart.read({ context });

        return context.json({ count: files.length }, 200);
      },
    });
  }
}

class MalformedBodyApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'malformed-body-app', version: '0.0.0', description: '' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

/** The real default stack - request id, error envelope, request spy - plus the two routes under test. */
const boot = async (opts: { environment: string; helper: FakeStorageHelper }) => {
  process.env.NODE_ENV = opts.environment;
  MetadataRegistry.getInstance().clearAll();

  const application = new MalformedBodyApplication({
    scope: 'MalformedBodyApp',
    config: TEST_CONFIGS,
  });
  application.init();
  await application['registerDefaultMiddlewares']();
  const requestTrackerComponent = new RequestTrackerComponent(application);
  await requestTrackerComponent.configure();

  application.controller(HandParsedController);
  application.controller(
    StaticAssetControllerFactory.build({
      key: 'malformed',
      entry: {
        basePath: '/assets',
        bucket: 'images',
        serverUpload: { use: true },
        directUpload: { use: false },
        metaLink: { use: false },
        helper: opts.helper as never,
      },
    }),
  );
  await application['registerControllers']();

  const server = application.getServer() as OpenAPIHono;
  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

const postMalformed = (opts: { server: OpenAPIHono; path: string }) => {
  return opts.server.request(opts.path, {
    method: 'POST',
    headers: {
      'content-type': 'multipart/form-data; boundary=missing',
      'x-forwarded-for': '10.0.0.1',
    },
    body: 'not a multipart body',
  });
};

describe('a malformed multipart body is a 400 in every environment', () => {
  afterEach(() => {
    if (ORIGINAL_NODE_ENV === undefined) {
      delete process.env.NODE_ENV;

      return;
    }

    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  for (const environment of ['production', 'development']) {
    test(`a route that parses the body by hand answers 400 in '${environment}'`, async () => {
      const server = await boot({ environment, helper: new FakeStorageHelper() });

      const response = await postMalformed({ server, path: '/hand' });

      expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
      const result = await response.json();
      expect(JSON.stringify(result)).toContain(BODY_MALFORMED_CODE);
    });

    test(`the static-asset upload route answers 400 in '${environment}'`, async () => {
      const helper = new FakeStorageHelper();
      const server = await boot({ environment, helper });

      const response = await postMalformed({ server, path: '/assets/objects' });

      expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
      const result = await response.json();
      expect(JSON.stringify(result)).toContain(BODY_MALFORMED_CODE);
      expect(helper.calls).toEqual([]);
    });
  }
});
