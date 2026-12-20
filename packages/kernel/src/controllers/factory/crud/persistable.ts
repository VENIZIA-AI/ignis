import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import { RequestErrors } from '#src/middlewares/common/errors';
import type { AbstractEntity } from '#src/models/base';
import type { IdType } from '#src/models/index';
import type { IRestorableRepository } from '#src/repositories/common/types/contracts';
import { WhereQuerySchema } from '#src/repositories/query-schemas/index';
import type { TWhere } from '@venizia/ignis-filter';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { Env, Schema } from 'hono';
import type { TEntityDataObject, TEntityPersistObject, TRouteContext } from '../../common/index.ts';
import { ResponseFormats } from '../../common/index.ts';
import { ReadableCRUDController } from './readable.ts';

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
export abstract class PersistableCRUDController<
  TEntity extends AbstractEntity<TAnyObjectSchema> = AbstractEntity<TAnyObjectSchema>,
  RouteEnv extends Env = Env,
  RouteSchema extends Schema = {},
  BasePath extends string = '/',
  ConfigurableOptions extends object = {},
  TDataObject extends object = TEntityDataObject<TEntity>,
  TPersistObject extends object = TEntityPersistObject<TEntity>,
> extends ReadableCRUDController<
  TEntity,
  RouteEnv,
  RouteSchema,
  BasePath,
  ConfigurableOptions,
  TDataObject,
  TPersistObject
> {
  /** POST / */
  async create(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const data = context.req.valid<TPersistObject>('json');

    const rs = await this.measure({
      scope: 'create',
      args: data,
      task: async () => {
        const payload = await this.repository.create({ data });

        return this.respond<TDataObject>({
          context,
          format: ResponseFormats.OBJECT,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Created);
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
  async updateById(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: IdType }>('param');
    const data = context.req.valid<Partial<TPersistObject>>('json');
    this.assertNonEmptyUpdate({ scope: 'updateById', data });

    const rs = await this.measure({
      scope: 'updateById',
      args: { id, data },
      task: async () => {
        const payload = await this.repository.updateById({ id, data });

        return this.respond<TDataObject>({
          context,
          format: ResponseFormats.OBJECT,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }

  /** PATCH / */
  async updateBy(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { where: queryWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('query');
    const { where: bodyWhere } = context.req.valid<{ where?: TWhere<TDataObject> }>('json');
    // A COPY: `where` selects rows and is never written, and hono hands the same validated object to
    // an override that calls this through `super`.
    const data: Partial<TPersistObject> = { ...context.req.valid<Partial<TPersistObject>>('json') };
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

    const rs = await this.measure({
      scope: 'updateBy',
      args: { where, data },
      task: async () => {
        const payload = await this.repository.updateBy({ where, data });

        return this.respond<Array<TDataObject>>({
          context,
          format: ResponseFormats.ARRAY,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }

  /** DELETE /:id */
  async deleteById(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: IdType }>('param');

    const rs = await this.measure({
      scope: 'deleteById',
      args: { id },
      task: async () => {
        const payload = await this.repository.deleteById({ id });

        return this.respond<TDataObject>({
          context,
          format: ResponseFormats.OBJECT,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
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
      task: async () => {
        const payload = await this.repository.deleteBy({ where });

        return this.respond<Array<TDataObject>>({
          context,
          format: ResponseFormats.ARRAY,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }

  /** POST /:id/restore */
  async restoreById(opts: { context: TRouteContext<RouteEnv> }) {
    const { context } = opts;
    const { id } = context.req.valid<{ id: IdType }>('param');
    const repository = restorableOf<TDataObject>({
      repository: this.repository,
      scope: this.constructor.name,
    });

    const rs = await this.measure({
      scope: 'restoreById',
      args: { id },
      task: async () => {
        const payload = await repository.restoreById<TDataObject>({ id });

        return this.respond<TDataObject>({
          context,
          format: ResponseFormats.OBJECT,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }

  /** POST /restore */
  async restoreBy(opts: { context: TRouteContext<RouteEnv> }) {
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

    const rs = await this.measure({
      scope: 'restoreBy',
      args: { where },
      task: async () => {
        const payload = await repository.restoreBy<TDataObject>({ where });

        return this.respond<Array<TDataObject>>({
          context,
          format: ResponseFormats.ARRAY,
          payload,
        });
      },
    });

    return context.json(rs, HTTP.ResultCodes.RS_2.Ok);
  }
}
