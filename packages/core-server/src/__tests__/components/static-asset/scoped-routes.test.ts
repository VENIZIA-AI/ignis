import { SizeUnits } from '@venizia/ignis-helpers/common';
import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { StaticAssetControllerFactory } from '#src/components/static-asset/controller/index';
import { MetaLinkRecreateActions } from '#src/components/static-asset/common/index';
import type {
  TMetaLinkConfig,
  TStaticAssetDirectUploadOptions,
  TStaticAssetEntry,
  TStaticAssetRoutes,
  TStaticAssetServerUploadOptions,
} from '#src/components/static-asset/common/index';
import { MetadataRegistry } from '@venizia/ignis-kernel';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports } from '@venizia/ignis-kernel';
import type { OpenAPIHono } from '@hono/zod-openapi';
import { StorageTypes } from '@venizia/ignis-helpers';
import type { TTableInsert } from '@venizia/ignis-connectors/postgres';
import type { TMetaLinkSchema } from '#src/components/static-asset/models/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { HTTP } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { readJSON } from '../../helpers/json-shape.ts';
import { FakeMetaLinkRepository } from './fake-meta-link.repository.ts';
import { buildDirectUploadServices } from './direct-upload-services.ts';
import { FakeStorageHelper } from './fake-storage.helper.ts';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  path: { base: '/', isStrict: false },
  transports: [ControllerTransports.REST],
};

const OBJECT_NOT_FOUND_CODE = 'core.storage.object_not_found';

class ScopedAssetApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'scoped-asset-app', version: '0.0.0', description: '' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

/** The component reads `repository` through `Resolver.resolveValueAsync`, so a resolver is the form a test hands it. */
const toRepositoryResolver = (opts: {
  repository: FakeMetaLinkRepository;
}): TMetaLinkConfig['repository'] => {
  const resolveRepository = (): FakeMetaLinkRepository => {
    return opts.repository;
  };

  return resolveRepository;
};

type TCreateMetaLinkOptions = Parameters<NonNullable<TMetaLinkConfig['createMetaLink']>>[0];

/** The row a `createMetaLink` hook writes for one upload. */
const insertFor = (opts: TCreateMetaLinkOptions): TTableInsert<TMetaLinkSchema> => {
  return {
    bucketName: opts.uploadResult.bucket.name,
    objectName: opts.uploadResult.object.key,
    link: opts.uploadResult.link,
    mimetype: opts.uploadResult.object.contentType,
    size: opts.uploadResult.object.size,
    storageType: StorageTypes.BUN_S3,
  };
};

const toMetaLinkConfig = (opts: {
  repository: FakeMetaLinkRepository;
  createMetaLink?: TMetaLinkConfig['createMetaLink'];
}): TMetaLinkConfig => {
  return {
    repository: toRepositoryResolver({ repository: opts.repository }),
    createMetaLink: opts.createMetaLink,
  };
};

const mount = async (opts: {
  helper: FakeStorageHelper;
  entry?: {
    keyPrefix?: string;
    rawObjectPath?: boolean;
    routes?: TStaticAssetRoutes;
    directUpload?: Omit<TStaticAssetDirectUploadOptions, 'validation'>;
  };
  serverUpload?: TStaticAssetServerUploadOptions;
  metaLink?: TMetaLinkConfig;
}): Promise<OpenAPIHono> => {
  MetadataRegistry.getInstance().clearAll();
  const application = new ScopedAssetApplication({
    scope: 'ScopedAssetApp',
    config: TEST_CONFIGS,
  });
  application.init();

  const { keyPrefix, rawObjectPath, routes, directUpload } = opts.entry ?? {};
  const base = {
    basePath: '/assets',
    bucket: 'images',
    helper: opts.helper as never,
    rawObjectPath,
    routes,
    serverUpload: { use: true as const, ...opts.serverUpload },
    metaLink: opts.metaLink ? { use: true as const, ...opts.metaLink } : { use: false as const },
  };
  const entry: TStaticAssetEntry =
    keyPrefix !== undefined && directUpload
      ? {
          ...base,
          keyPrefix,
          directUpload: { use: true, ...directUpload, validation: { use: false } },
        }
      : { ...base, keyPrefix, directUpload: { use: false } };

  application.controller(
    StaticAssetControllerFactory.build({
      key: 'scoped',
      entry,
      ...buildDirectUploadServices({ key: 'scoped', entry }),
    }),
  );
  await application['registerControllers']();

  const server = application.getServer() as OpenAPIHono;
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

const upload = (opts: {
  router: OpenAPIHono;
  fileName?: string;
  labels?: Record<string, string>;
}) => {
  const form = new FormData();
  form.append('files', new File(['hello'], opts.fileName ?? 'photo.jpg', { type: 'image/jpeg' }));

  const labelEntries = Object.entries(opts.labels ?? {});

  for (const [key, value] of labelEntries) {
    form.append(key, value);
  }

  return opts.router.request('/assets/objects', { method: 'POST', body: form });
};

const objectPath = (opts: { route: string; key: string }) => {
  return `/assets/${opts.route}/${encodeURIComponent(opts.key)}`;
};

const storageMethods = (helper: FakeStorageHelper) => {
  return helper.calls.map((call) => {
    return call.method;
  });
};

describe('a route can be switched off one by one', () => {
  test('a route switched off is left unregistered, and the storage is never asked', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg' });
    const router = await mount({
      helper,
      entry: { routes: { deleteObject: { use: false } } },
    });

    const response = await router.request(objectPath({ route: 'objects', key: 'photo.jpg' }), {
      method: 'DELETE',
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
    expect(storageMethods(helper)).not.toContain('removeObject');
    expect(helper.hasObject({ bucket: { name: 'images' }, object: { key: 'photo.jpg' } })).toBe(
      true,
    );
  });

  test('the other routes stay registered, and a route switched on changes nothing', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const router = await mount({
      helper,
      entry: {
        routes: { deleteObject: { use: false }, getObjectByName: { use: true } },
      },
    });

    const response = await router.request(objectPath({ route: 'objects', key: 'photo.jpg' }));

    expect(response.status).toBe(200);
  });

  test('every switchable route honours it, recreate included', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      metaLink: toMetaLinkConfig({ repository: new FakeMetaLinkRepository() }),
      entry: {
        routes: {
          listObjects: { use: false },
          upload: { use: false },
          recreateMetaLink: { use: false },
        },
      },
    });

    const list = await router.request('/assets/objects');
    const uploaded = await router.request('/assets/objects', {
      method: 'POST',
      body: new FormData(),
    });
    const recreated = await router.request('/assets/meta-links/a.png', { method: 'PUT' });

    expect([list.status, uploaded.status, recreated.status]).toEqual([404, 404, 404]);
    expect(helper.calls).toEqual([]);
  });
});

describe('controller.keyPrefix scopes every key the controller touches', () => {
  const seedBoth = (helper: FakeStorageHelper) => {
    helper.seedObject({ bucket: 'images', key: 'tenant-a/photo.jpg', mimetype: 'image/jpeg' });
    helper.seedObject({ bucket: 'images', key: 'tenant-b/photo.jpg', mimetype: 'image/jpeg' });
    helper.seedObject({ bucket: 'images', key: 'tenant-ab/photo.jpg', mimetype: 'image/jpeg' });
  };

  for (const [route, method] of [
    ['objects', 'GET'],
    ['download', 'GET'],
    ['objects', 'DELETE'],
    ['meta-links', 'PUT'],
  ] as const) {
    test(`${method} /${route} answers 404 for a key outside the prefix, never touching storage`, async () => {
      const helper = new FakeStorageHelper();
      seedBoth(helper);
      const router = await mount({
        helper,
        entry: { keyPrefix: 'tenant-a' },
        metaLink: toMetaLinkConfig({ repository: new FakeMetaLinkRepository() }),
      });

      const response = await router.request(objectPath({ route, key: 'tenant-b/photo.jpg' }), {
        method,
      });

      expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
      const result = await response.json();
      expect(JSON.stringify(result)).toContain(OBJECT_NOT_FOUND_CODE);
      expect(helper.calls).toEqual([]);
      expect(
        helper.hasObject({ bucket: { name: 'images' }, object: { key: 'tenant-b/photo.jpg' } }),
      ).toBe(true);
    });
  }

  test('a prefix without its slash does not own a sibling that merely starts the same', async () => {
    const helper = new FakeStorageHelper();
    seedBoth(helper);
    const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

    const response = await router.request(
      objectPath({ route: 'objects', key: 'tenant-ab/photo.jpg' }),
    );

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.NotFound);
  });

  test('a key inside the prefix is served as before', async () => {
    const helper = new FakeStorageHelper();
    seedBoth(helper);
    const router = await mount({ helper, entry: { keyPrefix: '/tenant-a/' } });

    const response = await router.request(
      objectPath({ route: 'objects', key: 'tenant-a/photo.jpg' }),
    );

    expect(response.status).toBe(200);
  });

  test('the prefix does not count against maxFolderDepth: the caller keeps its own depth', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, entry: { keyPrefix: 'inventory/material-images' } });

    const uploaded = await upload({ router, labels: { folderPath: 'shop' } });
    const uploadedBody = await uploaded.json();
    const [result] = uploadedBody as Array<{ object: { key: string } }>;
    const served = await router.request(objectPath({ route: 'objects', key: result.object.key }));

    expect(result.object.key).toMatch(
      /^inventory\/material-images\/shop\/[0-9a-f-]{36}\/photo\.jpg$/,
    );
    expect(served.status).toBe(200);
  });

  test('listObjects without a prefix lists only the scope', async () => {
    const helper = new FakeStorageHelper();
    seedBoth(helper);
    const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

    const response = await router.request('/assets/objects');
    const result = await response.json();
    const names = (result as Array<{ name: string }>).map((item) => {
      return item.name;
    });

    expect(names).toEqual(['tenant-a/photo.jpg']);
  });

  test('listObjects narrows a wider prefix to the scope and keeps a narrower one', async () => {
    const helper = new FakeStorageHelper();
    seedBoth(helper);
    const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

    await router.request('/assets/objects?prefix=tenant');
    await router.request(`/assets/objects?prefix=${encodeURIComponent('tenant-a/pho')}`);

    const prefixes = helper.calls
      .filter((call) => {
        return call.method === 'listObjects';
      })
      .map((call) => {
        return call.args['prefix'];
      });
    expect(prefixes).toEqual(['tenant-a/', 'tenant-a/pho']);
  });

  test('listObjects outside the scope is empty, and the storage is never asked', async () => {
    const helper = new FakeStorageHelper();
    seedBoth(helper);
    const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

    const response = await router.request('/assets/objects?prefix=tenant-b/');

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toEqual([]);
    expect(helper.calls).toEqual([]);
  });

  test('the default upload key is placed under the prefix', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

    const response = await upload({ router, labels: { folderPath: 'photos' } });
    const responseBody = await response.json();
    const [result] = responseBody as Array<{ object: { key: string } }>;

    expect(result.object.key).toMatch(/^tenant-a\/photos\/[0-9a-f-]{36}\/photo\.jpg$/);
  });

  test('serverUpload.objectKey is offered the scoped default and may return a key inside the prefix', async () => {
    const helper = new FakeStorageHelper();
    const offered: string[] = [];
    const router = await mount({
      helper,
      entry: { keyPrefix: 'tenant-a' },
      serverUpload: {
        objectKey: ({ defaultKey }) => {
          offered.push(defaultKey);

          return 'tenant-a/generated.jpg';
        },
      },
    });

    const response = await upload({ router });
    const responseBody = await response.json();
    const [result] = responseBody as Array<{ object: { key: string } }>;

    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatch(/^tenant-a\/[0-9a-f-]{36}\/photo\.jpg$/);
    expect(result.object.key).toBe('tenant-a/generated.jpg');
  });

  test('a serverUpload.objectKey key outside the prefix is refused, and nothing is written', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      entry: { keyPrefix: 'tenant-a' },
      serverUpload: {
        objectKey: () => {
          return 'tenant-b/escaped.jpg';
        },
      },
    });

    const response = await upload({ router });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    const result = await response.json();
    expect(JSON.stringify(result)).toContain('core.static_asset.object_key_out_of_scope');
    expect(storageMethods(helper)).not.toContain('writeObject');
  });

  test('a batch with one key inside and one outside the prefix stores nothing', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      entry: { keyPrefix: 'tenant-a' },
      serverUpload: {
        objectKey: ({ file, defaultKey }) => {
          return file.originalName === 'second.jpg' ? 'tenant-b/second.jpg' : defaultKey;
        },
      },
    });

    const form = new FormData();
    form.append('files', new File(['one'], 'first.jpg', { type: 'image/jpeg' }));
    form.append('files', new File(['two'], 'second.jpg', { type: 'image/jpeg' }));
    const response = await router.request('/assets/objects', { method: 'POST', body: form });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    const result = await response.json();
    expect(JSON.stringify(result)).toContain('core.static_asset.object_key_out_of_scope');
    expect(storageMethods(helper)).not.toContain('writeObject');
    expect(
      helper.hasObject({ bucket: { name: 'images' }, object: { key: 'tenant-a/first.jpg' } }),
    ).toBe(false);
  });

  test('a second objectKey that ignores the default and lands outside the prefix is refused the same way', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      entry: { keyPrefix: 'tenant-a' },
      serverUpload: {
        objectKey: () => {
          return 'elsewhere.jpg';
        },
      },
    });

    const response = await upload({ router });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
    expect(storageMethods(helper)).not.toContain('writeObject');
  });

  test('a direct upload lands under the prefix, and the policy only covers it', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      entry: {
        keyPrefix: 'tenant-a',
        directUpload: {
          authorize: () => {
            return true;
          },
          resolvers: {
            owner: () => {
              return 'user-a';
            },
          },
          secretKey: 'a-secret',
          maxSize: { value: 1024, unit: SizeUnits.BYTE },
        },
      },
    });

    const policyResponse = await router.request('/assets/upload-policy', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ files: [{ fileName: 'a.png' }] }),
    });
    const policyBody = await policyResponse.json();
    const [policy] = policyBody as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'images', key: policy.objectName });

    const commitResponse = await router.request('/assets/upload-commit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ commitToken: policy.commitToken }),
    });
    const result = await commitResponse.json();
    const committed = result as { object: { key: string } };

    expect(policy.objectName).toStartWith('pending/tenant-a/');
    expect(
      helper.calls.find((call) => {
        return call.method === 'presignPost';
      })?.args['key'],
    ).toBe(policy.objectName);
    expect(committed.object.key).toStartWith('tenant-a/');
  });

  test('with the default naming, a name carrying a slash is refused exactly as without a prefix', async () => {
    const answers: Array<{ status: number; text: string; methods: string[] }> = [];

    for (const controller of [{ keyPrefix: 'tenant-a' }, {}]) {
      const helper = new FakeStorageHelper();
      const router = await mount({ helper, entry: controller });

      const response = await upload({ router, fileName: 'evil/x.jpg' });
      const result = await response.json();
      answers.push({
        status: response.status,
        text: JSON.stringify(result),
        methods: storageMethods(helper),
      });
    }

    for (const answer of answers) {
      expect(answer.status).toBe(HTTP.ResultCodes.RS_4.BadRequest);
      expect(answer.text).toContain('Invalid original file name');
      expect(answer.methods).not.toContain('writeObject');
    }
  });

  test('a naming hook still decides the key from a name carrying a slash', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      entry: { keyPrefix: 'tenant-a' },
      serverUpload: {
        objectKey: () => {
          return 'tenant-a/generated.jpg';
        },
      },
    });

    const response = await upload({ router, fileName: 'evil/x.jpg' });

    expect(response.status).toBe(200);
  });

  /** A tenant-b object is seeded under both; the scope must never let a request reach it. */
  const touchesTenantB = (helper: FakeStorageHelper) => {
    return helper.calls.some((call) => {
      return JSON.stringify(call.args).includes('tenant-b');
    });
  };

  for (const [path, status] of [
    ['tenant-a/photo.jpg', 200],
    ['tenant-a%2Fphoto.jpg', 200],
    ['tenant-b/photo.jpg', 404],
    ['tenant-a/../tenant-b/photo.jpg', 404],
    ['tenant-a/%2e%2e/tenant-b/photo.jpg', 404],
    ['/tenant-a/photo.jpg', 404],
    ['TENANT-A/photo.jpg', 404],
    ['tenant-a%2F..%2Ftenant-b%2Fphoto.jpg', 400],
    ['tenant-a//photo.jpg', 400],
  ] as const) {
    test(`rawObjectPath: GET /objects/${path} answers ${status}, never reaching another tenant`, async () => {
      const helper = new FakeStorageHelper();
      seedBoth(helper);
      const router = await mount({
        helper,
        entry: { keyPrefix: 'tenant-a', rawObjectPath: true },
      });

      const response = await router.request(`/assets/objects/${path}`);

      expect(response.status).toBe(status);
      expect(touchesTenantB(helper)).toBe(false);
    });
  }

  for (const [key, status] of [
    ['tenant-a/../tenant-b/photo.jpg', 400],
    ['/tenant-a/photo.jpg', 404],
    ['tenant-a/%2F../tenant-b/photo.jpg', 400],
  ] as const) {
    test(`encoded path: the key ${key} answers ${status}, never reaching another tenant`, async () => {
      const helper = new FakeStorageHelper();
      seedBoth(helper);
      const router = await mount({ helper, entry: { keyPrefix: 'tenant-a' } });

      const response = await router.request(objectPath({ route: 'objects', key }));

      expect(response.status).toBe(status);
      expect(touchesTenantB(helper)).toBe(false);
    });
  }

  for (const keyPrefix of ['', '/', 'a/../b', 'tenant;a']) {
    test(`an unusable keyPrefix '${keyPrefix}' is refused when the controller is defined`, () => {
      expect(() => {
        return StaticAssetControllerFactory.build({
          key: 'badScope',
          entry: {
            basePath: '/assets',
            bucket: 'images',
            keyPrefix,
            serverUpload: { use: true },
            directUpload: { use: false },
            metaLink: { use: false },
            helper: new FakeStorageHelper() as never,
          },
        });
      }).toThrow('[BadScopeController] keyPrefix must be');
    });
  }
});

describe('serverUpload.maxSize refuses a declared length before the body is read', () => {
  /** A body that counts how often it was pulled: zero means nothing buffered it. */
  const countingBody = () => {
    const state = { pulled: 0 };
    // highWaterMark 0: the stream pulls only when something reads it, never to fill its own queue.
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          state.pulled += 1;
          controller.enqueue(new TextEncoder().encode('--b\r\n\r\n--b--\r\n'));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );

    return { state, body };
  };

  test('an oversized content-length is a 413 and the body is never pulled', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      serverUpload: { maxSize: { value: 16, unit: SizeUnits.BYTE } },
    });
    const { state, body } = countingBody();

    const response = await router.request('/assets/objects', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=b', 'content-length': '999999' },
      body,
      duplex: 'half',
    } satisfies RequestInit & { duplex: 'half' });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.ContentTooLarge);
    const result = await response.json();
    expect(JSON.stringify(result)).toContain('core.request.body_too_large');
    expect(state.pulled).toBe(0);
  });

  test("the application's own upload middleware still runs first", async () => {
    const helper = new FakeStorageHelper();
    const seen: string[] = [];
    const router = await mount({
      helper,
      serverUpload: { maxSize: { value: 16, unit: SizeUnits.BYTE } },
      entry: {
        routes: {
          upload: {
            use: true,
            middleware: async (_context, next) => {
              seen.push('application');
              await next();
            },
          },
        },
      },
    });

    const response = await router.request('/assets/objects', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=b', 'content-length': '999999' },
      body: 'x',
    });

    expect(response.status).toBe(HTTP.ResultCodes.RS_4.ContentTooLarge);
    expect(seen).toEqual(['application']);
  });
});

describe('recreate-metalink refreshes every row of the pair, or creates one the upload way', () => {
  const seedRows = (repository: FakeMetaLinkRepository) => {
    for (const principalId of ['product-1', 'variant-7']) {
      repository.seed({
        id: principalId,
        bucketName: 'images',
        objectName: 'photo.jpg',
        link: '/old-link',
        mimetype: 'application/octet-stream',
        size: 1,
        etag: 'old-etag',
        storageType: StorageTypes.BUN_S3,
        isSynced: false,
        principalType: 'Product',
        principalId,
        variant: 'thumbnail',
        sequence: 3,
      });
    }
  };

  test('every row gets the stored-object facts and keeps its own labels and storage type', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const repository = new FakeMetaLinkRepository();
    seedRows(repository);
    const router = await mount({ helper, metaLink: toMetaLinkConfig({ repository }) });

    const response = await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });
    const body = await readJSON<{ metaLinks: unknown[] }>(response);

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      action: MetaLinkRecreateActions.REFRESHED,
      count: 2,
    });
    expect(body.metaLinks).toHaveLength(2);

    for (const row of repository.rows) {
      expect(row).toMatchObject({
        link: '/assets/objects/photo.jpg',
        mimetype: 'image/jpeg',
        size: 'seeded'.length,
        etag: expect.stringContaining('fake-etag'),
        isSynced: true,
        storageType: StorageTypes.BUN_S3,
        principalType: 'Product',
        variant: 'thumbnail',
        sequence: 3,
      });
    }

    expect(
      repository.rows.map((row) => {
        return row.principalId;
      }),
    ).toEqual(['product-1', 'variant-7']);
  });

  test('a stat without a content type falls back to the name, as the upload does', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg' });
    helper.statMetadataOverride = {};
    const repository = new FakeMetaLinkRepository();
    seedRows(repository);
    const router = await mount({ helper, metaLink: toMetaLinkConfig({ repository }) });

    await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });

    expect(repository.rows[0].mimetype).toBe('image/jpeg');
  });

  test('with no row, the createMetaLink hook writes it, exactly as on upload', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const repository = new FakeMetaLinkRepository();
    const hookCalls: TCreateMetaLinkOptions[] = [];
    const router = await mount({
      helper,
      metaLink: toMetaLinkConfig({
        repository,
        createMetaLink: async (hookOptions) => {
          hookCalls.push(hookOptions);

          return repository.create({ data: insertFor(hookOptions) });
        },
      }),
    });

    const response = await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });
    const body = await readJSON<unknown>(response);

    expect(body).toMatchObject({
      success: true,
      action: MetaLinkRecreateActions.CREATED,
      count: 1,
      metaLink: { storageType: StorageTypes.BUN_S3 },
    });
    expect(hookCalls).toHaveLength(1);
    expect(hookCalls[0]).toMatchObject({
      uploadResult: {
        bucket: { name: 'images' },
        object: { key: 'photo.jpg', size: 'seeded'.length, contentType: 'image/jpeg' },
        link: '/assets/objects/photo.jpg',
      },
      fileStat: { size: 'seeded'.length },
      labels: {},
    });
  });

  test('with a createMetaLink hook, the refresh keeps the link and metadata the hook wrote', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const repository = new FakeMetaLinkRepository();
    seedRows(repository);

    for (const row of repository.rows) {
      row.link = 'https://cdn.example.com/photo.jpg';
      row.metadata = { width: 640, height: 480, placeholder: 'LKO2?U%2Tw=w' };
    }

    const router = await mount({
      helper,
      metaLink: toMetaLinkConfig({
        repository,
        createMetaLink: async (hookOptions) => {
          return repository.create({ data: insertFor(hookOptions) });
        },
      }),
    });

    const response = await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });

    expect(response.status).toBe(200);
    expect(repository.updateCalls).toEqual(['updateBy']);

    for (const row of repository.rows) {
      expect(row).toMatchObject({
        link: 'https://cdn.example.com/photo.jpg',
        metadata: { width: 640, height: 480, placeholder: 'LKO2?U%2Tw=w' },
        mimetype: 'image/jpeg',
        size: 'seeded'.length,
        etag: expect.stringContaining('fake-etag'),
        isSynced: true,
      });
    }
  });

  test('without a hook, each row keeps its own metadata keys under the fresh stat', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const repository = new FakeMetaLinkRepository();
    seedRows(repository);
    repository.rows[0].metadata = { width: 640, mimetype: 'application/octet-stream' };
    repository.rows[1].metadata = { caption: 'variant' };
    const router = await mount({ helper, metaLink: toMetaLinkConfig({ repository }) });

    const response = await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });
    const body = await readJSON<unknown>(response);

    expect(body).toMatchObject({ action: MetaLinkRecreateActions.REFRESHED, count: 2 });
    expect(repository.updateCalls).toEqual(['updateBy', 'updateById', 'updateById']);
    expect(repository.rows[0].metadata).toEqual({
      width: 640,
      mimetype: 'image/jpeg',
      'content-type': 'image/jpeg',
    });
    expect(repository.rows[1].metadata).toEqual({
      caption: 'variant',
      mimetype: 'image/jpeg',
      'content-type': 'image/jpeg',
    });
    expect(
      repository.rows.map((row) => {
        return row.link;
      }),
    ).toEqual(['/assets/objects/photo.jpg', '/assets/objects/photo.jpg']);
  });

  test('the OpenAPI document lists the two recreate actions, not any string', async () => {
    const router = await mount({
      helper: new FakeStorageHelper(),
      metaLink: toMetaLinkConfig({ repository: new FakeMetaLinkRepository() }),
    });

    const document = JSON.stringify(
      router.getOpenAPI31Document({ openapi: '3.1.0', info: { title: 'assets', version: '1' } }),
    );

    expect(document).toContain(
      JSON.stringify({
        type: 'string',
        enum: [MetaLinkRecreateActions.REFRESHED, MetaLinkRecreateActions.CREATED],
      }).slice(1, -1),
    );
  });

  test('with no row and no hook, the default row carries the storage type the helper declares', async () => {
    const helper = new FakeStorageHelper();
    helper.seedObject({ bucket: 'images', key: 'photo.jpg', mimetype: 'image/jpeg' });
    const repository = new FakeMetaLinkRepository();
    const router = await mount({ helper, metaLink: toMetaLinkConfig({ repository }) });

    const response = await router.request('/assets/meta-links/photo.jpg', { method: 'PUT' });

    expect(response.status).toBe(200);
    expect(repository.rows).toHaveLength(1);
    expect(repository.rows[0]).toMatchObject({
      bucketName: 'images',
      objectName: 'photo.jpg',
      storageType: StorageTypes.BUN_S3,
      mimetype: 'image/jpeg',
      isSynced: true,
    });
  });
});
