import { HTTP, type ISize, SizeMultipliers } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TStaticAssetLimit, TStaticAssetLimitContext } from './types.ts';

/** What `serverUpload` declares: the entry has already applied the default file count. */
interface IServerUploadOptions {
  maxSize?: TStaticAssetLimit<ISize>;
  maxFiles: TStaticAssetLimit<number>;
}

/** The two limits of a server upload, resolved: `maxBytes` is absent when the route has no size limit of its own. */
interface IStaticAssetServerUploadLimits {
  maxBytes?: number;
  maxFiles: number;
}

/** Reads an upload limit given as a value, a `Promise` or a resolver, and answers a plain number. */
export class StaticAssetLimit {
  /** One answer per request: the body limit that runs before the body and the handler that runs after it read the same one, so a resolver is called once. */
  private static readonly SERVER_UPLOAD = new WeakMap<
    TStaticAssetLimitContext,
    Promise<IStaticAssetServerUploadLimits>
  >();

  /** The limit itself. A resolver runs with the request; with none to give (a policy issued from code, not a route), it is refused, because a limit that cannot be read must never read as no limit. */
  static async resolve<Value extends ISize | number>(opts: {
    limit: TStaticAssetLimit<Value>;
    context?: TStaticAssetLimitContext;
    name: string;
  }): Promise<Value> {
    const { limit, context, name } = opts;

    if (typeof limit !== 'function') {
      return limit;
    }

    if (context === undefined) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[StaticAssetLimit] ${name} is a resolver and needs the request to read | call it from a route, or pass a value`,
      });
    }

    return limit({ context });
  }

  static async resolveBytes(opts: {
    limit: TStaticAssetLimit<ISize>;
    context?: TStaticAssetLimitContext;
    name: string;
  }): Promise<number> {
    const size = await StaticAssetLimit.resolve(opts);

    return SizeMultipliers.requireBytes({
      size,
      name: opts.name,
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
    });
  }

  static async resolveCount(opts: {
    limit: TStaticAssetLimit<number>;
    context?: TStaticAssetLimitContext;
    name: string;
  }): Promise<number> {
    const count = await StaticAssetLimit.resolve(opts);

    return StaticAssetLimit.requireCount({
      count,
      name: opts.name,
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
    });
  }

  private static requireCount(opts: { count: number; name: string; statusCode?: number }): number {
    const { count, name, statusCode } = opts;

    if (!Number.isSafeInteger(count) || count < 1) {
      throw getError({
        statusCode,
        message: `[StaticAssetLimit] ${name} must be a positive integer | value: ${String(count)}`,
      });
    }

    return count;
  }

  /** Startup check of a plain size: a resolver and a `Promise` cannot be read before a request, so they are checked when they answer. */
  static assertPlainSize(opts: { limit: TStaticAssetLimit<ISize>; name: string }): void {
    const { limit, name } = opts;

    if (typeof limit !== 'function' && !(limit instanceof Promise)) {
      SizeMultipliers.requireBytes({ size: limit, name });
    }
  }

  /** Startup check of a plain count, for the reason {@link assertPlainSize} gives. */
  static assertPlainCount(opts: { limit: TStaticAssetLimit<number>; name: string }): void {
    const { limit, name } = opts;

    if (typeof limit !== 'function' && !(limit instanceof Promise)) {
      StaticAssetLimit.requireCount({ count: limit, name });
    }
  }

  /** The limits of this request's server upload, resolved on the first read. */
  static serverUpload(opts: {
    context: TStaticAssetLimitContext;
    serverUpload: IServerUploadOptions;
  }): Promise<IStaticAssetServerUploadLimits> {
    const { context, serverUpload } = opts;
    const known = StaticAssetLimit.SERVER_UPLOAD.get(context);

    if (known) {
      return known;
    }

    const resolved = StaticAssetLimit.readServerUpload({ context, serverUpload });

    StaticAssetLimit.SERVER_UPLOAD.set(context, resolved);

    return resolved;
  }

  private static async readServerUpload(opts: {
    context: TStaticAssetLimitContext;
    serverUpload: IServerUploadOptions;
  }): Promise<IStaticAssetServerUploadLimits> {
    const { context, serverUpload } = opts;

    const [maxBytes, maxFiles] = await Promise.all([
      serverUpload.maxSize === undefined
        ? undefined
        : StaticAssetLimit.resolveBytes({
            limit: serverUpload.maxSize,
            context,
            name: 'serverUpload.maxSize',
          }),
      StaticAssetLimit.resolveCount({
        limit: serverUpload.maxFiles,
        context,
        name: 'serverUpload.maxFiles',
      }),
    ]);

    return { maxBytes, maxFiles };
  }
}
