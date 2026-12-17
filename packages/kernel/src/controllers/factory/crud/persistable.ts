import type { IdType } from '@/models';
import type { AbstractEntity } from '@/models/base';
import { RequestErrors } from '@/middlewares/common/errors';
import { WhereQuerySchema } from '@/repositories/query-schemas';
import type { TWhere } from '@venizia/ignis-filter';
import type { TAnyObjectSchema } from '@/controllers/common/schema-builders';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { Env, Schema } from 'hono';
import type { TEntityDataObject, TEntityPersistObject, TRouteContext } from '../../common';
import type { IRestorableRepository } from '@/repositories/common/types/contracts';
import { ReadableCrudController } from './readable';
import { ResponseFormats } from '../../common';

const isRestorable = <TDataObject extends object>(
  repository: object,
): repository is IRestorableRepository<TDataObject> => {
  return 'restoreById' in repository && 'restoreBy' in repository;
};

/** The factory refuses to list a restore route over a repository without the restore methods, so this is the backstop for a controller built by hand. */
const restorableOf = <TDataObject extends object>(opts: {
  repository: object;
  scope: string;
}): IRestorableRepository<TDataObject> => {
  if (!isRestorable<TDataObject>(opts.repository)) {
    throw getError({ message: `[${opts.scope}] The repository has no restoreById and restoreBy` });
  }

  return opts.repository;
};

/** Write tier: create / updateById / updateBy / deleteById / deleteBy, and the restore verbs for a repository that has them. Inherits the read verbs. */
export abstract class PersistableCrudController<
  TEntity extends AbstractEntity<TAnyObjectSchema> = AbstractEntity<TAnyObjectSchema>,
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  TDataObject extends object = TEntityDataObject<TEntity>,
  TPersistObject extends object = TEntityPersistObject<TEntity>,
> extends ReadableCrudController<
  TEntity,
  RouteEnv,
  RouteSchema,
  BasePath,
  ConfigurableOptions,
  TDataObject,
  TPersistObject
> {
  /** POST / */
  create(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const data = context.req.valid<TPersistObject>('json');

    return this.measure({
      scope: 'create',
      args: data,
      task: () => {
        return this.repository.create({ data }).then((payload) => {
          return this.respond<TDataObject>({
            context,
            format: ResponseFormats.OBJECT,
            payload,
          });
        });
      },
    }).then((rs) => {
      return context.json(rs, HTTP.ResultCodes.RS_2.Created);
    });
  }

  /**
   * 400 when the validated body leaves no field to write - `{}`, or only keys the body schema drops.
   * The repository would otherwise fail with a 500.
   */
  assertNonEmptyUpdate(opts: { scope: string; data: object }): void {
    const { scope, data } = opts;

    if (Object.keys(data).length === 0) {
      throw getError({
        error: RequestErrors.NOTHING_TO_UPDATE,
        message: `[${scope}] Nothing to update | The body has no field this route writes`,
        logLevel: 'warn',
      });
    }
  }

  /** PATCH /:id */
  updateById(opts: { context: TRouteContext<RouteEnv> }) {
    return new Promise<Response>((resolve) => {
      const { context } = opts;
      const { id } = context.req.valid<{ id: IdType }>('param');
      const data = context.req.valid<Partial<TPersistObject>>('json');
      this.assertNonEmptyUpdate({ scope: 'updateById', data });

      resolve(
        this.measure({
          scope: 'updateById',
          args: { id, data },
          task: () => {
            return this.repository.updateById({ id, data }).then((payload) => {
              return this.respond<TDataObject>({
                context,
                format: ResponseFormats.OBJECT,
                payload,
              });
            });
          },
        }).then((rs) => {
          return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
        }),
      );
    });
  }

  /** PATCH / */
  updateBy(opts: { context: TRouteContext<RouteEnv> }) {
    return new Promise<Response>((resolve) => {
      const work = () => {
        const { context } = opts;
        const { where: queryWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('query');
        const { where: bodyWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('json');
        // A COPY: `where` selects rows and is never written, and hono hands the same validated object to
        // an override that calls this through `super`.
        const data: Partial<TPersistObject> = {
          ...context.req.valid<Partial<TPersistObject>>('json'),
        };
        Reflect.deleteProperty(data, 'where');
        this.assertNonEmptyUpdate({ scope: 'updateBy', data });

        const resolved = this.resolveBulkWhere({
          context,
          where: { fromQuery: queryWhere, fromBody: bodyWhere },
        });

        if (resolved.error !== undefined) {
          return resolved.error;
        }

        const { where } = resolved;

        this.assertRequestFilter({ filter: { where } });

        return this.measure({
          scope: 'updateBy',
          args: { where, data },
          task: () => {
            return this.repository.updateBy({ where, data }).then((payload) => {
              return this.respond<Array<TDataObject>>({
                context,
                format: ResponseFormats.ARRAY,
                payload,
              });
            });
          },
        }).then((rs) => {
          return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
        });
      };

      resolve(work());
    });
  }

  /** DELETE /:id */
  deleteById(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: IdType }>('param');

    return this.measure({
      scope: 'deleteById',
      args: { id },
      task: () => {
        return this.repository.deleteById({ id }).then((payload) => {
          return this.respond<TDataObject>({
            context,
            format: ResponseFormats.OBJECT,
            payload,
          });
        });
      },
    }).then((rs) => {
      return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
    });
  }

  /** DELETE / */
  async deleteBy(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { where: queryWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('query');
    // Read here, not declared on the route: a declared body schema would gate the media type and answer
    // 400 to a client that sends a content-type and no body. A body that is not JSON is simply not a `where`;
    // a JSON body is checked, and one that is not `{ where? }` answers 400.
    let raw: unknown;

    try {
      const parsed: unknown = await context.req.json();
      raw = parsed;
      // eslint-disable-next-line @venizia/no-silent-catch -- a body that is not JSON is not a `where`; the bulk delete then relies on the query alone and nothing else is lost
    } catch {
      raw = undefined;
    }

    const body = raw === undefined ? undefined : WhereQuerySchema.safeParse(raw);

    if (body && !body.success) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: '[deleteBy] The request body must be JSON shaped { where?: filter }',
      });
    }

    const resolved = this.resolveBulkWhere({
      context,
      where: { fromQuery: queryWhere, fromBody: body?.data.where },
    });

    if (resolved.error !== undefined) {
      return resolved.error;
    }

    const { where } = resolved;

    this.assertRequestFilter({ filter: { where } });

    const rs = await this.measure({
      scope: 'deleteBy',
      args: { where },
      task: () => {
        return this.repository.deleteBy({ where }).then((payload) => {
          return this.respond<Array<TDataObject>>({
            context,
            format: ResponseFormats.ARRAY,
            payload,
          });
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }

  /** POST /:id/restore */
  restoreById(opts: { context: TRouteContext<RouteEnv> }) {
    return new Promise<Response>((resolve) => {
      const { context } = opts;
      const { id } = context.req.valid<{ id: IdType }>('param');
      const repository = restorableOf<TDataObject>({
        repository: this.repository,
        scope: this.constructor.name,
      });

      resolve(
        this.measure({
          scope: 'restoreById',
          args: { id },
          task: () => {
            return repository.restoreById<TDataObject>({ id }).then((payload) => {
              return this.respond<TDataObject>({
                context,
                format: ResponseFormats.OBJECT,
                payload,
              });
            });
          },
        }).then((rs) => {
          return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
        }),
      );
    });
  }

  /** POST /restore */
  restoreBy(opts: { context: TRouteContext<RouteEnv> }) {
    return new Promise<Response>((resolve) => {
      const work = () => {
        const { context } = opts;
        const { where: queryWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('query');
        const repository = restorableOf<TDataObject>({
          repository: this.repository,
          scope: this.constructor.name,
        });

        const resolved = this.resolveBulkWhere({ context, where: { fromQuery: queryWhere } });

        if (resolved.error !== undefined) {
          return resolved.error;
        }

        const { where } = resolved;

        this.assertRequestFilter({ filter: { where } });

        return this.measure({
          scope: 'restoreBy',
          args: { where },
          task: () => {
            return repository.restoreBy<TDataObject>({ where }).then((payload) => {
              return this.respond<Array<TDataObject>>({
                context,
                format: ResponseFormats.ARRAY,
                payload,
              });
            });
          },
        }).then((rs) => {
          return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
        });
      };

      resolve(work());
    });
  }
}
