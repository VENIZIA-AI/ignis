import { HTTP } from '#src/common/constants/http';
import { Value } from '@venizia/ignis-inversion';
import { BaseHelper } from '#src/modules/base';
import { getError } from '#src/modules/error/index';
import { URLBuilder } from '../url/url-builder.ts';
import { type TFetcherVariant } from './common/index.ts';
import { type IFetchable, type IRequestOptions } from './fetcher/base-fetcher.ts';
import { type TFetcherResponse, type TFetcherWorker } from './fetcher/common/index.ts';

/** Base of a client for one third-party HTTP API: holds the `baseURL` and a fetcher, and builds request urls from path segments. `getRequestURL` throws a 500 error when no base url is set. */
export class BaseNetworkRequest<T extends TFetcherVariant> extends BaseHelper {
  protected baseURL: string;
  protected fetcher: IFetchable<T, IRequestOptions, TFetcherResponse<T>, TFetcherWorker<T>>;

  constructor(opts: {
    name: string;
    baseURL?: string;
    /** Renamed to `baseURL` in 0.5.1. */
    baseUrl?: never;
    fetcher: IFetchable<T, IRequestOptions, TFetcherResponse<T>, TFetcherWorker<T>>;
  }) {
    super({ scope: opts.name, identifier: opts.name });
    this.baseURL = opts.baseURL ?? '';
    this.fetcher = opts.fetcher;
  }

  /** The paths as one path: each with one leading slash. */
  getRequestPath(opts: { paths: Array<string> }) {
    return URLBuilder.toText({ baseURL: '', paths: opts?.paths ?? [] });
  }

  /**
   * The url of a request: the base and the paths, checked by `URLBuilder.join`. A path may not be a dot segment, hide one,
   * carry a backslash or a control character; a relative base is resolved against the page.
   */
  getRequestURL(opts: {
    baseURL?: string;
    /** Renamed to `baseURL` in 0.5.1. */
    baseUrl?: never;
    paths: Array<string>;
  }) {
    const baseURL = opts?.baseURL ?? this.baseURL ?? '';

    if (!baseURL || Value.isEmpty({ value: baseURL })) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: '[getRequestURL] Invalid configuration for third party request base url!',
      });
    }

    const url = URLBuilder.join({
      baseURL,
      paths: opts?.paths ?? [],
      scope: this.scope,
    });

    return url.toString();
  }

  getNetworkService() {
    return this.fetcher;
  }

  getWorker(): TFetcherWorker<T> {
    return this.fetcher.getWorker();
  }
}
