import { getError } from '@venizia/ignis-helpers/core';
import { SizeUnits } from '@venizia/ignis-helpers/common';
import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { StaticAssetControllerFactory } from '#src/components/static-asset/controller/index';
import {
  StaticAssetMetaLinkCodes,
  StaticAssetTokenStages,
} from '#src/components/static-asset/common/index';
import { StaticAssetCommitToken } from '#src/components/static-asset/commit/commit-token';
import type {
  TStaticAssetRoutes,
  TMetaLinkConfig,
  TStaticAssetComponentOptions,
  TStaticAssetEntry,
} from '#src/components/static-asset/common/index';
import type { IAuthorizationSpec } from '@venizia/ignis-kernel';
import { MetadataRegistry } from '@venizia/ignis-kernel';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports } from '@venizia/ignis-kernel';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { buildDirectUploadServices, type TDirectUploadOptions } from './direct-upload-services.ts';
import { FakeStorageHelper } from './fake-storage.helper.ts';

const SECRET = 'a-secret-nobody-else-has';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  path: { base: '/', isStrict: false },
  transports: [ControllerTransports.REST],
};

class DirectUploadApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'direct-upload-app', version: '0.0.0', description: '' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

const mount = async (opts: {
  helper: FakeStorageHelper;
  directUpload: TDirectUploadOptions;
  routes?: TStaticAssetRoutes;
  metaLink?: TMetaLinkConfig;
}): Promise<OpenAPIHono> => {
  MetadataRegistry.getInstance().clearAll();
  const application = new DirectUploadApplication({
    scope: 'DirectUploadApp',
    config: TEST_CONFIGS,
  });
  application.init();

  const entry: TStaticAssetEntry = {
    basePath: '/assets',
    bucket: 'uploads',
    // Direct upload needs a scope of its own: the pending prefix stays outside it.
    keyPrefix: 'files/',
    serverUpload: { use: true },
    directUpload: { use: true, validation: { use: false }, ...opts.directUpload },
    routes: opts.routes,
    metaLink: opts.metaLink ? { use: true, ...opts.metaLink } : { use: false },
    helper: opts.helper as never,
  };

  application.controller(
    StaticAssetControllerFactory.build({
      key: 'direct',
      entry,
      ...buildDirectUploadServices({ key: 'direct', entry }),
    }),
  );
  await application['registerControllers']();

  const server = application.getServer() as OpenAPIHono;
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

const ALLOW: TDirectUploadOptions = {
  authorize: () => {
    return true;
  },
  resolvers: {
    owner: () => {
      return 'user-a';
    },
  },
  secretKey: SECRET,
  maxSize: { value: 1024, unit: SizeUnits.BYTE },
};

const askPolicy = (router: OpenAPIHono, files: unknown[]) => {
  return router.request('/assets/upload-policy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ files }),
  });
};

const commit = (router: OpenAPIHono, commitToken: string, labels: Record<string, unknown> = {}) => {
  return router.request('/assets/upload-commit', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // The labels sit beside the token in the body, not in the URL.
    body: JSON.stringify({ commitToken, ...labels }),
  });
};

describe('the upload-policy route', () => {
  test('it hands back one policy per file, each with the token its commit is claimed with', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const response = await askPolicy(router, [{ fileName: 'a.png' }, { fileName: 'b.png' }]);
    const result = await response.json();
    const policies = result as Array<{ objectName: string; commitToken: string }>;

    expect(response.status).toBe(200);
    expect(policies).toHaveLength(2);
    expect(policies[0].commitToken).toContain('.');
    expect(policies[0].objectName).toStartWith('pending/files/');
  });

  test('a request that names more files than the limit is refused before the storage is asked', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });
    const files = Array.from({ length: 21 }, (_, index) => {
      return { fileName: `f${index}.png` };
    });

    const response = await askPolicy(router, files);

    expect(response.status).toBe(422);
    expect(helper.calls).toHaveLength(0);
  });

  test('exactly the limit is accepted', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });
    const files = Array.from({ length: 20 }, (_, index) => {
      return { fileName: `f${index}.png` };
    });

    const response = await askPolicy(router, files);

    expect(response.status).toBe(200);
  });

  /** The key is generated, never taken from the caller - a key the caller picks is a key it can collide with. */
  test('each policy signs exactly the one pending key it hands back', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const response = await askPolicy(router, [{ fileName: 'a.png' }, { fileName: 'b.png' }]);
    const result = await response.json();
    const policies = result as Array<{ objectName: string; formData: Record<string, string> }>;

    const signed = helper.calls.filter((call) => {
      return call.method === 'presignPost';
    });

    expect(
      signed.map((call) => {
        return call.args['key'];
      }),
    ).toEqual(
      policies.map((policy) => {
        return policy.objectName;
      }),
    );
    expect(policies[0].objectName).toStartWith('pending/files/');
    expect(policies[0].objectName).not.toBe(policies[1].objectName);
    // The client posts the form as it is: the key is in it, so nothing is appended.
    expect(policies[0].formData['key']).toBe(policies[0].objectName);
  });

  test('a refused caller gets nothing, and the storage is never asked', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      directUpload: {
        ...ALLOW,
        authorize: () => {
          return false;
        },
      },
    });

    const response = await askPolicy(router, [{ fileName: 'a.png' }]);

    expect(response.status).toBe(403);
    expect(helper.calls).toHaveLength(0);
  });

  test('a file over the ceiling is refused before a policy is signed', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const response = await askPolicy(router, [{ fileName: 'big.bin', size: 1025 }]);

    // 413, the same code and status the ordinary upload answers - one condition, one branch.
    expect(response.status).toBe(413);
    expect(helper.calls).toHaveLength(0);
  });
});

describe('the upload-commit route', () => {
  test('it copies out of the pending prefix and removes the temporary object', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.calls.length = 0;

    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });
    const response = await commit(router, policies[0].commitToken);

    expect(response.status).toBe(200);
    const copy = helper.calls.find((call) => {
      return call.method === 'copyObject';
    });
    expect(copy?.args).toMatchObject({
      bucket: 'uploads',
      source: policies[0].objectName,
      destination: policies[0].objectName.slice('pending/'.length),
    });
    expect(
      helper.calls.find((call) => {
        return call.method === 'removeObject';
      })?.args,
    ).toMatchObject({
      name: policies[0].objectName,
    });
  });

  /** A forged token must fail BEFORE any storage call, or the route becomes a name prober. */
  test('a forged token is refused without a single storage call', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });
    const forged = StaticAssetCommitToken.build({
      payload: {
        bucket: { name: 'uploads' },
        object: { key: 'pending/files/x/a.png' },
        expiresAt: Date.now() + 60_000,
        owner: 'user-a',
        metadata: {},
        stage: StaticAssetTokenStages.ISSUED,
      },
      secretKey: 'not-the-secret',
    });
    helper.calls.length = 0;

    const response = await commit(router, forged);

    expect(response.status).toBe(400);
    expect(helper.calls).toHaveLength(0);
  });
});

describe('a route override may carry middleware', () => {
  /** The documented place to rate-limit upload-policy: a policy is a write credential. */
  test('middleware on routes.uploadPolicy runs before the handler', async () => {
    const helper = new FakeStorageHelper();
    let seen = 0;
    const router = await mount({
      helper,
      directUpload: ALLOW,
      routes: {
        uploadPolicy: {
          use: true,
          middleware: [
            async (context, next) => {
              seen += 1;

              if (seen > 1) {
                return context.json({ message: 'slow down' }, 429);
              }

              return next();
            },
          ],
        },
      },
    });

    const first = await askPolicy(router, [{ fileName: 'a.png' }]);
    helper.calls.length = 0;
    const second = await askPolicy(router, [{ fileName: 'b.png' }]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(helper.calls).toHaveLength(0);
  });
});

describe('who may commit', () => {
  /** The policy route has always asked; a commit that did not would let anyone holding a token in. */
  test('authorize returning false on upload-commit is a 403, with no storage call', async () => {
    const helper = new FakeStorageHelper();
    let isOpen = true;
    const router = await mount({
      helper,
      directUpload: {
        ...ALLOW,
        authorize: () => {
          return isOpen;
        },
      },
    });
    const response = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await response.json();
    const [policy] = result as Array<{ commitToken: string }>;
    isOpen = false;
    helper.calls.length = 0;

    const committed = await commit(router, policy.commitToken);

    expect(committed.status).toBe(403);
    expect(helper.calls).toHaveLength(0);
  });

  const ownedByHeader: TDirectUploadOptions = {
    ...ALLOW,
    resolvers: {
      owner: ({ context }) => {
        return context.req.header('x-user') ?? '';
      },
    },
  };

  const askPolicyAs = (router: OpenAPIHono, user: string) => {
    return router.request('/assets/upload-policy', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user': user },
      body: JSON.stringify({ files: [{ fileName: 'a.png' }] }),
    });
  };

  const commitAs = (router: OpenAPIHono, commitToken: string, user?: string) => {
    return router.request('/assets/upload-commit', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(user === undefined ? {} : { 'x-user': user }),
      },
      body: JSON.stringify({ commitToken }),
    });
  };

  test('resolvers.owner on both routes: the owner commits', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ownedByHeader });
    const response = await askPolicyAs(router, 'user-a');
    const result = await response.json();
    const [policy] = result as Array<{ objectName: string; commitToken: string }>;
    helper.seedObject({ bucket: 'uploads', key: policy.objectName });

    const committed = await commitAs(router, policy.commitToken, 'user-a');

    expect(committed.status).toBe(200);
  });

  test('another user, or none, is refused as an invalid token before any storage call', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ownedByHeader });
    const response = await askPolicyAs(router, 'user-a');
    const result = await response.json();
    const [policy] = result as Array<{ commitToken: string }>;
    helper.calls.length = 0;

    for (const user of ['user-b', undefined]) {
      const committed = await commitAs(router, policy.commitToken, user);
      const answer = await committed.json();

      expect(committed.status).toBe(400);
      expect(JSON.stringify(answer)).toContain('core.static_asset.invalid_commit_token');
    }

    expect(helper.calls).toHaveLength(0);
  });
});

describe('resolvers.metadata', () => {
  const withMetadata: TDirectUploadOptions = {
    ...ALLOW,
    resolvers: {
      owner: () => {
        return 'user-a';
      },
      // The client's hint is an input: only what this returns is signed.
      metadata: ({ file }) => {
        return { orderId: file.metadata?.orderId ?? 'none', source: 'server' };
      },
    },
  };

  test('signs what the resolver returns, and the commit answers it with the owner', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: withMetadata });
    const response = await askPolicy(router, [
      { fileName: 'a.png', metadata: { orderId: '42', source: 'client' } },
    ]);
    const result = await response.json();
    const [policy] = result as Array<{ objectName: string; commitToken: string }>;
    helper.seedObject({ bucket: 'uploads', key: policy.objectName });

    const committed = await commit(router, policy.commitToken);
    const answer = await committed.json();

    expect(committed.status).toBe(200);
    expect(answer).toMatchObject({
      owner: 'user-a',
      metadata: { orderId: '42', source: 'server' },
    });
  });

  test('a client that sends metadata where no resolver reads it is refused with a 400', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const response = await askPolicy(router, [{ fileName: 'a.png', metadata: { orderId: '42' } }]);
    const answer = await response.json();

    expect(response.status).toBe(400);
    expect(JSON.stringify(answer)).toContain('core.static_asset.upload_metadata_invalid');
    expect(helper.calls).toHaveLength(0);
  });

  test('a second commit with the same token answers 409', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });
    const response = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await response.json();
    const [policy] = result as Array<{ objectName: string; commitToken: string }>;
    helper.seedObject({ bucket: 'uploads', key: policy.objectName });
    await commit(router, policy.commitToken);
    helper.seedObject({ bucket: 'uploads', key: policy.objectName, content: 'second' });

    const again = await commit(router, policy.commitToken);
    const answer = await again.json();

    expect(again.status).toBe(409);
    expect(JSON.stringify(answer)).toContain('core.static_asset.upload_already_committed');
    expect(answer).toMatchObject({
      extra: { object: { key: expect.any(String) }, link: expect.any(String) },
    });
  });

  test('a file name that is a path is refused with a 400', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const response = await askPolicy(router, [{ fileName: '../../x.png' }]);

    expect(response.status).toBe(400);
    expect(helper.calls).toHaveLength(0);
  });
});

describe('a direct upload lands a MetaLink row, like every other upload', () => {
  /**
   * Without this the two upload paths disagree: the ordinary one writes a row, the direct one does
   * not, and a client that reads `metaLink` off the response renders an empty state with no error.
   */
  test('commit creates the row through the configured repository', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mount({
      helper,
      directUpload: ALLOW,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });

    const response = await commit(router, policies[0].commitToken);

    expect(response.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      bucketName: 'uploads',
      objectName: policies[0].objectName.slice('pending/'.length),
    });
    const result3 = await response.json();
    expect(result3).toHaveProperty('metaLink');
  });

  test('a label in the commit query is ignored: the commit succeeds and the row carries none', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mount({
      helper,
      directUpload: ALLOW,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });

    const response = await router.request('/assets/upload-commit?principalId=42', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ commitToken: policies[0].commitToken }),
    });

    expect(response.status).toBe(200);
    expect(created).toHaveLength(1);
    expect(created[0].principalId).toBeUndefined();
  });

  test('a sequence that is not an integer is a validation error, and nothing is committed', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mount({
      helper,
      directUpload: ALLOW,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const [policy] = result as Array<{ objectName: string; commitToken: string }>;
    helper.seedObject({ bucket: 'uploads', key: policy.objectName });
    helper.calls.length = 0;

    const response = await commit(router, policy.commitToken, { sequence: '3.5' });

    expect(response.status).toBe(422);
    expect(created).toEqual([]);
    expect(
      helper.calls.find((call) => {
        return call.method === 'copyObject';
      }),
    ).toBeUndefined();
  });

  test('labels in the commit body reach the row, so a direct upload can be attributed too', async () => {
    const helper = new FakeStorageHelper();
    const created: Array<Record<string, unknown>> = [];
    const router = await mount({
      helper,
      directUpload: ALLOW,
      metaLink: {
        repository: {
          create: async (opts: { data: Record<string, unknown> }) => {
            created.push(opts.data);

            return { count: 1, data: { id: 'meta-1', ...opts.data } };
          },
        } as never,
      },
    });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });

    const response = await commit(router, policies[0].commitToken, {
      principalType: 'User',
      principalId: '42',
      variant: 'thumbnail',
    });

    expect(response.status).toBe(200);
    expect(created[0]).toMatchObject({
      principalType: 'User',
      principalId: '42',
      variant: 'thumbnail',
    });
  });

  /**
   * The bytes are already at the final key and the pending copy is gone by the time the row is
   * written. Answering 500 would send the caller back with a token whose source no longer exists.
   */
  test('a repository failure still answers 200, with the code in the body', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      directUpload: ALLOW,
      metaLink: {
        repository: {
          create: async () => {
            throw new Error('duplicate key value violates unique constraint "MetaLink_pkey"');
          },
        } as never,
      },
    });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });

    const response = await commit(router, policies[0].commitToken);
    const result3 = await response.json();
    const body = result3 as { metaLink: { error: string }; link: string };

    expect(response.status).toBe(200);
    expect(body.metaLink).toEqual({ error: StaticAssetMetaLinkCodes.CREATE_FAILED });
    // The object IS committed - the response still describes it.
    expect(body.link).toBeTruthy();
  });

  test('with no metaLink configured the commit still succeeds', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: ALLOW });

    const result2 = await askPolicy(router, [{ fileName: 'a.png' }]);
    const result = await result2.json();
    const policies = result as Array<{
      objectName: string;
      commitToken: string;
    }>;
    helper.seedObject({ bucket: 'uploads', key: policies[0].objectName });

    const result3 = await commit(router, policies[0].commitToken);
    expect(result3.status).toBe(200);
  });
});

describe('the routes exist only when directUpload is configured', () => {
  test('without it, neither route is mounted', async () => {
    const helper = new FakeStorageHelper();
    MetadataRegistry.getInstance().clearAll();
    const application = new DirectUploadApplication({
      scope: 'NoDirectUploadApp',
      config: TEST_CONFIGS,
    });
    application.init();
    application.controller(
      StaticAssetControllerFactory.build({
        key: 'plain',
        entry: {
          basePath: '/assets',
          bucket: 'uploads',
          serverUpload: { use: true },
          directUpload: { use: false },
          metaLink: { use: false },
          helper: helper as never,
        },
      }),
    );
    await application['registerControllers']();

    const server = application.getServer() as OpenAPIHono;
    server.route(TEST_CONFIGS.path.base, application.getRootRouter());

    const result = await askPolicy(server, [{ fileName: 'a.png' }]);
    expect(result.status).toBe(404);
  });
});

/**
 * Never called - `tsc` checks the body during the build.
 *
 * `authorize` reaching every route is the property a consumer depends on: reading an object and
 * deleting one are different permissions, so a controller-wide setting would be the wrong shape. The
 * option type Omits `method`, `request` and `responses` and nothing else, and this pins that - an
 * Omit that grows by one entry fails here rather than in an application at run time.
 */
export const routeAuthorizeAssertions = () => {
  const spec: IAuthorizationSpec = { action: 'delete', resource: 'asset' };

  const options: TStaticAssetComponentOptions = {
    assets: {
      basePath: '/assets',
      bucket: 'uploads',
      routes: {
        getObjectByName: { use: true, authorize: spec },
        deleteObject: { use: true, authorize: spec },
        upload: { use: true, authorize: [spec] },
        recreateMetaLink: { use: true, authorize: spec },
        uploadPolicy: { use: true, authorize: spec },
        uploadCommit: { use: true, authorize: spec },
      },
      serverUpload: { use: true },
      directUpload: { use: false },
      metaLink: { use: false },
      helper: undefined as never,
    },
  };

  return options;
};

describe('directUpload limits that follow the request', () => {
  const planOf = (context: { req: { header(name: string): string | undefined } }) => {
    return context.req.header('x-plan');
  };

  const ask = (opts: { router: OpenAPIHono; plan: string; files: unknown[] }) => {
    return opts.router.request('/assets/upload-policy', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-plan': opts.plan },
      body: JSON.stringify({ files: opts.files }),
    });
  };

  const limits: TDirectUploadOptions = {
    ...ALLOW,
    maxSize: ({ context }) => {
      return planOf(context) === 'pro'
        ? { value: 2048, unit: SizeUnits.BYTE }
        : { value: 1024, unit: SizeUnits.BYTE };
    },
    maxFiles: async ({ context }) => {
      return planOf(context) === 'pro' ? 3 : 1;
    },
  };

  test('the size limit is the one of this caller, and it is the one the policy signs', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: limits });
    const file = [{ fileName: 'a.png', size: 1500 }];

    const result = await ask({ router, plan: 'free', files: file });
    expect(result.status).toBe(413);
    const result2 = await ask({ router, plan: 'pro', files: file });
    expect(result2.status).toBe(200);

    const signed = helper.calls.find((call) => {
      return call.method === 'presignPost';
    });

    expect(signed?.args).toMatchObject({ maxSize: { value: 2048, unit: SizeUnits.BYTE } });
  });

  test('the file count is the one of this caller, and the refusal is a 422', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({ helper, directUpload: limits });
    const two = [{ fileName: 'a.png' }, { fileName: 'b.png' }];

    const refused = await ask({ router, plan: 'free', files: two });

    expect(refused.status).toBe(422);
    const result3 = await refused.json();
    expect(JSON.stringify(result3)).toContain('core.static_asset.upload_too_many_files');
    const result4 = await ask({ router, plan: 'pro', files: two });
    expect(result4.status).toBe(200);
  });

  test('a resolver that throws answers the client with its own error, and the storage is not asked', async () => {
    const helper = new FakeStorageHelper();
    const router = await mount({
      helper,
      directUpload: {
        ...ALLOW,
        maxSize: () => {
          throw getError({ message: 'Plan is over its quota', statusCode: 403 });
        },
      },
    });

    const response = await ask({ router, plan: 'free', files: [{ fileName: 'a.png' }] });

    expect(response.status).toBe(403);
    expect(helper.calls).toHaveLength(0);
  });

  test('a promise of a size is read as a plain one', async () => {
    const router = await mount({
      helper: new FakeStorageHelper(),
      directUpload: { ...ALLOW, maxSize: Promise.resolve({ value: 10, unit: SizeUnits.BYTE }) },
    });

    const result5 = await ask({ router, plan: 'x', files: [{ fileName: 'a.png', size: 11 }] });
    expect(result5.status).toBe(413);
  });
});
