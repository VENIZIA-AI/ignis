import { type ISize, SizeMultipliers } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { StaticAssetDefaults } from './constants.ts';
import type {
  TStaticAssetLimit,
  TStaticAssetLimitContext,
  TStaticAssetServerUploadOptions,
} from './types.ts';

/** The two limits of a server upload, resolved: `maxBytes` is absent when the route has no size limit of its own. */
export interface IStaticAssetServerUploadLimits {
  maxBytes?: number;
  maxFiles: number;
}

/** Reads an upload limit given as a value, a `Promise` or a resolver, and answers a plain number. */
export class StaticAssetLimits {
  /** One answer per request: the body limit that runs before the body and the handler that runs after it read the same one, so a resolver is called once. */
  private static readonly SERVER_UPLOAD = new WeakMap<
    TStaticAssetLimitContext,
    Promise<IStaticAssetServerUploadLimits>
  >();

  /** The limit itself. A resolver runs with the request; with none to give, it is refused, because a limit that cannot be read must never read as no limit. */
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
        message: `[StaticAssetLimits] ${name} is a resolver and needs the request to read | call it from a route, or pass a value`,
      });
    }

    return limit({ context });
  }

  static async resolveBytes(opts: {
    limit: TStaticAssetLimit<ISize>;
    context?: TStaticAssetLimitContext;
    name: string;
  }): Promise<number> {
    const size = await StaticAssetLimits.resolve(opts);

    return SizeMultipliers.require({ size, name: opts.name });
  }

  static async resolveCount(opts: {
    limit: TStaticAssetLimit<number>;
    context?: TStaticAssetLimitContext;
    name: string;
  }): Promise<number> {
    const count = await StaticAssetLimits.resolve(opts);

    return StaticAssetLimits.requireCount({ count, name: opts.name });
  }

  private static requireCount(opts: { count: number; name: string }): number {
    const { count, name } = opts;

    if (!Number.isSafeInteger(count) || count < 1) {
      throw getError({
        message: `[StaticAssetLimits] ${name} must be a positive integer | value: ${String(count)}`,
      });
    }

    return count;
  }

  /** Startup check of a plain size: a resolver and a `Promise` cannot be read before a request, so they are checked when they answer. */
  static assertPlainSize(opts: { limit: TStaticAssetLimit<ISize>; name: string }): void {
    const { limit, name } = opts;

    if (typeof limit !== 'function' && !(limit instanceof Promise)) {
      SizeMultipliers.require({ size: limit, name });
    }
  }

  /** Startup check of a plain count, for the reason {@link assertPlainSize} gives. */
  static assertPlainCount(opts: { limit: TStaticAssetLimit<number>; name: string }): void {
    const { limit, name } = opts;

    if (typeof limit !== 'function' && !(limit instanceof Promise)) {
      StaticAssetLimits.requireCount({ count: limit, name });
    }
  }

  /** The limits of this request's server upload, resolved on the first read. */
  static serverUpload(opts: {
    context: TStaticAssetLimitContext;
    serverUpload: Pick<TStaticAssetServerUploadOptions, 'maxSize' | 'maxFiles'>;
  }): Promise<IStaticAssetServerUploadLimits> {
    const { context, serverUpload } = opts;
    const known = StaticAssetLimits.SERVER_UPLOAD.get(context);

    if (known) {
      return known;
    }

    const resolved = StaticAssetLimits.readServerUpload({ context, serverUpload });

    StaticAssetLimits.SERVER_UPLOAD.set(context, resolved);

    return resolved;
  }

  private static async readServerUpload(opts: {
    context: TStaticAssetLimitContext;
    serverUpload: Pick<TStaticAssetServerUploadOptions, 'maxSize' | 'maxFiles'>;
  }): Promise<IStaticAssetServerUploadLimits> {
    const { context, serverUpload } = opts;

    const [maxBytes, maxFiles] = await Promise.all([
      serverUpload.maxSize === undefined
        ? undefined
        : StaticAssetLimits.resolveBytes({
            limit: serverUpload.maxSize,
            context,
            name: 'serverUpload.maxSize',
          }),
      StaticAssetLimits.resolveCount({
        limit: serverUpload.maxFiles ?? StaticAssetDefaults.MAX_UPLOAD_FILES,
        context,
        name: 'serverUpload.maxFiles',
      }),
    ]);

    return { maxBytes, maxFiles };
  }
}
