import type { TAuthMode, TAuthStrategy } from '#src/auth/authenticate/common/constants/index';
import type { IAuthorizationSpec } from '#src/auth/authorize/common/types/index';
import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import type { TIdSchemaType } from '#src/models/common/index';
import { OpenAPIResponse, OpenAPISchema } from '#src/models/common/index';
import { CountSchema } from '#src/repositories/common/index';
import { FilterQuerySchema, WhereSchema } from '#src/repositories/query-schemas/index';
import { z } from '@hono/zod-openapi';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type {
  ICustomizableRoutes,
  TCRUDRoutes,
  TRouteAuthConfig,
  TRouteAuthenticateConfig,
  TRouteAuthorizeConfig,
} from '../common/index.ts';
import {
  commonResponseHeaders,
  DefaultRequestHeadersSchema,
  findResponseHeaders,
  RESTPaths,
  TrackableHeadersSchema,
} from '../common/index.ts';

/** Picks user-overridden response schema if present (and non-undefined), else the default. */
type TResolvedResponseSchema<C, D extends z.ZodType> = C extends {
  response: {
    schema: infer S extends z.ZodType;
  };
}
  ? S
  : D;

/** Builds the route configs of a CRUD controller. Every method is an unbound static, so one calls another as `RouteConfigResolver.other(...)`, never `this.other(...)`. */
export class RouteConfigResolver {
  /**
   * The default body of a write route: the entity schema without the keys the entity stamps, and on
   * an update without `id` - the path or `where` names the rows. Zod strips a left-out key a client
   * sends. With nothing to leave out the schema itself is the body, refinements and OpenAPI name kept.
   */
  private static toWriteBodySchema(opts: {
    schema: TAnyObjectSchema;
    route: keyof ICustomizableRoutes;
    serverStampedKeys: string[];
  }): TAnyObjectSchema {
    const { schema, route, serverStampedKeys } = opts;
    const droppedKeys = route === 'create' ? serverStampedKeys : [...serverStampedKeys, 'id'];
    // A `.transform()` pipe has no shape to read, so every key it might hold counts.
    const isObjectSchema = schema instanceof z.ZodObject;
    const omittedKeys = isObjectSchema
      ? droppedKeys.filter((key) => {
          return Object.hasOwn(schema.shape, key);
        })
      : droppedKeys;

    if (omittedKeys.length === 0) {
      return schema;
    }

    if (!isObjectSchema || schema.def.checks?.length) {
      throw getError({
        message: `[RouteConfigResolver.defineControllerRouteConfigs] Cannot build the default ${route} body | keys to leave out: ${omittedKeys.join(', ')} | The schema is refined or transformed, so zod cannot remove them | Pass routes.${route}.request.body`,
      });
    }

    const mask: Record<string, true> = {};

    for (const key of omittedKeys) {
      mask[key] = true;
    }

    return schema.omit(mask);
  }

  /** Picks the caller's per-route `request.params` override, else the entity's id path-param schema. */
  private static resolveIdParams<
    C extends { request?: { params?: TAnyObjectSchema } } | undefined,
  >(opts: { config: C; idType: TIdSchemaType }) {
    const { config, idType } = opts;

    return config?.request?.params ?? OpenAPISchema.idParams({ idType });
  }

  /** Creates conditional count response schema. */
  static conditionalCountResponse<T extends z.ZodType>(dataSchema: T) {
    return z.union([
      CountSchema.extend({ data: dataSchema }).openapi({
        description: 'Response with count (when x-request-count header is "true" or omitted)',
      }),
      dataSchema.openapi({
        description: 'Data only response (when x-request-count header is "false")',
      }),
    ]);
  }

  /** Resolves a route's response schema - user override or default. Holds the one cast every `resolve*Config` needs: generic `C` is only known by its wider structural constraint, so it cannot be proven at the value level to collapse to `TResolvedResponseSchema`. */
  private static resolveResponseSchema<
    C extends { response?: { schema?: z.ZodType } } | undefined,
    D extends z.ZodType,
  >(opts: { config: C; defaultSchema: D }): TResolvedResponseSchema<C, D> {
    const { config, defaultSchema } = opts;

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- a generic `C` is known only by its constraint, so the resolved schema type cannot be proven from the value
    return (config?.response?.schema ?? defaultSchema) as TResolvedResponseSchema<C, D>;
  }

  static resolveCountConfig<C extends ICustomizableRoutes['count']>(opts: {
    config: C;
    isStrict: boolean;
  }) {
    const { config, isStrict } = opts;
    const DefaultQuerySchema = z
      .object({
        where: isStrict
          ? WhereSchema
          : z.optional(WhereSchema).openapi({ description: 'Filter conditions' }),
      })
      .openapi({ description: 'Count query params' });

    return {
      request: {
        query: config?.request?.query ?? DefaultQuerySchema,
        headers: config?.request?.headers ?? TrackableHeadersSchema,
      },
      response: {
        description: 'Total count of matching records',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema: CountSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  static resolveFindConfig<
    C extends ICustomizableRoutes['find'],
    FindSchema extends TAnyObjectSchema,
  >(opts: { config: C; selectSchema: FindSchema }) {
    const { config, selectSchema } = opts;
    const defaultQuery = FilterQuerySchema;
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(z.array(selectSchema));

    return {
      request: {
        query: config?.request?.query ?? defaultQuery,
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Array of matching records (with optional count)',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? findResponseHeaders,
      },
    };
  }

  static resolveFindByIdConfig<
    C extends ICustomizableRoutes['findById'],
    FindByIdSchema extends TAnyObjectSchema,
  >(opts: { idType: TIdSchemaType; config: C; selectSchema: FindByIdSchema }) {
    const { config, selectSchema, idType } = opts;
    const defaultQuery = FilterQuerySchema.openapi({
      description: 'Filter with fields, order, include (where ignored)',
    });
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        params: RouteConfigResolver.resolveIdParams({ config, idType }),
        query: config?.request?.query ?? defaultQuery,
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Single record matching ID or null',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  static resolveFindOneConfig<
    C extends ICustomizableRoutes['findOne'],
    FindOneSchema extends TAnyObjectSchema,
  >(opts: { config: C; selectSchema: FindOneSchema }) {
    const { config, selectSchema } = opts;
    const defaultQuery = FilterQuerySchema.openapi({
      description: 'Filter with where, fields, order, include',
    });
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        query: config?.request?.query ?? defaultQuery,
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'First matching record or null',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  /** `serverStampedKeys` - the keys the default body leaves out. */
  static resolveCreateConfig<
    C extends ICustomizableRoutes['create'],
    SelectSchema extends TAnyObjectSchema,
    CreateSchema extends TAnyObjectSchema,
  >(opts: {
    config: C;
    selectSchema: SelectSchema;
    createSchema: CreateSchema;
    serverStampedKeys?: string[];
  }) {
    const { config, selectSchema, createSchema, serverStampedKeys = [] } = opts;
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        body:
          config?.request?.body ??
          RouteConfigResolver.toWriteBodySchema({
            schema: createSchema,
            route: 'create',
            serverStampedKeys,
          }),
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Created record with generated fields (id, createdAt, etc.)',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveUpdateByIdConfig<
    C extends ICustomizableRoutes['updateById'],
    SelectSchema extends TAnyObjectSchema,
    UpdateSchema extends TAnyObjectSchema,
  >(opts: {
    idType: TIdSchemaType;
    config: C;
    selectSchema: SelectSchema;
    updateSchema: UpdateSchema;
    serverStampedKeys: string[];
  }) {
    const { config, selectSchema, updateSchema, idType, serverStampedKeys } = opts;
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        params: RouteConfigResolver.resolveIdParams({ config, idType }),
        body:
          config?.request?.body ??
          RouteConfigResolver.toWriteBodySchema({
            schema: updateSchema,
            route: 'updateById',
            serverStampedKeys,
          }),
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Updated record with all current fields',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveUpdateByConfig<
    C extends ICustomizableRoutes['updateBy'],
    SelectSchema extends TAnyObjectSchema,
    UpdateSchema extends TAnyObjectSchema,
  >(opts: {
    config: C;
    selectSchema: SelectSchema;
    updateSchema: UpdateSchema;
    serverStampedKeys: string[];
  }) {
    const { config, selectSchema, updateSchema, serverStampedKeys } = opts;
    const DefaultQuerySchema = z.object({ where: WhereSchema.optional() }).openapi({
      description:
        'Where condition selecting the records to update - here or in the body, not both',
    });

    // Built only without a custom body: a custom body must not trip the entity schema's checks.
    const buildDefaultBody = () => {
      const writableSchema = RouteConfigResolver.toWriteBodySchema({
        schema: updateSchema,
        route: 'updateBy',
        serverStampedKeys,
      });

      // A model with a real `where` column keeps it: the body reserves the name only when it is
      // free, and the handler then simply finds no `where` there.
      return 'where' in writableSchema.shape
        ? writableSchema
        : writableSchema.extend({ where: WhereSchema.optional() });
    };

    const defaultSchema = RouteConfigResolver.conditionalCountResponse(z.array(selectSchema));

    return {
      request: {
        query: config?.request?.query ?? DefaultQuerySchema,
        body: config?.request?.body ?? buildDefaultBody(),
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Array of updated records',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveDeleteByIdConfig<
    C extends ICustomizableRoutes['deleteById'],
    SelectSchema extends TAnyObjectSchema,
  >(opts: { idType: TIdSchemaType; config: C; selectSchema: SelectSchema }) {
    const { config, selectSchema, idType } = opts;
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        params: RouteConfigResolver.resolveIdParams({ config, idType }),
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Deleted record data',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveDeleteByConfig<
    C extends ICustomizableRoutes['deleteBy'],
    SelectSchema extends TAnyObjectSchema,
  >(opts: { config: C; selectSchema: SelectSchema }) {
    const { config, selectSchema } = opts;
    const DefaultQuerySchema = z.object({ where: WhereSchema.optional() }).openapi({
      description:
        'Where condition selecting the records to delete - here or in the body, not both',
    });
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(z.array(selectSchema));

    return {
      request: {
        query: config?.request?.query ?? DefaultQuerySchema,
        // No DEFAULT body schema. Declaring one makes `@hono/zod-openapi` gate the media type, and a
        // client that sends `content-type: application/json` with no body then gets 400 where it used
        // to get 200. The handler reads the body itself; name one here to get the Swagger editor.
        body: config?.request?.body,
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Array of deleted records',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveRestoreByIdConfig<
    C extends ICustomizableRoutes['restoreById'],
    SelectSchema extends TAnyObjectSchema,
  >(opts: { idType: TIdSchemaType; config: C; selectSchema: SelectSchema }) {
    const { config, selectSchema, idType } = opts;
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(selectSchema);

    return {
      request: {
        params: RouteConfigResolver.resolveIdParams({ config, idType }),
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Restored record data',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  private static resolveRestoreByConfig<
    C extends ICustomizableRoutes['restoreBy'],
    SelectSchema extends TAnyObjectSchema,
  >(opts: { config: C; selectSchema: SelectSchema }) {
    const { config, selectSchema } = opts;
    const DefaultQuerySchema = z.object({ where: WhereSchema.optional() }).openapi({
      description: 'Where condition selecting the deleted records to restore',
    });
    const defaultSchema = RouteConfigResolver.conditionalCountResponse(z.array(selectSchema));

    return {
      request: {
        query: config?.request?.query ?? DefaultQuerySchema,
        headers: config?.request?.headers ?? DefaultRequestHeadersSchema,
      },
      response: {
        description: 'Array of restored records',
        schema: RouteConfigResolver.resolveResponseSchema({ config, defaultSchema }),
        headers: config?.response?.headers ?? commonResponseHeaders,
      },
    };
  }

  /**
   * The authentication of one route: its own `authenticate` wins over the controller's, field by field. A public route
   * has none: `{ skip: true }`, or no `authenticate` anywhere. Shared by every controller factory so the priority is
   * written once.
   */
  static resolveAuthenticate(opts: {
    controller?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
    endpoint?: TRouteAuthenticateConfig;
  }): { strategies?: TAuthStrategy[]; mode?: TAuthMode } | undefined {
    const { controller, endpoint } = opts;

    if (endpoint?.skip === true || (!endpoint && !controller)) {
      return undefined;
    }

    // A config that names no strategy is kept: building the route refuses it.
    return {
      strategies: endpoint?.strategies ?? controller?.strategies,
      mode: endpoint?.mode ?? controller?.mode,
    };
  }

  /** The authorization of one route. Priority: endpoint authenticate.skip > endpoint authorize.skip > endpoint authorize > controller authorize. */
  static resolveAuthorize(opts: {
    controller?: TRouteAuthorizeConfig;
    endpoint?: TRouteAuthConfig;
  }): IAuthorizationSpec | IAuthorizationSpec[] | undefined {
    const { controller, endpoint } = opts;

    if (endpoint?.authenticate?.skip === true) {
      return undefined;
    }

    const authorize = endpoint?.authorize ?? controller;

    if (authorize == null || Array.isArray(authorize)) {
      return authorize;
    }

    // Two steps, so the types keep `{ skip: true }` out of what is returned.
    if ('action' in authorize) {
      return 'skip' in authorize && authorize.skip === true ? undefined : authorize;
    }

    // `skip: false` names no spec: the empty list makes the route refuse it, naming itself.
    return authorize.skip === true ? undefined : [];
  }

  /**
   * The specs one route or RPC runs. An empty list, or an entry without `action` and `resource`, is refused at boot:
   * it would leave the route with no check. `name` opens the error message.
   */
  static toAuthorizeSpecs(opts: {
    authorize: IAuthorizationSpec | IAuthorizationSpec[];
    name: string;
  }): IAuthorizationSpec[] {
    const { authorize, name } = opts;
    const specs = Array.isArray(authorize) ? authorize : [authorize];
    const isNamed = specs.every((spec) => {
      return Boolean(spec?.action && spec.resource);
    });

    if (specs.length === 0 || !isNamed) {
      throw getError({
        message: `${name}: authorize names no spec | give each one action and resource, or remove authorize (a generated route takes { skip: true })`,
      });
    }

    return specs;
  }

  /**
   * Generates the route configurations of a CRUD controller: one for each route listed in `routes`, none for
   * the rest. `serverStampedKeys` - the keys the default write bodies leave out.
   */
  static defineControllerRouteConfigs<
    SelectSchema extends TAnyObjectSchema,
    CreateSchema extends TAnyObjectSchema,
    UpdateSchema extends TAnyObjectSchema,
  >(opts: {
    isStrict: boolean;
    idType: TIdSchemaType;
    authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };
    authorize?: IAuthorizationSpec | IAuthorizationSpec[];
    schema: { select: SelectSchema; create: CreateSchema; update: UpdateSchema };
    serverStampedKeys?: string[];
    routes?: TCRUDRoutes;
  }) {
    const {
      isStrict,
      idType,
      authenticate: controllerAuth,
      authorize: controllerAuthorize,
      schema: { select: selectSchema, create: createSchema, update: updateSchema },
      serverStampedKeys = [],
      routes,
    } = opts;

    /** The overrides of a listed route (`true` has none), or `undefined` for a route that is not listed. */
    const configOf = (routeKey: keyof ICustomizableRoutes) => {
      const value = routes?.[routeKey];

      return value === true ? {} : value;
    };

    /** Priority: endpoint authenticate > controller authenticate. */
    const resolveRouteAuth = (routeKey: keyof ICustomizableRoutes) => {
      return RouteConfigResolver.resolveAuthenticate({
        controller: controllerAuth,
        endpoint: configOf(routeKey)?.authenticate,
      });
    };

    /** Priority: endpoint authenticate.skip > endpoint authorize.skip > endpoint authorize > controller authorize. */
    const resolveRouteAuthorize = (routeKey: keyof ICustomizableRoutes) => {
      return RouteConfigResolver.resolveAuthorize({
        controller: controllerAuthorize,
        endpoint: configOf(routeKey),
      });
    };

    const countConfig = configOf('count');
    const count =
      countConfig && RouteConfigResolver.resolveCountConfig({ config: countConfig, isStrict });
    const findConfig = configOf('find');
    const find =
      findConfig && RouteConfigResolver.resolveFindConfig({ config: findConfig, selectSchema });
    const findByIdConfig = configOf('findById');
    const findById =
      findByIdConfig &&
      RouteConfigResolver.resolveFindByIdConfig({ config: findByIdConfig, selectSchema, idType });
    const findOneConfig = configOf('findOne');
    const findOne =
      findOneConfig &&
      RouteConfigResolver.resolveFindOneConfig({ config: findOneConfig, selectSchema });
    const createConfig = configOf('create');
    const create =
      createConfig &&
      RouteConfigResolver.resolveCreateConfig({
        config: createConfig,
        selectSchema,
        createSchema,
        serverStampedKeys,
      });
    const updateByIdConfig = configOf('updateById');
    const updateById =
      updateByIdConfig &&
      RouteConfigResolver.resolveUpdateByIdConfig({
        config: updateByIdConfig,
        selectSchema,
        updateSchema,
        idType,
        serverStampedKeys,
      });
    const updateByConfig = configOf('updateBy');
    const updateBy =
      updateByConfig &&
      RouteConfigResolver.resolveUpdateByConfig({
        config: updateByConfig,
        selectSchema,
        updateSchema,
        serverStampedKeys,
      });
    const deleteByIdConfig = configOf('deleteById');
    const deleteById =
      deleteByIdConfig &&
      RouteConfigResolver.resolveDeleteByIdConfig({
        config: deleteByIdConfig,
        selectSchema,
        idType,
      });
    const deleteByConfig = configOf('deleteBy');
    const deleteBy =
      deleteByConfig &&
      RouteConfigResolver.resolveDeleteByConfig({ config: deleteByConfig, selectSchema });
    const restoreByIdConfig = configOf('restoreById');
    const restoreById =
      restoreByIdConfig &&
      RouteConfigResolver.resolveRestoreByIdConfig({
        config: restoreByIdConfig,
        selectSchema,
        idType,
      });
    const restoreByConfig = configOf('restoreBy');
    const restoreBy =
      restoreByConfig &&
      RouteConfigResolver.resolveRestoreByConfig({ config: restoreByConfig, selectSchema });

    const rs = {
      ...(count && {
        COUNT: {
          method: HTTP.Methods.GET,
          path: RESTPaths.COUNT,
          description: 'Count records matching where condition',
          authenticate: resolveRouteAuth('count'),
          authorize: resolveRouteAuthorize('count'),
          request: count.request,
          responses: OpenAPIResponse.json(count.response),
        },
      }),

      ...(find && {
        FIND: {
          method: HTTP.Methods.GET,
          path: RESTPaths.ROOT,
          description: 'Find records with filter, pagination, sorting, and relations',
          authenticate: resolveRouteAuth('find'),
          authorize: resolveRouteAuthorize('find'),
          request: find.request,
          responses: OpenAPIResponse.json(find.response),
        },
      }),

      ...(findById && {
        FIND_BY_ID: {
          method: HTTP.Methods.GET,
          path: '/{id}',
          description: 'Find single record by ID',
          authenticate: resolveRouteAuth('findById'),
          authorize: resolveRouteAuthorize('findById'),
          request: findById.request,
          responses: OpenAPIResponse.json(findById.response),
        },
      }),

      ...(findOne && {
        FIND_ONE: {
          method: HTTP.Methods.GET,
          path: RESTPaths.FIND_ONE,
          description: 'Find first record matching filter',
          authenticate: resolveRouteAuth('findOne'),
          authorize: resolveRouteAuthorize('findOne'),
          request: findOne.request,
          responses: OpenAPIResponse.json(findOne.response),
        },
      }),

      ...(create && {
        CREATE: {
          method: HTTP.Methods.POST,
          path: RESTPaths.ROOT,
          description: 'Create new record',
          authenticate: resolveRouteAuth('create'),
          authorize: resolveRouteAuthorize('create'),
          request: {
            body: OpenAPIResponse.jsonContent({
              description: 'Record data (required fields must be provided)',
              schema: create.request.body,
            }),
            headers: create.request.headers,
          },
          responses: {
            [HTTP.ResultCodes.RS_2.Created]: {
              ...OpenAPIResponse.jsonContent(create.response),
              headers: create.response.headers,
            },
            ...OpenAPIResponse.errors(),
          },
        },
      }),

      ...(updateById && {
        UPDATE_BY_ID: {
          method: HTTP.Methods.PATCH,
          path: '/{id}',
          description: 'Partial update record by ID',
          authenticate: resolveRouteAuth('updateById'),
          authorize: resolveRouteAuthorize('updateById'),
          request: {
            params: updateById.request.params,
            body: OpenAPIResponse.jsonContent({
              description: 'Partial data (only changed fields)',
              schema: updateById.request.body,
            }),
            headers: updateById.request.headers,
          },
          responses: OpenAPIResponse.json(updateById.response),
        },
      }),

      ...(updateBy && {
        UPDATE_BY: {
          method: HTTP.Methods.PATCH,
          path: RESTPaths.ROOT,
          description: 'Bulk update records matching where condition',
          authenticate: resolveRouteAuth('updateBy'),
          authorize: resolveRouteAuthorize('updateBy'),
          request: {
            query: updateBy.request.query,
            body: OpenAPIResponse.jsonContent({
              description: 'Partial data to apply to all matches',
              schema: updateBy.request.body,
            }),
            headers: updateBy.request.headers,
          },
          responses: OpenAPIResponse.json(updateBy.response),
        },
      }),

      ...(deleteById && {
        DELETE_BY_ID: {
          method: HTTP.Methods.DELETE,
          path: '/{id}',
          description: 'Delete record by ID (irreversible)',
          authenticate: resolveRouteAuth('deleteById'),
          authorize: resolveRouteAuthorize('deleteById'),
          request: deleteById.request,
          responses: OpenAPIResponse.json(deleteById.response),
        },
      }),

      ...(deleteBy && {
        DELETE_BY: {
          method: HTTP.Methods.DELETE,
          path: RESTPaths.ROOT,
          description: 'Bulk delete records matching where condition (irreversible)',
          authenticate: resolveRouteAuth('deleteBy'),
          authorize: resolveRouteAuthorize('deleteBy'),
          request: {
            query: deleteBy.request.query,
            ...(deleteBy.request.body
              ? {
                  body: OpenAPIResponse.jsonContent({
                    description: 'Where condition, when it does not fit in the query',
                    schema: deleteBy.request.body,
                    required: false,
                  }),
                }
              : {}),
            headers: deleteBy.request.headers,
          },
          responses: OpenAPIResponse.json(deleteBy.response),
        },
      }),

      ...(restoreById && {
        RESTORE_BY_ID: {
          method: HTTP.Methods.POST,
          path: '/{id}/restore',
          description: 'Restore a soft-deleted record by ID',
          authenticate: resolveRouteAuth('restoreById'),
          authorize: resolveRouteAuthorize('restoreById'),
          request: restoreById.request,
          responses: OpenAPIResponse.json(restoreById.response),
        },
      }),

      ...(restoreBy && {
        RESTORE_BY: {
          method: HTTP.Methods.POST,
          path: RESTPaths.RESTORE,
          description: 'Restore the soft-deleted records matching where condition',
          authenticate: resolveRouteAuth('restoreBy'),
          authorize: resolveRouteAuthorize('restoreBy'),
          request: restoreBy.request,
          responses: OpenAPIResponse.json(restoreBy.response),
        },
      }),
    } as const;

    return rs;
  }
}
