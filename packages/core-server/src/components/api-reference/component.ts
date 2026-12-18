import { type BaseApplication } from '#src/applications/index';
import { inject } from '#src/metadata/index';
import { getError } from '@venizia/ignis-helpers/core';
import { BaseComponent, Binding, CoreBindings } from '@venizia/ignis-kernel';
import type { Context, Next } from 'hono';
import { Authentication } from '../auth/index.ts';
import { ServiceAssertion } from '@venizia/ignis-kernel';
import {
  APIReferenceBindingKeys,
  DocumentUITypes,
  type IAPIReferenceOptions,
} from './common/index.ts';
import { UIProviderFactory } from './ui/index.ts';

const DEFAULT_OPENAPI_VERSION = '3.0.0';

const DEFAULT_API_REFERENCE_OPTIONS: IAPIReferenceOptions = {
  restOptions: {
    base: { path: '/doc' },
    doc: { path: '/openapi.json' },
    ui: { path: '/explorer', type: 'scalar' },
  },
  explorer: {
    openapi: DEFAULT_OPENAPI_VERSION,
    info: {
      title: 'API Documentation',
      version: '1.0.0',
      description: 'API documentation for your service',
    },
  },
};

/** Joins rest path segments into a single absolute path (no empty or duplicated separators). */
const joinRESTPath = (segments: Array<string | undefined>): string => {
  const joined = segments
    .filter((segment): segment is string => {
      return Boolean(segment);
    })
    .join('/')
    .replace(/\/+/g, '/')
    .replace(/\/$/, '');

  return joined.startsWith('/') ? joined : `/${joined}`;
};

/**
 * Serves the OpenAPI document and an interactive UI for it. Paths and UI type come from `IAPIReferenceOptions` bound at `APIReferenceBindingKeys.API_REFERENCE_OPTIONS`; `info` is always taken from the application info.
 *
 * @example
 * ```typescript
 * import { APIReferenceComponent, BaseApplication } from '@venizia/ignis';
 *
 * abstract class App extends BaseApplication {
 *   preConfigure(): void {
 *     this.component(APIReferenceComponent);
 *   }
 * }
 * ```
 */
export class APIReferenceComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: APIReferenceComponent.name,
      initDefault: { enable: true, container: application },
      bindings: {
        [APIReferenceBindingKeys.API_REFERENCE_OPTIONS]: Binding.bind({
          key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS,
        }).toValue(DEFAULT_API_REFERENCE_OPTIONS),
      },
    });
  }

  override async binding() {
    const boundOptions = this.application.get({
      key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS,
      isOptional: true,
    });

    const defaultRESTOptions = DEFAULT_API_REFERENCE_OPTIONS.restOptions!;
    const restOptions = {
      base: { ...defaultRESTOptions.base, ...boundOptions?.restOptions?.base },
      doc: { ...defaultRESTOptions.doc, ...boundOptions?.restOptions?.doc },
      ui: { ...defaultRESTOptions.ui, ...boundOptions?.restOptions?.ui },
    };

    // A fresh explorer object per application: mutating the bound one (or the module default) leaks this application's info/servers into every later application in the process.
    const explorer: NonNullable<IAPIReferenceOptions['explorer']> = {
      ...DEFAULT_API_REFERENCE_OPTIONS.explorer,
      ...boundOptions?.explorer,
    };

    const rootRouter = this.application.getRootRouter();
    const configs = this.application.getProjectConfigs();

    const appInfo = await this.application.getAppInfo();
    const info = {
      title: appInfo.name,
      version: appInfo.version,
      description: appInfo.description,
      contact: appInfo.author,
    };

    if (!explorer.servers?.length) {
      explorer.servers = [
        {
          url: ['http://', this.application.getServerAddress(), configs.path.base ?? ''].join(''),
          description: 'Local Application Server URL',
        },
      ];
    }

    const docPath = joinRESTPath([restOptions.base.path, restOptions.doc.path]);
    const uiPath = joinRESTPath([restOptions.base.path, restOptions.ui.path]);

    rootRouter.doc(docPath, {
      ...explorer,
      openapi: explorer.openapi ?? DEFAULT_OPENAPI_VERSION,
      info,
    });

    const uiType = restOptions.ui.type ?? DocumentUITypes.SWAGGER;
    const uiProviderFactory = UIProviderFactory.getInstance();

    // A custom provider registered on the factory is honoured; only unknown types are rejected.
    if (!uiProviderFactory.isBound(uiType)) {
      if (!DocumentUITypes.isValid(uiType)) {
        throw getError({
          message: `[binding] Invalid document UI Type | uiType: ${uiType} | valids: ${DocumentUITypes.values()}`,
        });
      }

      uiProviderFactory.register({ type: uiType });
    }

    const docURL = joinRESTPath([configs.path.base, docPath]);
    const uiProvider = uiProviderFactory.getProvider({ type: uiType });

    rootRouter.get(uiPath, async (context: Context, next: Next) => {
      return uiProvider.render(
        context,
        {
          title: appInfo.name,
          url: docURL,
          ...(boundOptions?.uiConfig ?? {}),
        },
        next,
      );
    });

    rootRouter.openAPIRegistry.registerComponent('securitySchemes', Authentication.STRATEGY_JWT, {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });

    rootRouter.openAPIRegistry.registerComponent('securitySchemes', Authentication.STRATEGY_BASIC, {
      type: 'http',
      scheme: 'basic',
    });

    rootRouter.openAPIRegistry.registerComponent(
      'securitySchemes',
      Authentication.STRATEGY_SERVICE,
      { type: 'apiKey', in: 'header', name: ServiceAssertion.HEADER },
    );

    const securitySchemes = boundOptions?.securitySchemes ?? {};
    const securitySchemesEntries = Object.entries(securitySchemes);

    for (const [name, scheme] of securitySchemesEntries) {
      rootRouter.openAPIRegistry.registerComponent('securitySchemes', name, scheme);
    }
  }
}
