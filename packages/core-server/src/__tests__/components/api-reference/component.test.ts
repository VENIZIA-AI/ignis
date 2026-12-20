import 'reflect-metadata';
import { BaseApplication } from '#src/applications/index';
import {
  APIReferenceBindingKeys,
  DocumentUITypes,
  type IAPIReferenceOptions,
  type IUIConfig,
  type IUIProvider,
} from '#src/components/api-reference/common/index';
import { APIReferenceComponent } from '#src/components/api-reference/index';
import { UIProviderFactory } from '#src/components/api-reference/ui/index';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import type { IApplicationConfigs, IApplicationInfo } from '@venizia/ignis-kernel';
import { ControllerTransports } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import type { Context } from 'hono';
import { readJSON, wrongShape } from '../../helpers/json-shape.ts';

const buildConfigs = (opts?: { port?: number }): IApplicationConfigs => {
  return {
    host: '0.0.0.0',
    port: opts?.port ?? 3000,
    path: { base: '/', isStrict: false },
    transports: [ControllerTransports.REST],
  };
};

class TestApplication extends BaseApplication {
  getAppInfo(): TValueOrPromise<IApplicationInfo> {
    return { name: 'test-app', version: '1.2.3', description: 'Api reference test app' };
  }

  staticConfigure() {}
  preConfigure() {}
  postConfigure() {}
  setupMiddlewares() {}
}

/** The part of the served OpenAPI document the tests read. */
interface IOpenAPIDocument {
  openapi?: string;
  info: { title: string; version: string };
  servers: Array<{ url: string }>;
}

/** Boots an application with the APIReferenceComponent configured. */
const bootAPIReferenceApplication = async (opts?: {
  options?: Partial<IAPIReferenceOptions>;
  port?: number;
}): Promise<TestApplication> => {
  const application = new TestApplication({
    scope: 'APIReferenceTestApp',
    config: buildConfigs({ port: opts?.port }),
  });
  application.init();

  if (opts?.options) {
    application
      .bind<IAPIReferenceOptions>({ key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS })
      .toValue(opts.options as IAPIReferenceOptions);
  }

  const component = new APIReferenceComponent(application);
  await component.configure();

  return application;
};

const readDocument = async (opts: {
  application: TestApplication;
  path?: string;
}): Promise<IOpenAPIDocument> => {
  const response = await opts.application.getRootRouter().request(opts.path ?? '/doc/openapi.json');
  expect(response.status).toBe(200);

  return readJSON<IOpenAPIDocument>(response);
};

describe('APIReferenceComponent — options binding', () => {
  test('registers its default options binding in the container', async () => {
    const application = await bootAPIReferenceApplication();

    expect(application.isBound({ key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS })).toBe(true);

    const bound = application.get<IAPIReferenceOptions>({
      key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS,
    });
    expect(bound.restOptions?.ui?.type).toBe(DocumentUITypes.SCALAR);
  });

  test('a user supplied options binding is not overwritten by the component defaults', async () => {
    const application = await bootAPIReferenceApplication({
      options: {
        restOptions: {
          base: { path: '/api-docs' },
          doc: { path: '/spec.json' },
          ui: { path: '/ui', type: DocumentUITypes.SWAGGER },
        },
        explorer: { openapi: '3.0.0' },
      },
    });

    const document = await readDocument({ application, path: '/api-docs/spec.json' });
    expect(document.openapi).toBe('3.0.0');
  });
});

describe('APIReferenceComponent — partial options resilience', () => {
  test('an empty options binding does not crash the app at boot', async () => {
    const application = await bootAPIReferenceApplication({ options: {} });

    const document = await readDocument({ application });
    expect(document.info).toBeDefined();
  });

  test('a partial restOptions binding falls back to the defaults', async () => {
    const application = await bootAPIReferenceApplication({
      options: {
        restOptions: { ui: { path: '/explorer', type: DocumentUITypes.SCALAR } },
      },
    });

    const document = await readDocument({ application });
    expect(document.openapi).toBeDefined();
  });
});

describe('APIReferenceComponent — per application document', () => {
  test('the app info comes from the booting application, not a shared default', async () => {
    const application = await bootAPIReferenceApplication();

    const document = await readDocument({ application });
    expect(document.info.title).toBe('test-app');
    expect(document.info.version).toBe('1.2.3');
  });

  test('a second application does not inherit the first application server url', async () => {
    const first = await bootAPIReferenceApplication({ port: 3000 });
    const firstDocument = await readDocument({ application: first });
    expect(firstDocument.servers[0].url).toContain('3000');

    const second = await bootAPIReferenceApplication({ port: 4000 });
    const secondDocument = await readDocument({ application: second });
    expect(secondDocument.servers[0].url).toContain('4000');
  });
});

describe('APIReferenceComponent — document url', () => {
  test('the UI points at an absolute doc url, never a protocol-relative "//doc" one', async () => {
    const application = await bootAPIReferenceApplication();

    const response = await application.getRootRouter().request('/doc/explorer');
    expect(response.status).toBe(200);

    const page = await response.text();
    expect(page).toContain('/doc/openapi.json');
    expect(page).not.toContain('//doc/openapi.json');
  });
});

describe('UIProviderFactory — pluggability', () => {
  test('built-in providers resolve by type', () => {
    const factory = UIProviderFactory.getInstance();
    factory.register({ type: DocumentUITypes.SCALAR });
    factory.register({ type: DocumentUITypes.SWAGGER });

    expect(factory.getProvider({ type: DocumentUITypes.SCALAR })).toBeDefined();
    expect(factory.getProvider({ type: DocumentUITypes.SWAGGER })).toBeDefined();
  });

  test('an unknown provider type throws a descriptive error', () => {
    const factory = UIProviderFactory.getInstance();
    expect(() => {
      return factory.getProvider({ type: 'redoc' });
    }).toThrow(/Unknown UI Provider/);
  });

  test('a custom registered provider is used by the component instead of being rejected', async () => {
    const factory = UIProviderFactory.getInstance();

    class RedocUIProvider implements IUIProvider {
      async render(context: Context, config: IUIConfig): Promise<Response> {
        return context.html(`<title>${config.title}</title><redoc spec-url="${config.url}" />`);
      }
    }

    factory.set('redoc', new RedocUIProvider());

    const application = await bootAPIReferenceApplication({
      options: {
        restOptions: {
          base: { path: '/doc' },
          doc: { path: '/openapi.json' },
          ui: { path: '/explorer', type: wrongShape('redoc') },
        },
        explorer: { openapi: '3.0.0' },
      },
    });

    const response = await application.getRootRouter().request('/doc/explorer');
    expect(response.status).toBe(200);
    const result = await response.text();
    expect(result).toContain('redoc spec-url');
  });
});
