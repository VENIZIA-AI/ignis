import { HTTPReadShapes, type THTTPReadShape } from './constants.ts';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError, HTTPHeader, NativeFetcher } from '@venizia/ignis-helpers/core';
import type { THTTPHeaders } from '@venizia/ignis-helpers/core';
import { HTTPExtraRequest } from '@venizia/ignis-kernel/repository';
import type { TExtraRequest, THTTPBody } from './types.ts';

/**
 * What `HTTPDataSource` puts on the wire and reads back off it: headers, request bodies, rows and
 * the path an error message names. Internal - not part of the `http` entry.
 */
export class HTTPWire {
  /** The connector always sends `x-request-count: false`; a caller header carrying it would contradict that. */
  static assertNoRequestCountHeader(opts: { headers: Headers; name: string }): void {
    const { headers, name } = opts;

    if (headers.has(HTTP.Headers.REQUEST_COUNT_DATA)) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[${name}] ${HTTP.Headers.REQUEST_COUNT_DATA} is owned by HTTPDataSource and always sent as false: rows come back bare, the total in Content-Range.`,
      });
    }
  }

  /**
   * The body as `fetch` takes it. Anything `fetch` already sends as a body passes through untouched;
   * any other object is JSON. Serialised ONCE, so the 401 retry sends the same bytes.
   */
  static toRequestBody(opts: { body?: THTTPBody }): {
    payload: RequestInit['body'];
    isJSON: boolean;
    isFormData: boolean;
  } {
    const { body } = opts;

    if (body === undefined) {
      return { payload: undefined, isJSON: false, isFormData: false };
    }

    // A typed array may sit on a SharedArrayBuffer, which `fetch` refuses; a Blob copy never does.
    if (ArrayBuffer.isView(body)) {
      return {
        payload: new Blob([new Uint8Array(body.buffer, body.byteOffset, body.byteLength).slice()]),
        isJSON: false,
        isFormData: false,
      };
    }

    if (NativeFetcher.isRawBody(body)) {
      return { payload: body, isJSON: false, isFormData: body instanceof FormData };
    }

    return {
      payload: HTTPWire.toJSON({ value: body, label: 'The request body' }),
      isJSON: true,
      isFormData: false,
    };
  }

  /** JSON, or a 400 naming what failed: a bigint or a cycle would otherwise escape as a bare TypeError. */
  static toJSON(opts: { value: unknown; label: string }): string {
    const { value, label } = opts;

    try {
      return JSON.stringify(value);
    } catch (error) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_4.BadRequest,
        message: `${label} cannot be sent as JSON | ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  /**
   * A list is a bare array or the `{ count, data }` envelope; `one` is never unwrapped, since a record
   * may carry `data` and `count` columns. The envelope `count` is the page size, never the total.
   *
   * Anything else asked for as a list throws: counting it as one row is how `existsWith` answers true
   * for an empty result and a page reports a length it does not have.
   */
  static unwrapRows<R>(opts: { body: unknown; shape: THTTPReadShape; url: string }): R {
    const { body, shape, url } = opts;

    if (shape === HTTPReadShapes.ONE || Array.isArray(body)) {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the caller names the type of a response body that nothing here checks
      return body as R;
    }

    if (
      body &&
      typeof body === 'object' &&
      'data' in body &&
      'count' in body &&
      Array.isArray(body.data)
    ) {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- checked to carry `data` and `count`; the caller names the type of `data`, which nothing here checks
      return (body as { data: R }).data;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      message: `[read] A list was asked for and the response is neither an array nor a { count, data } envelope, whose data must be an array | ${HTTPWire.describeURL({ url })}`,
    });
  }

  /**
   * The call's headers plus `x-request-extra` for the extras it asks for - `name`, `-name`,
   * `name(key,key)` - and `-*` first when it wants the rows alone, with every default off.
   */
  static withExtraHeader(opts: {
    headers?: THTTPHeaders;
    extra?: TExtraRequest;
    isEveryDefaultOff?: boolean;
  }): THTTPHeaders | undefined {
    const { headers, extra, isEveryDefaultOff } = opts;
    const value = HTTPExtraRequest.toHeader({ extra, isEveryDefaultOff });

    if (value === undefined) {
      return headers;
    }

    return HTTPHeader.merge({ layers: [headers, { [HTTPExtraRequest.HEADER]: value }] });
  }

  /**
   * The path a message names - never the host or the query. A server that relays this error would
   * otherwise send an internal host and a filter's values to its own clients. 414/431 add the length.
   */
  static describeURL(opts: { url: string; status?: number }): string {
    const { url, status } = opts;
    const { pathname } = new URL(url);

    const isTooLong =
      status === HTTP.ResultCodes.RS_4.URITooLong ||
      status === HTTP.ResultCodes.RS_4.RequestHeaderFieldsTooLarge;

    return isTooLong
      ? `${pathname} (${url.length} chars) | The URL is too long for a GET - split the filter (a long inq) into smaller requests.`
      : pathname;
  }
}
