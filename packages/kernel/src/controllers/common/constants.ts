import type { TConstValue } from '@venizia/ignis-helpers/common';
import { HTTP, ConstClass } from '@venizia/ignis-helpers/common';
import type { TCRUDRoutes, TResponseHeaders } from './types/index.ts';

/**
 * Constants with NO zod import, deliberately. The container's controller mixin imports
 * `ControllerTransports` from here, so anything this file pulls in reaches every consumer of
 * `Container` - the request schemas live in `schemas.ts` for exactly that reason.
 */

/** Transport protocol constants for controllers. */
export class ControllerTransports extends ConstClass {
  static readonly REST = 'rest';
  static readonly GRPC = 'grpc';
  /** Served by the `IPCComponent` of ARDOR, never by an IGNIS server: a server ignores these controllers. */
  static readonly IPC = 'ipc';
}

/** Union of the `ControllerTransports` values. */
export type TControllerTransport = TConstValue<typeof ControllerTransports>;

/** Shape of `data` in a `{ count, data }` response, echoed in the `X-Response-Format` header. */
export class ResponseFormats extends ConstClass {
  static readonly OBJECT = 'object';
  static readonly ARRAY = 'array';
}

/** Union of the `ResponseFormats` values. */
export type TResponseFormat = TConstValue<typeof ResponseFormats>;

/** Standard REST API path constants for CRUD controllers. */
export class RESTPaths {
  static readonly ROOT = '/';
  static readonly COUNT = '/count';
  static readonly FIND_ONE = '/find-one';
  static readonly RESTORE = '/restore';
}

/** Route groups to spread into the `routes` of a CRUD controller. */
export class CRUDRoutes {
  /** The four read routes: `count`, `find`, `findById` and `findOne`. */
  static readonly READ = {
    count: true,
    find: true,
    findById: true,
    findOne: true,
  } satisfies TCRUDRoutes;
}

/** OpenAPI response headers every CRUD route documents: the request tracing id, the record count and the response format. */
export const commonResponseHeaders: TResponseHeaders = {
  [HTTP.Headers.REQUEST_TRACING_ID]: {
    description: 'Echo of the request tracing ID',
    schema: { type: 'string' },
  },
  [HTTP.Headers.RESPONSE_COUNT_DATA]: {
    description: 'Number of records in response',
    schema: { type: 'string', examples: ['1', '10', '100'] },
  },
  [HTTP.Headers.RESPONSE_FORMAT]: {
    description: 'Response format indicator',
    schema: { type: 'string', examples: ['array', 'object'] },
  },
};

/** OpenAPI response headers of a list route: `commonResponseHeaders` plus `Content-Range` for pagination. */
export const findResponseHeaders: TResponseHeaders = {
  ...commonResponseHeaders,
  [HTTP.Headers.CONTENT_RANGE]: {
    description: 'Content range for pagination (e.g., "records 0-24/100")',
    schema: { type: 'string', examples: ['records 0-24/100', 'records 25-49/100'] },
  },
};

/** Which decorator-defined routes `registerRoutesFromRegistry` registers: STATIC (no path parameter), PARAM (a path parameter) or ALL. */
export class RoutePathScopes extends ConstClass {
  static readonly STATIC = 'static';
  static readonly PARAM = 'param';
  static readonly ALL = 'all';
}

/** Valid route path scope values. */
export type TRoutePathScope = TConstValue<typeof RoutePathScopes>;
