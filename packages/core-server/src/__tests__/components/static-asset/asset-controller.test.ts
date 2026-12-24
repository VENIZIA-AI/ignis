import { SizeUnits } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import type {
  TMetaLinkConfig,
  TStaticAssetEntry,
  TStaticAssetObjectKeyResolver,
  TStaticAssetRoutes,
  TStaticAssetServerUploadOptions,
} from '#src/components/static-asset/common/index';
import { StaticAssetControllerFactory } from '#src/components/static-asset/controller/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { z } from '@hono/zod-openapi';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports, MetadataRegistry, OpenAPIResponse } from '@venizia/ignis-kernel';
import { beforeEach, describe, expect, test } from 'bun:test';
import { FakeMetaLinkRepository } from './fake-meta-link.repository.ts';
import { FakeStorageHelper } from './fake-storage.helper.ts';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  // The controller always routes strictly: `objects/..` stays a 404 instead of normalizing.
  path: { base: '/', isStrict: true },
  transports: [ControllerTransports.REST],
};

class TestApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'test-app', version: '0.0.0', description: 'Static asset component test app' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

const readJSON = async (response: Response): Promise<Record<string, any>> => {
  const result = await response.json();

  return result as Record<string, any>;
};

const UUID_SEGMENT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\//;

/** The default key without its uuid segment, so a test that is not about the key can name its object. */
const withoutUUIDSegment: TStaticAssetObjectKeyResolver = ({ defaultKey }) => {
  return defaultKey.replace(UUID_SEGMENT, '');
};

/** Mounts a generated static-asset controller on a fresh application and returns the server router wired as start() does - root router under the app base path plus the real application error handler. */
const mountAssetController = async (opts: {
  helper: FakeStorageHelper;
  serverUpload?: TStaticAssetServerUploadOptions;
  maxFolderDepth?: number;
  keyPrefix?: string;
  extend?: TStaticAssetEntry['extend'];
  metaLink?: TMetaLinkConfig;
  bucket?: string | (() => string);
  rawObjectPath?: boolean;
  routes?: TStaticAssetRoutes;
}): Promise<OpenAPIHono> => {
  const { helper, serverUpload, extend, metaLink, bucket = 'images', rawObjectPath, routes } = opts;
  const { maxFolderDepth, keyPrefix } = opts;

  MetadataRegistry.getInstance().clearAll();
  const application = new TestApplication({ scope: 'StaticAssetTestApp', config: TEST_CONFIGS });
  application.init();

  const entry: TStaticAssetEntry = {
    basePath: '/assets',
    bucket,
    rawObjectPath,
    maxFolderDepth,
    keyPrefix,
    routes,
    serverUpload: { use: true, objectKey: withoutUUIDSegment, ...serverUpload },
    directUpload: { use: false },
    metaLink: metaLink ? { use: true, ...metaLink } : { use: false },
    extend,
    helper: helper as never,
  };
  const AssetController = StaticAssetControllerFactory.build({ key: 'test', entry });

  application.controller(AssetController);
  await application['registerControllers']();

  const server = application.getServer() as OpenAPIHono;
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

/** Uploads `files` through the multipart endpoint. */
const uploadFiles = async (opts: {
  router: OpenAPIHono;
  files: File[];
  /** The labels, as they now travel: form fields beside the file, not a query string. */
  labels?: Record<string, string>;
  fieldName?: string;
  uploadPath?: string;
}): Promise<Response> => {
  const { router, files, labels, fieldName = 'files', uploadPath = '/assets/objects' } = opts;
  const formData = new FormData();

  for (const file of files) {
    formData.append(fieldName, file);
  }

  const labelsEntries = Object.entries(labels ?? {});

  for (const [key, value] of labelsEntries) {
    formData.append(key, value);
  }

  return router.request(uploadPath, {
    method: 'POST',
    body: formData,
  });
};

describe('StaticAsset controller — path traversal hardening', () => {
  let helper: FakeStorageHelper;
  let router: OpenAPIHono;

  beforeEach(async () => {
    helper = new FakeStorageHelper();
    const result = await mountAssetController({ helper });
    router = result;
    await uploadFiles({
      router,
      files: [new File(['hello'], 'photo.jpg', { type: 'image/jpeg' })],
    });
    helper.reset();
  });

  const maliciousObjectNames = [
    ['encoded traversal', '%2e%2e%2f%2e%2e%2fetc%2fpasswd'],
    ['null byte', 'photo%00.jpg'],
    ['windows traversal', '..%5C..%5Cwindows%5Cwin.ini'],
    ['dot-dot segment', '..'],
    ['hidden file', '.env'],
    ['shell metacharacters', 'photo.jpg%3Brm%20-rf'],
  ] as const;

  test.each([
    ['a name over 255 bytes', encodeURIComponent(`${'é'.repeat(126)}.jpg`)],
    ['a key ending with a slash', encodeURIComponent('photos/photo.jpg/')],
  ])('GET object answers %s with a 400 without reaching storage', async (_label, objectName) => {
    const response = await router.request(`/assets/objects/${objectName}`);
    expect(response.status).toBe(400);

    const body = await readJSON(response);
    expect(body.normalized?.code).toBe('core.static_asset.object_name_invalid');
    expect(
      helper.calls.filter((call) => {
        return ['getObject', 'getStat'].includes(call.method);
      }),
    ).toEqual([]);
  });

  for (const [label, objectName] of maliciousObjectNames) {
    test(`GET object rejects ${label} without reaching storage`, async () => {
      const response = await router.request(`/assets/objects/${objectName}`);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);

      const reachedStorage = helper.calls.filter((call) => {
        return ['getObject', 'getStat'].includes(call.method);
      });
      expect(reachedStorage).toEqual([]);
    });

    test(`DELETE object rejects ${label} without reaching storage`, async () => {
      const response = await router.request(`/assets/objects/${objectName}`, {
        method: 'DELETE',
      });
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(
        helper.calls.filter((call) => {
          return call.method === 'removeObject';
        }),
      ).toEqual([]);
    });

    test(`DOWNLOAD object rejects ${label} without reaching storage`, async () => {
      const response = await router.request(`/assets/download/${objectName}`);
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.status).toBeLessThan(500);
      expect(
        helper.calls.filter((call) => {
          return ['getObject', 'getStat'].includes(call.method);
        }),
      ).toEqual([]);
    });
  }

  /** The controller decodes NOTHING - Hono already did, and a second decode made `report_100%.pdf` permanently unfetchable. A double-encoded payload is therefore a literal filename containing percent signs, not a traversal: it must neither escape the bucket nor be mistaken for `../`. */
  test('a double-encoded traversal payload is a LITERAL name, not a traversal', async () => {
    const response = await router.request('/assets/objects/%252e%252e%252fetc%252fpasswd');

    // Not found, because no such object exists - not a 200, and not an escape.
    expect(response.status).toBeGreaterThanOrEqual(400);

    const storageCalls = helper.calls.filter((call) => {
      return ['getObject', 'getStat'].includes(call.method);
    });

    for (const call of storageCalls) {
      const name = String(call.args['name'] ?? '');

      // The name that reached storage is the literal, still-encoded string: no `..`, no separator.
      expect(name).not.toContain('..');
      expect(name).not.toContain('/etc/');
    }
  });

  test('valid object name is served', async () => {
    const response = await router.request('/assets/objects/photo.jpg');
    expect(response.status).toBe(200);
    const result = await response.text();
    expect(result).toBe('hello');
  });
});

describe('StaticAsset controller — download headers', () => {
  test('content-disposition filename is sanitized (no CRLF / quote injection)', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({
      router,
      files: [new File(['payload'], 'report.pdf', { type: 'application/pdf' })],
    });

    const response = await router.request('/assets/download/report.pdf');
    expect(response.status).toBe(200);

    const disposition = response.headers.get('content-disposition') ?? '';
    expect(disposition).toContain('attachment');
    expect(disposition).toContain('filename="report.pdf"');
    expect(disposition).not.toContain('\r');
    expect(disposition).not.toContain('\n');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('StaticAsset controller - a missing object is a 404, and only a missing object', () => {
  const readRoutes = [
    ['GET', '/assets/objects/absent.jpg'],
    ['DOWNLOAD', '/assets/download/absent.jpg'],
  ] as const;

  test.each(readRoutes)('%s answers 404 with the catalogued code', async (_label, path) => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    const response = await router.request(path);
    expect(response.status).toBe(404);

    const body = await readJSON(response);
    expect(body.normalized?.code).toBe('core.storage.object_not_found');
  });

  /** The discrimination is the point: a backend that is merely broken must not read as a missing file. */
  test('a storage failure that is not a missing object still answers 500', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    helper.getStat = async () => {
      throw new Error('connection reset by peer');
    };

    const response = await router.request('/assets/objects/photo.jpg');
    expect(response.status).toBe(500);
  });

  test('an object that exists still answers 200', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({ router, files: [new File(['hello'], 'photo.jpg')] });

    const response = await router.request('/assets/objects/photo.jpg');
    expect(response.status).toBe(200);
  });

  /** Deliberately unchanged: S3 deletes idempotently and consumers already depend on the 200. */
  test('DELETE of an object that was never there still answers 200', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    const response = await router.request('/assets/objects/absent.jpg', {
      method: 'DELETE',
    });
    expect(response.status).toBe(200);
    expect(
      helper.calls.filter((call) => {
        return call.method === 'removeObject';
      }),
    ).toHaveLength(1);
  });
});

describe('StaticAsset controller - a stored object never renders on the API origin', () => {
  /**
   * Serving an uploaded file as a renderable type on the API's own origin is stored XSS: the script
   * runs with the application's cookies. `nosniff` cannot help, because the type is declared here.
   */
  const renderableExtensions = ['payload.html', 'payload.svg', 'payload.xhtml', 'payload.xml'];

  test.each(renderableExtensions)('%s is not served as a renderable type', async (fileName) => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['<script>alert(1)</script>'], fileName)],
    });
    expect(uploadResponse.status).toBe(200);

    const response = await router.request(`/assets/objects/${fileName}`);
    expect(response.status).toBe(200);

    const served = response.headers.get('content-type') ?? '';
    expect(served).toContain(HTTP.HeaderValues.APPLICATION_OCTET_STREAM);
    expect(response.headers.get('content-disposition') ?? '').toContain('attachment');
  });

  test('an image is still served with its own type, so the fix does not break display', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({ router, files: [new File(['binary'], 'photo.png')] });

    const response = await router.request('/assets/objects/photo.png');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type') ?? '').toContain('image/png');
  });

  /** The served type is decided from the object name, so a backend reporting nothing still serves right. */
  test('the type comes from the object name, not from what the backend reports', async () => {
    const helper = new FakeStorageHelper();
    helper.statMetadataOverride = { 'content-type': 'text/html' };
    const router = await mountAssetController({ helper });
    await uploadFiles({ router, files: [new File(['binary'], 'photo.png')] });

    const response = await router.request('/assets/objects/photo.png');
    expect(response.headers.get('content-type') ?? '').toContain('image/png');
  });
});

describe('StaticAsset controller — multipart upload edge cases', () => {
  let helper: FakeStorageHelper;
  let router: OpenAPIHono;

  beforeEach(async () => {
    helper = new FakeStorageHelper();
    const result = await mountAssetController({ helper });
    router = result;
  });

  test('empty file (0 bytes) is a clean 400, not a 500', async () => {
    const response = await uploadFiles({
      router,
      files: [new File([], 'empty.txt', { type: 'text/plain' })],
    });

    expect(response.status).toBe(400);
    const body = await readJSON(response);
    expect(String(body.message)).not.toContain('Invalid file size');
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  test('missing file field is a clean 4xx, not a silent empty 200', async () => {
    const response = await router.request('/assets/objects', {
      method: 'POST',
      body: new FormData(),
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
  });

  test('file with a traversal name never reaches the storage backend', async () => {
    const response = await uploadFiles({
      router,
      files: [new File(['x'], '../../etc/passwd', { type: 'text/plain' })],
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  test('storage failure mid-upload surfaces an error (no partial success payload)', async () => {
    helper.failWriteOnName = 'bad.txt';
    const response = await uploadFiles({
      router,
      files: [
        new File(['ok'], 'good.txt', { type: 'text/plain' }),
        new File(['bad'], 'bad.txt', { type: 'text/plain' }),
      ],
    });

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key: 'bad.txt' } })).toBe(
      false,
    );
  });

  test('the objectKey hook receives the requested folderPath', async () => {
    const seen: Array<{ originalName: string; folderPath?: string }> = [];
    const localHelper = new FakeStorageHelper();
    const localRouter = await mountAssetController({
      helper: localHelper,
      serverUpload: {
        objectKey: ({ file }) => {
          seen.push({ originalName: file.originalName, folderPath: file.folderPath });

          return file.folderPath ? `${file.folderPath}/${file.originalName}` : file.originalName;
        },
      },
    });

    const response = await uploadFiles({
      router: localRouter,
      files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });

    expect(response.status).toBe(200);
    expect(seen).toEqual([{ originalName: 'photo.jpg', folderPath: 'photos/2024' }]);
  });
});

describe('StaticAsset controller — list objects query handling', () => {
  let helper: FakeStorageHelper;
  let router: OpenAPIHono;

  beforeEach(async () => {
    helper = new FakeStorageHelper();
    const result = await mountAssetController({ helper });
    router = result;
    await uploadFiles({ router, files: [new File(['a'], 'a.txt', { type: 'text/plain' })] });
    helper.reset();
  });

  test('non numeric maxKeys is rejected instead of silently becoming NaN', async () => {
    const response = await router.request('/assets/objects?maxKeys=abc');
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);

    const listCalls = helper.calls.filter((call) => {
      return call.method === 'listObjects';
    });
    expect(listCalls).toEqual([]);
  });

  test('maxKeys=0 is not silently treated as unlimited', async () => {
    const response = await router.request('/assets/objects?maxKeys=0');
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(
      helper.calls.filter((call) => {
        return call.method === 'listObjects';
      }),
    ).toEqual([]);
  });

  test('valid maxKeys is forwarded as a number', async () => {
    const response = await router.request('/assets/objects?maxKeys=5');
    expect(response.status).toBe(200);

    const listCall = helper.calls.find((call) => {
      return call.method === 'listObjects';
    });
    expect(listCall?.args['maxKeys']).toBe(5);
  });
});

describe('StaticAsset controller — nested folder objects', () => {
  test('an object uploaded into a folder is retrievable via its encoded path', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['nested'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{ object: { key: string } }>;
    expect(uploaded[0].object.key).toBe('photos/2024/photo.jpg');

    const getResponse = await router.request(
      `/assets/objects/${encodeURIComponent(uploaded[0].object.key)}`,
    );
    expect(getResponse.status).toBe(200);
    const result2 = await getResponse.text();
    expect(result2).toBe('nested');

    // The URL contract: `{objectName}` is ONE segment, so a RAW nested path 404s and only the
    // percent-encoded form resolves. A consumer whose stored links carry the raw form needs its own route.
    const rawResponse = await router.request(`/assets/objects/${uploaded[0].object.key}`);
    expect(rawResponse.status).toBe(404);
  });

  test('the RECREATE_METALINK fallback link resolves back to the object route', async () => {
    const helper = new FakeStorageHelper();
    const metaLinkRepository = new FakeMetaLinkRepository();
    const router = await mountAssetController({
      helper,
      metaLink: { repository: metaLinkRepository },
    });

    await uploadFiles({
      router,
      files: [new File(['nested'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });

    const recreateResponse = await router.request(
      `/assets/meta-links/${encodeURIComponent('photos/2024/photo.jpg')}`,
      { method: 'PUT' },
    );
    expect(recreateResponse.status).toBe(200);

    const body = await readJSON(recreateResponse);
    const link = String(body.metaLink?.link ?? '');
    expect(link).not.toBe('');

    const linkResponse = await router.request(link);
    expect(linkResponse.status).toBe(200);
    const result = await linkResponse.text();
    expect(result).toBe('nested');
  });
});

describe('StaticAsset controller — serverUpload.objectKey hook', () => {
  test('no hook keeps the generated name', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { objectKey: undefined },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'My Photo.JPG', { type: 'image/jpeg' })],
    });
    expect(response.status).toBe(200);

    const result = await response.json();
    const uploaded = result as Array<{ object: { key: string } }>;
    const { key } = uploaded[0].object;
    expect(key).toMatch(/^[0-9a-f-]{36}\/my_photo\.jpg$/);
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key } })).toBe(true);
  });

  test('the uuid folder sits right before the name, so the caller folder groups the keys', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { objectKey: undefined },
    });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['deep'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const { key } = (result as Array<{ object: { key: string } }>)[0].object;
    expect(key).toMatch(/^photos\/2024\/[0-9a-f-]{36}\/photo\.jpg$/);

    const getResponse = await router.request(`/assets/objects/${encodeURIComponent(key)}`);
    expect(getResponse.status).toBe(200);

    const listResponse = await router.request('/assets/objects?prefix=photos/2024/');
    const listed = await listResponse.json();
    expect(
      (listed as Array<{ name: string }>).map((item) => {
        return item.name;
      }),
    ).toEqual([key]);
  });

  test('a folder deeper than maxFolderDepth is refused with a 400, uuid folder not counted', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      maxFolderDepth: 2,
      serverUpload: { objectKey: undefined },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'a/b/c' },
    });

    expect(response.status).toBe(400);
  });

  test('two uploads of one name land under different keys, and neither overwrites the other', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { objectKey: undefined },
    });
    const keys: string[] = [];

    for (const content of ['first', 'second']) {
      const response = await uploadFiles({
        router,
        files: [new File([content], 'report.pdf', { type: 'application/pdf' })],
      });
      const result = await response.json();
      keys.push((result as Array<{ object: { key: string } }>)[0].object.key);
    }

    expect(new Set(keys).size).toBe(2);

    const first = await router.request(`/assets/objects/${encodeURIComponent(keys[0])}`);
    const firstText = await first.text();
    expect(firstText).toBe('first');
  });

  test('a hook returning a fixed name stores the object under it', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: {
        objectKey: () => {
          return 'fixed-name.bin';
        },
      },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'My Photo.JPG', { type: 'image/jpeg' })],
    });
    expect(response.status).toBe(200);

    const result = await response.json();
    const uploaded = result as Array<{ object: { key: string } }>;
    expect(uploaded[0].object.key).toBe('fixed-name.bin');
    expect(
      helper.hasObject({ bucket: { name: 'images' }, object: { key: 'fixed-name.bin' } }),
    ).toBe(true);
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key: 'my_photo.jpg' } })).toBe(
      false,
    );
  });

  test('the hook is offered the file, the default key and the bucket', async () => {
    const seen: Array<Parameters<TStaticAssetObjectKeyResolver>[0]> = [];
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: {
        objectKey: (hookOptions) => {
          seen.push({ ...hookOptions });

          return hookOptions.file.originalName;
        },
      },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'My Photo.JPG', { type: 'image/jpeg' })],
      labels: { folderPath: 'Photos' },
    });
    expect(response.status).toBe(200);

    expect(seen).toEqual([
      {
        bucket: { name: 'images' },
        file: { originalName: 'My Photo.JPG', folderPath: 'Photos' },
        defaultKey: expect.stringMatching(/^photos\/[0-9a-f-]{36}\/my_photo\.jpg$/),
      },
    ]);

    // `defaultKey` is the key the component writes when no hook is set.
    const plainHelper = new FakeStorageHelper();
    const plainRouter = await mountAssetController({
      helper: plainHelper,
      serverUpload: { objectKey: undefined },
    });
    const plainResponse = await uploadFiles({
      router: plainRouter,
      files: [new File(['x'], 'My Photo.JPG', { type: 'image/jpeg' })],
      labels: { folderPath: 'Photos' },
    });

    const result = await plainResponse.json();
    const plainUploaded = result as Array<{ object: { key: string } }>;
    expect(plainUploaded[0].object.key).toMatch(/^photos\/[0-9a-f-]{36}\/my_photo\.jpg$/);
  });
});

describe('StaticAsset controller — extend.after hook', () => {
  test('the hook runs once and its route answers', async () => {
    const helper = new FakeStorageHelper();
    let callCount = 0;

    const router = await mountAssetController({
      helper,
      extend: {
        after: ({ controller, basePath }) => {
          callCount += 1;
          controller.defineRoute({
            configs: {
              method: 'get',
              path: '/health',
              responses: OpenAPIResponse.json({
                schema: z.object({ basePath: z.string() }),
              }),
            },
            handler: (context) => {
              return context.json({ basePath }, HTTP.ResultCodes.RS_2.Ok);
            },
          });
        },
      },
    });

    expect(callCount).toBe(1);

    const response = await router.request('/assets/health');
    expect(response.status).toBe(200);
    const result = await readJSON(response);
    expect(result).toEqual({ basePath: '/assets' });
  });

  test('the built-in routes still answer with both hooks set', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: {
        objectKey: (hookOptions) => {
          return `scoped/${hookOptions.file.originalName}`;
        },
      },
      extend: {
        after: ({ controller, helper: hookHelper }) => {
          controller.defineRoute({
            configs: {
              method: 'get',
              path: '/health',
              responses: OpenAPIResponse.json({
                schema: z.object({ buckets: z.number() }),
              }),
            },
            handler: async (context) => {
              const buckets = await hookHelper.getBuckets();

              return context.json({ buckets: buckets.length }, HTTP.ResultCodes.RS_2.Ok);
            },
          });
        },
      },
    });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['both'], 'photo.jpg', { type: 'image/jpeg' })],
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{ object: { key: string } }>;
    expect(uploaded[0].object.key).toBe('scoped/photo.jpg');

    const objectResponse = await router.request(
      `/assets/objects/${encodeURIComponent('scoped/photo.jpg')}`,
    );
    expect(objectResponse.status).toBe(200);
    const result2 = await objectResponse.text();
    expect(result2).toBe('both');

    const listResponse = await router.request('/assets/objects');
    expect(listResponse.status).toBe(200);

    const healthResponse = await router.request('/assets/health');
    expect(healthResponse.status).toBe(200);
    const result3 = await readJSON(healthResponse);
    expect(result3).toEqual({ buckets: 1 });
  });
});

describe('StaticAsset controller — the bucket', () => {
  test('a function bucket is read per request, not once at construction', async () => {
    const helper = new FakeStorageHelper();
    let bucketCalls = 0;
    const router = await mountAssetController({
      helper,
      bucket: () => {
        bucketCalls += 1;

        return 'images';
      },
    });

    expect(bucketCalls).toBe(0);

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['lazy'], 'photo.jpg', { type: 'image/jpeg' })],
    });
    expect(uploadResponse.status).toBe(200);

    bucketCalls = 0;
    const result = await router.request('/assets/objects/photo.jpg');
    expect(result.status).toBe(200);
    const result2 = await router.request('/assets/objects/photo.jpg');
    expect(result2.status).toBe(200);
    expect(bucketCalls).toBe(2);
  });
});

describe('StaticAsset controller — raw nested object paths', () => {
  test('a raw nested path resolves and the encoded form keeps working', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, rawObjectPath: true });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['nested'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    const rawResponse = await router.request('/assets/objects/photos/2024/photo.jpg');
    expect(rawResponse.status).toBe(200);
    const result = await rawResponse.text();
    expect(result).toBe('nested');

    const encodedResponse = await router.request(
      `/assets/objects/${encodeURIComponent('photos/2024/photo.jpg')}`,
    );
    expect(encodedResponse.status).toBe(200);
    const result2 = await encodedResponse.text();
    expect(result2).toBe('nested');
  });

  test('a name with `%` or `?` is stored, and its link leads back to it', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, rawObjectPath: true });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['odd'], 'sale 50%20off?.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{ link: string }>;
    expect(uploaded[0].link).toBe('/assets/objects/photos/2024/sale_50%2520off%3F.jpg');

    const getResponse = await router.request(uploaded[0].link);
    expect(getResponse.status).toBe(200);
    const body = await getResponse.text();
    expect(body).toBe('odd');
  });

  test('both options: the object URL and the upload link carry neither bucket nor encoded slash', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, bucket: 'images', rawObjectPath: true });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['nested'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{ link: string }>;
    expect(uploaded[0].link).toBe('/assets/objects/photos/2024/photo.jpg');

    const getResponse = await router.request(uploaded[0].link);
    expect(getResponse.status).toBe(200);
    const result2 = await getResponse.text();
    expect(result2).toBe('nested');
  });

  /**
   * The pair is what pins the boundary: `isValidPath` measures `segments.length - 1` and rejects on
   * `>`, so only a path AT the cap passing and the next one failing tells the two readings apart.
   */
  test('maxFolderDepth counts folders, not segments: at the cap resolves, one deeper is a 400', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      rawObjectPath: true,
      maxFolderDepth: 2,
    });

    const uploadResponse = await uploadFiles({
      router,
      files: [new File(['at-cap'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploadResponse.status).toBe(200);

    // Two folders plus the filename is depth 2 - the cap itself, which must resolve.
    const atCap = await router.request('/assets/objects/photos/2024/photo.jpg');
    expect(atCap.status).toBe(200);
    const result = await atCap.text();
    expect(result).toBe('at-cap');

    const overCap = await router.request('/assets/objects/a/b/c/d/photo.jpg');
    expect(overCap.status).toBe(400);

    const body = await readJSON(overCap);
    expect(body.normalized?.code).toBe('core.static_asset.object_name_invalid');
  });

  test('a configured maxFolderDepth still rejects a deeper raw path', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      rawObjectPath: true,
      maxFolderDepth: 1,
    });

    const response = await router.request('/assets/objects/a/b/c/photo.jpg');
    expect(response.status).toBe(400);

    const body = await readJSON(response);
    expect(body.normalized?.code).toBe('core.static_asset.object_name_invalid');
    expect(
      helper.calls.filter((call) => {
        return ['getObject', 'getStat'].includes(call.method);
      }),
    ).toEqual([]);
  });
});

describe('StaticAsset controller — the OpenAPI document', () => {
  /** The catch-all is written inside the OpenAPI path string, so the document must still generate. */
  const documentPaths = async (opts: { rawObjectPath?: boolean }): Promise<string[]> => {
    const router = await mountAssetController({ helper: new FakeStorageHelper(), ...opts });
    const document = router.getOpenAPIDocument({
      openapi: '3.1.0',
      info: { title: 'assets', version: '1.0.0' },
    });

    return Object.keys(document.paths ?? {});
  };

  test('every option combination produces a document', async () => {
    const result = await documentPaths({});
    expect(result).toContain('/assets/objects/{objectName}');
    const result2 = await documentPaths({ rawObjectPath: true });
    expect(result2).toContain('/assets/objects/{objectName}{.+}');
  });

  test('file-stream and JSON routes reference the one ErrorResponse component under 4XX and 5XX', async () => {
    const router = await mountAssetController({ helper: new FakeStorageHelper() });
    const document = router.getOpenAPIDocument({
      openapi: '3.1.0',
      info: { title: 'assets', version: '1.0.0' },
    });
    const errorContent = {
      'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
    };

    for (const path of ['/assets/objects/{objectName}', '/assets/objects']) {
      const responses = document.paths?.[path]?.get?.responses ?? {};

      expect(Object.keys(responses).sort()).toEqual(['200', '4XX', '5XX']);
      expect(responses['4XX']).toMatchObject({ content: errorContent });
      expect(responses['5XX']).toMatchObject({ content: errorContent });
    }

    expect(document.components?.schemas?.ErrorResponse).toMatchObject({ type: 'object' });
  });
});

describe('StaticAsset controller — strict routing', () => {
  /** The controller always routes strictly, so every other test runs under it too; this one pins the catch-all in particular. */
  test('the catch-all resolves under the strict router', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      bucket: 'images',
      rawObjectPath: true,
    });

    await uploadFiles({
      router,
      files: [new File(['strict'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });

    const response = await router.request('/assets/objects/photos/2024/photo.jpg');
    expect(response.status).toBe(200);
    const result = await response.text();
    expect(result).toBe('strict');
  });
});

describe('StaticAsset controller - extend.before wins a path collision', () => {
  test('a literal route registered before the catch-all answers its own path, and the catch-all still serves the rest', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      bucket: 'images',
      rawObjectPath: true,
      extend: {
        before: ({ controller }) => {
          controller.defineRoute({
            configs: {
              method: 'get',
              path: '/objects/i18n',
              responses: { 200: { description: 'translations' } },
            },
            handler: (context) => {
              return context.json({ translations: true });
            },
          });
        },
      },
    });

    const literal = await router.request('/assets/objects/i18n');
    expect(literal.status).toBe(200);
    const result = await literal.json();
    expect(result).toEqual({ translations: true });

    // A configured bucket serves the upload at `/assets/objects`, not the bucket-in-path default.
    const uploaded = await uploadFiles({
      router,
      files: [new File(['nested'], 'photo.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'photos/2024' },
    });
    expect(uploaded.status).toBe(200);

    const object = await router.request('/assets/objects/photos/2024/photo.jpg');
    expect(object.status).toBe(200);
    const result2 = await object.text();
    expect(result2).toBe('nested');
  });

  test('the same route registered after the catch-all never answers (the collision rule)', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      bucket: 'images',
      rawObjectPath: true,
      extend: {
        after: ({ controller }) => {
          controller.defineRoute({
            configs: {
              method: 'get',
              path: '/objects/i18n',
              responses: { 200: { description: 'translations' } },
            },
            handler: (context) => {
              return context.json({ translations: true });
            },
          });
        },
      },
    });

    const shadowed = await router.request('/assets/objects/i18n');
    expect(shadowed.status).not.toBe(200);
  });
});

describe('StaticAsset controller - byte ranges make a stored object seekable', () => {
  const buildRouter = async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({
      router,
      files: [new File(['0123456789'], 'clip.mp4')],
    });

    return router;
  };

  test('a full request advertises range support', async () => {
    const router = await buildRouter();

    const response = await router.request('/assets/objects/clip.mp4');

    expect(response.status).toBe(200);
    expect(response.headers.get('accept-ranges')).toBe('bytes');
    expect(response.headers.get('content-length')).toBe('10');
  });

  test('a byte range answers 206 with only those bytes', async () => {
    const router = await buildRouter();

    const response = await router.request('/assets/objects/clip.mp4', {
      headers: { range: 'bytes=2-5' },
    });

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(response.headers.get('content-length')).toBe('4');
    const result = await response.text();
    expect(result).toBe('2345');
  });

  test('an open-ended range runs to the last byte', async () => {
    const router = await buildRouter();

    const response = await router.request('/assets/objects/clip.mp4', {
      headers: { range: 'bytes=7-' },
    });

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 7-9/10');
    const result = await response.text();
    expect(result).toBe('789');
  });

  /** `bytes=-3` is the LAST three bytes, not the first three - reading it the other way serves wrong data. */
  test('a suffix range counts back from the end', async () => {
    const router = await buildRouter();

    const response = await router.request('/assets/objects/clip.mp4', {
      headers: { range: 'bytes=-3' },
    });

    expect(response.status).toBe(206);
    expect(response.headers.get('content-range')).toBe('bytes 7-9/10');
    const result = await response.text();
    expect(result).toBe('789');
  });

  const ignoredRanges = ['bytes=20-30', 'bytes=5-2', 'lines=1-2', 'bytes=abc'];

  test.each(ignoredRanges)('an unusable range %s serves the whole object', async (header) => {
    const router = await buildRouter();

    const response = await router.request('/assets/objects/clip.mp4', {
      headers: { range: header },
    });

    expect(response.status).toBe(200);
    const result = await response.text();
    expect(result).toBe('0123456789');
  });
});

describe('StaticAsset controller - validators answer 304 without reading the object', () => {
  const OBJECT_PATH = '/assets/objects/clip.mp4';

  const buildRouter = async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({ router, files: [new File(['0123456789'], 'clip.mp4')] });
    const first = await router.request(OBJECT_PATH);
    const etag = first.headers.get(HTTP.Headers.ETAG) ?? '';

    return { helper, router, etag, first };
  };

  const streamCalls = (helper: FakeStorageHelper) => {
    return helper.calls.filter((call) => {
      return call.method === 'getObjectStream';
    }).length;
  };

  test('a response carries a quoted ETag and Last-Modified from the stat', async () => {
    const { first, etag } = await buildRouter();

    expect(etag).toMatch(/^"fake-etag-\d+"$/);
    expect(first.headers.get(HTTP.Headers.LAST_MODIFIED)).toBe('Mon, 01 Jan 2024 00:00:00 GMT');
    expect(first.headers.get(HTTP.Headers.CACHE_CONTROL)).toBeNull();
  });

  test('a matching If-None-Match answers 304 and never reads the object', async () => {
    const { helper, router, etag } = await buildRouter();
    const before = streamCalls(helper);

    const response = await router.request(OBJECT_PATH, {
      headers: { [HTTP.Headers.IF_NONE_MATCH]: etag },
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_3.NotModified);
    const text = await response.text();
    expect(text).toBe('');
    expect(response.headers.get(HTTP.Headers.ETAG)).toBe(etag);
    expect(streamCalls(helper)).toBe(before);
  });

  test('weak comparison, a list and * all match', async () => {
    const { router, etag } = await buildRouter();

    for (const value of [`W/${etag}`, `"other", ${etag}`, '*']) {
      const response = await router.request(OBJECT_PATH, {
        headers: { [HTTP.Headers.IF_NONE_MATCH]: value },
      });
      expect(response.status).toBe(HTTP.ResultCodes.RS_3.NotModified);
    }
  });

  test('a different ETag serves the object', async () => {
    const { router } = await buildRouter();

    const response = await router.request(OBJECT_PATH, {
      headers: { [HTTP.Headers.IF_NONE_MATCH]: '"stale"' },
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
    const text = await response.text();
    expect(text).toBe('0123456789');
  });

  test('If-Modified-Since answers 304 when the object is not newer, 200 when it is', async () => {
    const { router } = await buildRouter();

    const current = await router.request(OBJECT_PATH, {
      headers: { [HTTP.Headers.IF_MODIFIED_SINCE]: 'Mon, 01 Jan 2024 00:00:00 GMT' },
    });
    const stale = await router.request(OBJECT_PATH, {
      headers: { [HTTP.Headers.IF_MODIFIED_SINCE]: 'Sun, 31 Dec 2023 00:00:00 GMT' },
    });

    expect(current.status).toBe(HTTP.ResultCodes.RS_3.NotModified);
    expect(stale.status).toBe(HTTP.ResultCodes.RS_2.Ok);
  });

  test('If-None-Match decides alone: a stale tag beats a current date', async () => {
    const { router } = await buildRouter();

    const response = await router.request(OBJECT_PATH, {
      headers: {
        [HTTP.Headers.IF_NONE_MATCH]: '"stale"',
        [HTTP.Headers.IF_MODIFIED_SINCE]: 'Mon, 01 Jan 2024 00:00:00 GMT',
      },
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_2.Ok);
  });

  test('a backend ETag without quotes is sent quoted', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });
    await uploadFiles({ router, files: [new File(['x'], 'clip.mp4')] });

    helper.getStat = async () => {
      return {
        size: 1,
        metadata: {},
        etag: 'abc',
      };
    };

    const response = await router.request(OBJECT_PATH);

    expect(response.headers.get(HTTP.Headers.ETAG)).toBe('"abc"');
    expect(response.headers.get(HTTP.Headers.LAST_MODIFIED)).toBeNull();
  });
});

const MB = 1024 * 1024;

describe('the upload route refuses a file over maxSize', () => {
  /** Without a ceiling the ordinary upload accepted any size, while `directUpload` had one all along. */
  test('a file over the ceiling is refused with 413, and nothing is stored', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { maxSize: { value: 16, unit: SizeUnits.BYTE } },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'.repeat(64)], 'big.png', { type: 'image/png' })],
    });

    expect(response.status).toBe(413);
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key: 'big.png' } })).toBe(
      false,
    );
  });

  test('a file at the ceiling is accepted', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { maxSize: { value: 16, unit: SizeUnits.BYTE } },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'.repeat(16)], 'ok.png', { type: 'image/png' })],
    });

    expect(response.status).toBe(200);
  });

  /** The per-file ceiling is not a ceiling on the whole body: two 3 MB files under a 5 MB `maxSize` pass. */
  test('two files under maxSize pass although together they exceed it', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { maxSize: { value: 5 * MB, unit: SizeUnits.BYTE } },
    });

    const response = await uploadFiles({
      router,
      files: [
        new File([new Uint8Array(3 * MB)], 'a.png', { type: 'image/png' }),
        new File([new Uint8Array(3 * MB)], 'b.png', { type: 'image/png' }),
      ],
    });

    expect(response.status).toBe(200);
  });

  test('one file over maxSize is refused in the handler, with the file named', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { maxSize: { value: 5 * MB, unit: SizeUnits.BYTE } },
    });

    const response = await uploadFiles({
      router,
      files: [new File([new Uint8Array(6 * MB)], 'big.png', { type: 'image/png' })],
    });

    expect(response.status).toBe(413);
    const result = await response.json();
    expect(JSON.stringify(result)).toContain('big.png');
  });

  /** A body declaring more than `maxFiles x maxSize` plus framing is refused before it is read. */
  test('a declared content-length over the whole-body limit is refused before parsing', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: { maxSize: { value: 16, unit: SizeUnits.BYTE }, maxFiles: 2 },
    });

    const boundary = '----ignis-test-boundary';
    const body =
      `--${boundary}\r\n` +
      'content-disposition: form-data; name="files"; filename="big.png"\r\n' +
      'content-type: image/png\r\n\r\n' +
      'x'.repeat(64) +
      `\r\n--${boundary}--\r\n`;

    const response = await router.request('/assets/objects', {
      method: 'POST',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'content-length': String(10 * MB),
      },
      body,
    });

    expect(response.status).toBe(413);
    expect(
      helper.calls.some((call) => {
        return call.method === 'upload';
      }),
    ).toBe(false);
  });

  /** The ceiling is opt-in: an application that sets nothing keeps the behaviour it had. */
  test('with no maxSize a large file still uploads', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    const response = await uploadFiles({
      router,
      files: [new File(['x'.repeat(4096)], 'huge.png', { type: 'image/png' })],
    });

    expect(response.status).toBe(200);
  });
});

describe('the upload labels carry a display order', () => {
  /** Ordering is per principal - the images of one product, not of the whole table. */
  test('sequence reaches the row as a number', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mountAssetController({
      helper,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      labels: { principalType: 'Product', principalId: '42', sequence: '3' },
    });

    expect(created[0]).toMatchObject({ principalType: 'Product', sequence: 3 });
  });

  /** Absent leaves the column default, so a row nobody ordered looks like a legacy one. */
  test('with no sequence the column is left alone', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mountAssetController({
      helper,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      labels: { principalType: 'Product', principalId: '42' },
    });

    expect(created[0].sequence).toBeUndefined();
  });
});

describe('labels travel in the body, and a label in the URL is ignored', () => {
  const captureRepository = (created: Array<Record<string, unknown>>) => {
    return {
      create: async (opts: { data: Record<string, unknown> }) => {
        created.push(opts.data);

        return { count: 1, data: { id: 'meta-1', ...opts.data } };
      },
    } as never;
  };

  test('a label in the query changes nothing: the upload succeeds and the row carries none', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mountAssetController({
      helper,
      metaLink: { repository: captureRepository(created) },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      uploadPath: '/assets/objects?principalType=Product&principalId=42',
    });

    expect(response.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0].principalType).toBeUndefined();
    expect(created[0].principalId).toBeUndefined();
  });

  test('the same labels in the body are recorded', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mountAssetController({
      helper,
      metaLink: { repository: captureRepository(created) },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      labels: { principalType: 'Product', principalId: '42', sequence: '3' },
    });

    expect(response.status).toBe(200);
    expect(created[0]).toMatchObject({ principalType: 'Product', principalId: '42', sequence: 3 });
  });

  test('a sequence that is not an integer is a validation error, and nothing is stored', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mountAssetController({
      helper,
      metaLink: { repository: captureRepository(created) },
    });

    const response = await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      labels: { principalType: 'Product', sequence: '3.5' },
    });

    expect(response.status).toBe(422);
    expect(created).toEqual([]);
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  test('RECREATE_METALINK ignores a label in the query, so the refreshed row keeps its own', async () => {
    const helper = new FakeStorageHelper();
    const metaLinkRepository = new FakeMetaLinkRepository();
    const router = await mountAssetController({
      helper,
      metaLink: { repository: metaLinkRepository },
    });

    await uploadFiles({
      router,
      files: [new File(['x'], 'a.png', { type: 'image/png' })],
      labels: { principalId: '7' },
    });

    const response = await router.request('/assets/meta-links/a.png?principalId=42', {
      method: 'PUT',
    });

    expect(response.status).toBe(200);
    expect(
      metaLinkRepository.rows.map((row) => {
        return row['principalId'];
      }),
    ).toEqual(['7']);
  });
});

describe('StaticAsset controller - the folder is checked by the storage helper', () => {
  const mountPlain = async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper });

    return { helper, router };
  };

  test.each([
    ['a traversal', '../escape'],
    ['a segment the storage cannot hold', 'a;b'],
  ])(
    '%s is core.storage.folder_path_invalid, and nothing is written',
    async (_label, folderPath) => {
      const { helper, router } = await mountPlain();

      const response = await uploadFiles({
        router,
        files: [new File(['one'], 'a.jpg', { type: 'image/jpeg' })],
        labels: { folderPath },
      });

      expect(response.status).toBe(400);
      const body = await readJSON(response);
      expect(body.normalized?.code).toBe('core.storage.folder_path_invalid');
      expect(
        helper.calls.filter((call) => {
          return call.method === 'writeObject';
        }),
      ).toEqual([]);
    },
  );

  test('a folder deeper than maxFolderDepth is core.storage.folder_depth_exceeded', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, maxFolderDepth: 2 });

    const response = await uploadFiles({
      router,
      files: [new File(['one'], 'a.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'a/b/c' },
    });

    expect(response.status).toBe(400);
    const body = await readJSON(response);
    expect(body.normalized?.code).toBe('core.storage.folder_depth_exceeded');
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  /** The prefix's own folders are configuration: the caller still gets `maxFolderDepth`, and an over-deep folder keeps its code. */
  test('under a keyPrefix, a folder deeper than maxFolderDepth is still core.storage.folder_depth_exceeded', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      keyPrefix: 'a/b/',
      maxFolderDepth: 2,
    });

    const response = await uploadFiles({
      router,
      files: [new File(['one'], 'a.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'x/y/z' },
    });

    expect(response.status).toBe(400);
    const body = await readJSON(response);
    expect(body.normalized?.code).toBe('core.storage.folder_depth_exceeded');
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  test('under a keyPrefix, a folder at maxFolderDepth is accepted and lands inside the scope', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      keyPrefix: 'a/b/',
      maxFolderDepth: 2,
    });

    const response = await uploadFiles({
      router,
      files: [new File(['one'], 'a.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'x/y' },
    });

    expect(response.status).toBe(200);
    const writes = helper.calls.filter((call) => {
      return call.method === 'writeObject';
    });
    expect(writes).toHaveLength(1);
  });

  test('a folder at the cap is accepted', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, maxFolderDepth: 2 });

    const response = await uploadFiles({
      router,
      files: [new File(['one'], 'a.jpg', { type: 'image/jpeg' })],
      labels: { folderPath: 'a/b' },
    });

    expect(response.status).toBe(200);
  });
});

describe('StaticAsset controller - the part limit', () => {
  const make = (count: number) => {
    return Array.from({ length: count }, (_unused, index) => {
      return new File([`file-${index}`], `f${index}.jpg`, { type: 'image/jpeg' });
    });
  };

  test('more files than serverUpload.maxFiles is refused with 413, and nothing is written', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({ helper, serverUpload: { maxFiles: 3 } });

    const response = await uploadFiles({ router, files: make(4) });

    expect(response.status).toBe(413);
    expect(
      helper.calls.filter((call) => {
        return call.method === 'writeObject';
      }),
    ).toEqual([]);
  });

  test('the default limit is 20 parts, and a request within it still uploads', async () => {
    const router = await mountAssetController({ helper: new FakeStorageHelper() });

    const tooMany = await uploadFiles({ router, files: make(21) });
    const allowed = await uploadFiles({ router, files: make(20) });

    expect(tooMany.status).toBe(413);
    expect(allowed.status).toBe(200);
  });
});

describe('serverUpload limits that follow the request', () => {
  const planOf = (context: { req: { header(name: string): string | undefined } }) => {
    return context.req.header('x-plan');
  };

  const send = (opts: { router: OpenAPIHono; plan: string; files: File[] }) => {
    const formData = new FormData();

    for (const file of opts.files) {
      formData.append('files', file);
    }

    return opts.router.request('/assets/objects', {
      method: 'POST',
      headers: { 'x-plan': opts.plan },
      body: formData,
    });
  };

  const file = (length: number, name = 'a.png') => {
    return new File(['x'.repeat(length)], name, { type: 'image/png' });
  };

  const serverUpload: TStaticAssetServerUploadOptions = {
    maxSize: async ({ context }) => {
      return planOf(context) === 'pro'
        ? { value: 64, unit: SizeUnits.BYTE }
        : { value: 16, unit: SizeUnits.BYTE };
    },
    maxFiles: ({ context }) => {
      return planOf(context) === 'pro' ? 3 : 1;
    },
  };

  test('the size limit is the one of this caller', async () => {
    const router = await mountAssetController({ helper: new FakeStorageHelper(), serverUpload });

    const result = await send({ router, plan: 'free', files: [file(32)] });
    expect(result.status).toBe(413);
    const result2 = await send({ router, plan: 'pro', files: [file(32)] });
    expect(result2.status).toBe(200);
  });

  test('the file count is the one of this caller', async () => {
    const router = await mountAssetController({ helper: new FakeStorageHelper(), serverUpload });
    const two = [file(4, 'a.png'), file(4, 'b.png')];

    const result3 = await send({ router, plan: 'free', files: two });
    expect(result3.status).toBe(413);
    const result4 = await send({ router, plan: 'pro', files: two });
    expect(result4.status).toBe(200);
  });

  test('a resolver runs once per request, though the body limit and the handler both read it', async () => {
    let calls = 0;
    const router = await mountAssetController({
      helper: new FakeStorageHelper(),
      serverUpload: {
        maxSize: () => {
          calls += 1;

          return { value: 64, unit: SizeUnits.BYTE };
        },
      },
    });

    const response = await send({ router, plan: 'x', files: [file(4)] });

    expect(response.status).toBe(200);
    expect(calls).toBe(1);
  });

  test('a promise of a size is read as a plain one', async () => {
    const router = await mountAssetController({
      helper: new FakeStorageHelper(),
      serverUpload: { maxSize: Promise.resolve({ value: 16, unit: SizeUnits.BYTE }) },
    });

    const result5 = await send({ router, plan: 'x', files: [file(32)] });
    expect(result5.status).toBe(413);
    const result6 = await send({ router, plan: 'x', files: [file(16)] });
    expect(result6.status).toBe(200);
  });

  test('a resolver that throws answers the client with its own error, and nothing is stored', async () => {
    const helper = new FakeStorageHelper();
    const router = await mountAssetController({
      helper,
      serverUpload: {
        maxSize: () => {
          throw getError({ message: 'Plan is over its quota', statusCode: 403 });
        },
      },
    });

    const response = await send({ router, plan: 'free', files: [file(4)] });

    expect(response.status).toBe(403);
    const result7 = await response.json();
    expect(JSON.stringify(result7)).toContain('Plan is over its quota');
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key: 'a.png' } })).toBe(false);
  });

  test('a resolver that answers a malformed size is refused, not read as no limit', async () => {
    const router = await mountAssetController({
      helper: new FakeStorageHelper(),
      serverUpload: {
        maxSize: () => {
          return JSON.parse('{"unit":"parsec","value":1}');
        },
      },
    });

    const response = await send({ router, plan: 'free', files: [file(4)] });
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('serverUpload.maxSize');
  });
});
