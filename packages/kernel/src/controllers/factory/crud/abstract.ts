import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import type { AbstractEntity } from '#src/models/base';
import type { AbstractRepository } from '#src/repositories/index';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { Env, Schema } from 'hono';
import type {
  IAuthRouteConfig,
  TEntityDataObject,
  TEntityPersistObject,
  TRouteContext,
} from '../../common/index.ts';
import { BaseRESTController } from '../../rest/base.ts';

type TBulkWhereResolution<WhereType> =
  | { where: WhereType; error?: undefined }
  | { where?: undefined; error: Response };

/** Base tier of a generated CRUD controller - the repository handle; the response helpers (`respond`, `setListHeaders`) live on BaseRESTController so hand-written controllers share them. Read and write verbs are layered on by ReadableCRUDController / PersistableCRUDController. */
export abstract class AbstractCRUDController<
  TEntity extends AbstractEntity<TAnyObjectSchema> = AbstractEntity<TAnyObjectSchema>,
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  TDataObject extends object = TEntityDataObject<TEntity>,
  TPersistObject extends object = TEntityPersistObject<TEntity>,
> extends BaseRESTController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions> {
  repository: AbstractRepository<TDataObject, TPersistObject>;

  constructor(opts: {
    scope: string;
    isStrict?: boolean;
    repository: AbstractRepository<TDataObject, TPersistObject>;
    definitions: Record<string, IAuthRouteConfig>;
  }) {
    super({ scope: opts.scope, isStrict: opts.isStrict });
    this.repository = opts.repository;
    this.definitions = opts.definitions;
  }

  /**
   * Refuses (400) a filter the client sent when it names a field the model hides (`where`, `order`, an include scope).
   * The repository answers it; a stand-in that does not extend `AbstractRepository` has no hidden fields to hold the filter to.
   */
  assertRequestFilter(opts: {
    filter?: { where?: unknown; order?: unknown; include?: unknown };
  }): void {
    const repository: Partial<Pick<AbstractRepository<object>, 'assertRequestFilter'>> =
      this.repository;
    repository.assertRequestFilter?.(opts);
  }

  /** 400 when a bulk operation is missing its `where` filter; undefined when it is present. */
  bulkWhereError(opts: { context: TRouteContext<RouteEnv>; where?: object }) {
    const { context, where } = opts;

    if (!where || Object.keys(where).length === 0) {
      return context.json(
        { message: 'where filter is required for bulk operations' },
        HTTP.ResultCodes.RS_4.BadRequest,
      );
    }

    return undefined;
  }

  /** Bulk `where` from the query or the JSON body (long id lists outgrow a URL). Both, or none, is a 400. */
  resolveBulkWhere<WhereType extends object>(opts: {
    context: TRouteContext<RouteEnv>;
    where?: {
      fromQuery?: WhereType;
      fromBody?: WhereType;
    };
  }): TBulkWhereResolution<WhereType> {
    const { context, where: whereSources } = opts;
    const { fromQuery, fromBody } = whereSources ?? {};

    if (fromQuery !== undefined && fromBody !== undefined) {
      return {
        error: context.json(
          { message: 'where given in both the query and the body - send it in one' },
          HTTP.ResultCodes.RS_4.BadRequest,
        ),
      };
    }

    const where = fromQuery ?? fromBody;

    if (!where || Object.keys(where).length === 0) {
      return {
        error: context.json(
          { message: 'where filter is required for bulk operations' },
          HTTP.ResultCodes.RS_4.BadRequest,
        ),
      };
    }

    return { where };
  }
}
