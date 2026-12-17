import type { IAuthRouteConfig } from '@venizia/ignis-kernel';
import { z } from '@hono/zod-openapi';
import { OpenApiResponses } from '@venizia/ignis-kernel';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { IStaticAssetRouteEnv } from './context';

type TRequest = NonNullable<IAuthRouteConfig['request']>;
type TMethod = IAuthRouteConfig['method'];

interface IDefinitionOpts {
  method: TMethod;
  path: string;
  params?: z.ZodObject;
  query?: z.ZodObject;
}

const assemble = (
  opts: IDefinitionOpts & {
    contentType?: string;
    body?: z.ZodType;
    responses: IAuthRouteConfig['responses'];
  },
): IAuthRouteConfig => {
  const { method, path, params, query, contentType, body, responses } = opts;
  const request: TRequest = {};
  // eslint-disable-next-line @venizia/typed-route-context -- built step by step from run-time options, so no literal schema exists to keep
  const config: IAuthRouteConfig = { method, path, responses };

  if (params) {
    request.params = params;
  }

  if (query) {
    request.query = query;
  }

  if (body && contentType) {
    request.body = { content: { [contentType]: { schema: body } } };
  }

  if (Object.keys(request).length > 0) {
    config.request = request;
  }

  return config;
};

/** The one place a route definition is assembled: no route writes `request.body.content[...]` by hand. */
export class StaticAssetDefinition {
  /** JSON in, JSON out. */
  static json(
    opts: IDefinitionOpts & { body?: z.ZodType; response: z.ZodType; description?: string },
  ): IAuthRouteConfig {
    return assemble({
      ...opts,
      contentType: HTTP.HeaderValues.APPLICATION_JSON,
      responses: OpenApiResponses.jsonResponse({
        schema: opts.response,
        description: opts.description,
      }),
    });
  }

  /** A multipart form in, JSON out. */
  static multipart(
    opts: IDefinitionOpts & { body: z.ZodType; response: z.ZodType },
  ): IAuthRouteConfig {
    return assemble({
      ...opts,
      contentType: HTTP.HeaderValues.MULTIPART_FORM_DATA,
      responses: OpenApiResponses.jsonResponse({ schema: opts.response }),
    });
  }

  /** A file stream out. */
  static stream(opts: IDefinitionOpts): IAuthRouteConfig {
    return assemble({
      ...opts,
      responses: {
        [HTTP.ResultCodes.RS_2.Ok]: {
          description: 'File stream response',
          content: {
            [HTTP.HeaderValues.APPLICATION_OCTET_STREAM]: {
              schema: { type: 'string', format: 'binary' },
            },
          },
        },
        ...OpenApiResponses.errorResponses(),
      },
    });
  }
}

const objectNameParam = () => {
  return z.string().openapi({
    param: {
      name: 'objectName',
      in: 'path',
      description: 'Object name or path (e.g., "photo.jpg" or "photos/2024/photo.jpg")',
    },
    example: 'photos/2024/photo.jpg',
  });
};

/** Where a route sits in the URL and which path params it carries. */
export class StaticAssetPaths {
  /**
   * `{objectName}` is ONE segment: a folder path travels percent-encoded (`photos%2F2024%2Ff.jpg`).
   * `rawObjectPath` adds the `{.+}` catch-all, the spelling `@hono/zod-openapi` translates.
   */
  static object(opts: { env: IStaticAssetRouteEnv }): string {
    return opts.env.rawObjectPath ? '{objectName}{.+}' : '{objectName}';
  }

  /** Params of a route that names an object. */
  static objectParams(): z.ZodObject {
    return z.object({ objectName: objectNameParam() });
  }
}
