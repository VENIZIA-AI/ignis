import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import type { TConstValue } from '@venizia/ignis-helpers/common';
import type { Context, Next } from 'hono';
import type { DocumentUITypes } from './constants.ts';

/** An OpenAPI security scheme (`apiKey`, `http`, `oauth2`, `openIdConnect`) or a reference to one, as the document registry takes it. */
export type TAPIReferenceSecurityScheme = Parameters<
  typeof OpenAPIRegistry.prototype.registerComponent<'securitySchemes'>
>[2];

/** One of the `DocumentUITypes` values. */
export type TDocumentUIType = TConstValue<typeof DocumentUITypes>;

/**
 * Every field is optional: a partially-filled binding falls back to the component defaults.
 *
 * @example
 * ```typescript
 * import { APIReferenceBindingKeys, type BaseApplication, type IAPIReferenceOptions } from '@venizia/ignis';
 *
 * export const bindAPIReference = (application: BaseApplication) => {
 *   application
 *     .bind({ key: APIReferenceBindingKeys.API_REFERENCE_OPTIONS })
 *     .toValue({ restOptions: { base: { path: '/docs' }, ui: { type: 'swagger' } } });
 * };
 * ```
 */
export interface IAPIReferenceOptions {
  restOptions?: {
    base?: { path?: string };
    doc?: { path?: string };
    ui?: { path?: string; type?: TDocumentUIType };
  };
  explorer?: {
    openapi?: string;
    info?: {
      title: string;
      version: string;
      description: string;
      contact?: { name: string; email: string };
    };
    servers?: Array<{
      url: string;
      description?: string;
    }>;
  };
  uiConfig?: Record<string, unknown>;
  securitySchemes?: Record<string, TAPIReferenceSecurityScheme>;
}

/** Renders the interactive API documentation page for the OpenAPI document. Register an implementation on `UIProviderFactory` to serve a custom UI. */
export interface IUIProvider {
  render(context: Context, config: IUIConfig, next: Next): Promise<Response | void>;
}

/** Input of `IUIProvider.render`. Fields beyond `title` and `url` are passed through to the underlying UI library. */
export interface IUIConfig {
  title: string;
  url: string;
  [key: string]: unknown;
}

/** Selects a registered UI provider by its type name. */
export interface IGetProviderParams {
  type: string;
}
