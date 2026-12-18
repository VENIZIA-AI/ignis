import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports } from '@venizia/ignis-kernel';
import { AppErrorMiddleware } from '#src/middlewares/index';
import { StaticAssetComponent } from '#src/components/static-asset/index';
import {
  StaticAssetBindingKeys,
  type TStaticAssetComponentOptions,
} from '#src/components/static-asset/common/index';
import { MetadataRegistry } from '@venizia/ignis-kernel';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';
import { FakeStorageHelper } from './fake-storage.helper.ts';

const TEST_CONFIGS: IApplicationConfigs = {
  host: '0.0.0.0',
  port: 0,
  path: { base: '/', isStrict: false },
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

/** Boots an application with the StaticAssetComponent configured against a fake storage helper. */
const bootStaticAssetApplication = async (opts: {
  helper: FakeStorageHelper;
  basePath?: string;
}): Promise<OpenAPIHono> => {
  const { helper, basePath = '/assets' } = opts;

  MetadataRegistry.getInstance().clearAll();
  const application = new TestApplication({
    scope: 'StaticAssetComponentApp',
    config: TEST_CONFIGS,
  });
  application.init();

  const componentOptions: TStaticAssetComponentOptions = {
    default: {
      helper: helper as never,
      basePath,
      bucket: 'images',
      serverUpload: { use: true },
      directUpload: { use: false },
      metaLink: { use: false },
    },
  };

  application
    .bind<TStaticAssetComponentOptions>({
      key: StaticAssetBindingKeys.STATIC_ASSET_OPTIONS,
    })
    .toValue(componentOptions);

  const component = new StaticAssetComponent(application);
  await component.configure();
  await application['registerControllers']();

  const server = application.getServer() as OpenAPIHono;
  server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
  server.route(TEST_CONFIGS.path.base, application.getRootRouter());

  return server;
};

describe('StaticAssetComponent takes its options directly', () => {
  /** `application.component(Ctor, { options })` replaces the binding-key detour; no key is bound here. */
  test('configure() options mount the controller with no binding in the container', async () => {
    MetadataRegistry.getInstance().clearAll();
    const application = new TestApplication({ scope: 'DirectOptionsApp', config: TEST_CONFIGS });
    application.init();

    const helper = new FakeStorageHelper();
    const component = new StaticAssetComponent(application);
    await component.configure({
      default: {
        helper: helper as never,
        basePath: '/direct',
        bucket: 'images',
        serverUpload: { use: true },
        directUpload: { use: false },
        metaLink: { use: false },
      },
    });
    await application['registerControllers']();

    const server = application.getServer() as OpenAPIHono;
    server.onError(new AppErrorMiddleware({ logger: application.logger }).value());
    server.route(TEST_CONFIGS.path.base, application.getRootRouter());

    const formData = new FormData();
    formData.append('files', new File(['direct'], 'photo.jpg', { type: 'image/jpeg' }));
    const response = await server.request('/direct/objects', {
      method: 'POST',
      body: formData,
    });

    expect(response.status).toBe(200);
  });
});

describe('StaticAssetComponent', () => {
  test('the link returned by an upload resolves back to the object route (flat object)', async () => {
    const helper = new FakeStorageHelper();
    const router = await bootStaticAssetApplication({ helper });

    const formData = new FormData();
    formData.append('files', new File(['flat'], 'photo.jpg', { type: 'image/jpeg' }));

    const uploadResponse = await router.request('/assets/objects', {
      method: 'POST',
      body: formData,
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{ link: string }>;
    const getResponse = await router.request(uploaded[0].link);
    expect(getResponse.status).toBe(200);
    const result2 = await getResponse.text();
    expect(result2).toBe('flat');
  });

  test('the link returned by a nested upload resolves back to the object route', async () => {
    const helper = new FakeStorageHelper();
    const router = await bootStaticAssetApplication({ helper });

    const formData = new FormData();
    formData.append('files', new File(['nested'], 'photo.jpg', { type: 'image/jpeg' }));
    formData.append('folderPath', 'photos');

    const uploadResponse = await router.request('/assets/objects', {
      method: 'POST',
      body: formData,
    });
    expect(uploadResponse.status).toBe(200);

    const result = await uploadResponse.json();
    const uploaded = result as Array<{
      link: string;
      object: { key: string };
    }>;
    expect(uploaded[0].object.key).toMatch(/^photos\/[0-9a-f-]{36}\/photo\.jpg$/);

    const getResponse = await router.request(uploaded[0].link);
    expect(getResponse.status).toBe(200);
    const result2 = await getResponse.text();
    expect(result2).toBe('nested');
  });
});
