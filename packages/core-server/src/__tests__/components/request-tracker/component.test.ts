import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import type { TRouteContext } from '#src/controllers/index';
import { BaseRESTController } from '#src/controllers/index';
import { ControllerTransports } from '@venizia/ignis-kernel';
import { controller } from '#src/metadata/index';
import { OpenAPIResponse } from '@venizia/ignis-kernel';
import { RequestTrackerComponent } from '#src/components/request-tracker/index';
import { z } from '@hono/zod-openapi';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { HTTP, SizeUnits, type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { Multipart } from '@venizia/ignis-helpers';
import { afterEach, describe, expect, test } from 'bun:test';
import { readJSON } from '../../helpers/json-shape.ts';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  path: { base: '/', isStrict: false },
  transports: [ControllerTransports.REST],
};

@controller({ path: '/echo' })
class EchoController extends BaseRESTController {
  constructor() {
    super({ scope: EchoController.name, path: '/echo', isStrict: false });
  }

  override binding(): TValueOrPromise<void> {
    this.bindRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/',
        responses: OpenAPIResponse.json({
          schema: z.object({ requestId: z.string() }),
          description: 'Echo request id',
        }),
      },
    }).to({
      handler: (context: TRouteContext) => {
        return context.json({ requestId: String(context.get('requestId') ?? '') }, 200);
      },
    });

    this.bindRoute({
      configs: {
        method: HTTP.Methods.POST,
        path: '/',
        request: {
          body: OpenAPIResponse.jsonContent({
            description: 'Echo body',
            schema: z.object({ name: z.string() }),
          }),
        },
        responses: OpenAPIResponse.json({
          schema: z.object({ name: z.string() }),
          description: 'Echo body back',
        }),
      },
    }).to({
      handler: (context: TRouteContext) => {
        const { name } = context.req.valid<{ name: string }>('json');

        return context.json({ name }, 200);
      },
    });

    this.bindRoute({
      configs: {
        method: HTTP.Methods.POST,
        path: '/upload',
        responses: OpenAPIResponse.json({
          schema: z.object({ names: z.array(z.string()) }),
          description: 'Echo uploaded file names',
        }),
      },
    }).to({
      handler: async (context: TRouteContext) => {
        const { files } = await Multipart.read({ context });

        return context.json(
          {
            names: files.map((file) => {
              return file.originalname;
            }),
          },
          200,
        );
      },
    });
  }
}

class TestApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'test-app', version: '0.0.0', description: 'Request tracker test app' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

/** Boots an application with the RequestTrackerComponent + an echo controller mounted. */
const bootTrackedApplication = async (opts?: {
  config?: Partial<IApplicationConfigs>;
}): Promise<OpenAPIHono> => {
  const application = new TestApplication({
    scope: 'RequestTrackerTestApp',
    config: { ...TEST_CONFIGS, ...opts?.config },
  });
  application.init();

  const server = application.getServer() as OpenAPIHono;

  // The real stack, not a hand-rolled one: `requestId()` and the error handler are installed by
  // `registerDefaultMiddlewares()`, and reconstructing them here is how a test drifts from the
  // framework it is meant to be checking.
  await application['registerDefaultMiddlewares']();

  const component = new RequestTrackerComponent(application);
  await component.configure();

  application.controller(EchoController);
  await application['registerControllers']();

  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

/** In-process requests carry no connection info, so the client ip must come from a header. */
const CLIENT_HEADERS = { 'x-forwarded-for': '10.0.0.1' };

describe('RequestTrackerComponent — request id', () => {
  test('an inbound x-request-id is honoured, not overwritten', async () => {
    const router = await bootTrackedApplication();

    const response = await router.request('/echo', {
      headers: { ...CLIENT_HEADERS, 'x-request-id': 'inbound-request-id' },
    });
    expect(response.status).toBe(200);

    const result = await response.json();
    const body = result as { requestId: string };
    expect(body.requestId).toBe('inbound-request-id');
    expect(response.headers.get('x-request-id')).toBe('inbound-request-id');
  });

  test('a missing x-request-id is generated and echoed back', async () => {
    const router = await bootTrackedApplication();

    const response = await router.request('/echo', { headers: CLIENT_HEADERS });
    const result = await response.json();
    const body = result as { requestId: string };

    expect(body.requestId.length).toBeGreaterThan(0);
    expect(response.headers.get('x-request-id')).toBe(body.requestId);
  });
});

describe('RequestTrackerComponent — body parsing', () => {
  test('a JSON body still reaches the route handler after being spied on', async () => {
    const router = await bootTrackedApplication();

    const response = await router.request('/echo', {
      method: 'POST',
      headers: { ...CLIENT_HEADERS, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'ignis' }),
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual({ name: 'ignis' });
  });

  test('a malformed JSON body is a clean 400, never an unhandled throw', async () => {
    const router = await bootTrackedApplication();
    const body = '{ "name": ';

    const response = await router.request('/echo', {
      method: 'POST',
      headers: {
        ...CLIENT_HEADERS,
        'content-type': 'application/json',
        'content-length': String(body.length),
      },
      body,
    });
    expect(response.status).toBe(400);

    const responseBody = await readJSON<{ message?: string }>(response);
    expect(responseBody.message).toBe('Malformed Body Payload');
  });

  test('an empty body with a JSON content-type does not throw inside the spy', async () => {
    const router = await bootTrackedApplication();

    const response = await router.request('/echo', {
      method: 'POST',
      headers: { ...CLIENT_HEADERS, 'content-type': 'application/json', 'content-length': '0' },
      body: '',
    });

    // `content-length: 0` short-circuits the spy, so the status comes from the downstream route validator, not an unhandled throw inside the middleware.
    const responseBody = await readJSON<{ message?: string }>(response);
    expect(responseBody.message).not.toBe('Malformed Body Payload');
  });

  test('a non-JSON content-type body is read as text and passed through', async () => {
    const router = await bootTrackedApplication();
    const body = 'plain text payload';

    const response = await router.request('/echo', {
      method: 'POST',
      headers: {
        ...CLIENT_HEADERS,
        'content-type': 'text/plain',
        'content-length': String(body.length),
      },
      body,
    });

    // The spy itself must not reject a non-JSON payload; the route (JSON body) decides.
    const responseBody = await readJSON<{ message?: string }>(response);
    expect(responseBody.message).not.toBe('Malformed Body Payload');
  });

  test('a multipart body survives the spy and still reaches the route handler', async () => {
    const router = await bootTrackedApplication();

    const formData = new FormData();
    formData.append('files', new File(['content'], 'photo.jpg', { type: 'image/jpeg' }));

    const response = await router.request('/echo/upload', {
      method: 'POST',
      headers: CLIENT_HEADERS,
      body: formData,
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual({ names: ['photo.jpg'] });
  });
});

describe('configs.middlewares.bodyLimit runs before the spy reads a body', () => {
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
  // Development, where the spy parses every form body: a malformed one is its 400, so a 413 proves
  // the limit answered before the spy read anything.
  const MALFORMED_FORM = {
    method: 'POST',
    headers: { ...CLIENT_HEADERS, 'content-type': 'multipart/form-data; boundary=missing' },
    body: 'x'.repeat(2048),
  };

  afterEach(() => {
    if (ORIGINAL_NODE_ENV === undefined) {
      delete process.env.NODE_ENV;

      return;
    }

    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  test('a body over the limit is a 413 before the spy parses it', async () => {
    process.env.NODE_ENV = 'development';
    const router = await bootTrackedApplication({
      config: {
        middlewares: {
          bodyLimit: { enable: true, maxSize: { value: 1024, unit: SizeUnits.BYTE } },
        },
      },
    });

    const response = await router.request('/echo/upload', MALFORMED_FORM);

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.ContentTooLarge);
    const result = await response.json();
    expect(JSON.stringify(result)).toContain('core.request.body_too_large');
  });

  test('without a limit the same body reaches the spy, which refuses it', async () => {
    process.env.NODE_ENV = 'development';
    const router = await bootTrackedApplication();

    const response = await router.request('/echo/upload', MALFORMED_FORM);

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
  });
});

describe('RequestTrackerComponent - connection info', () => {
  test('a request whose client ip cannot be determined is still SERVED, not rejected', async () => {
    const router = await bootTrackedApplication();

    // Unix sockets, some proxies and every in-process call yield no connection info; this component exists to OBSERVE traffic, so refusing a request whose client ip is unknown turns a logging gap into an outage.
    const response = await router.request('/echo');

    expect(response.status).toBe(200);
  });

  test('a forwarded ip is still used to identify the client', async () => {
    const router = await bootTrackedApplication();

    const response = await router.request('/echo', {
      headers: { ['x-forwarded-for']: '203.0.113.7' },
    });

    expect(response.status).toBe(200);
  });
});
