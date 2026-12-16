import { describe, expect, test } from 'bun:test';
import { HTTP } from '@venizia/ignis-helpers/common';
import { ResponseFormats } from '@/controllers/common';
import type { TRouteContext } from '@/controllers/common';
import { BaseRestController } from '@/controllers/rest/base';
import { DataRangeUtility } from '@/repositories/common/types';

class ItemsController extends BaseRestController {
  constructor() {
    super({ scope: ItemsController.name, path: '/items' });
  }

  binding() {
    // No routes: only the response helpers are under test.
  }
}

/** Minimal `TRouteContext` fake: records response headers and echoes request headers - the only members the response helpers touch. */
const fakeContext = (opts: { requestHeaders?: Record<string, string> } = {}) => {
  const responseHeaders: Record<string, string> = {};
  const requestHeaders = opts.requestHeaders ?? {};
  const fake = {
    req: {
      header: (name: string) => {
        return requestHeaders[name.toLowerCase()];
      },
      valid: () => {
        return {};
      },
    },
    header: (name: string, value: string) => {
      responseHeaders[name.toLowerCase()] = value;
    },
    json: (body: unknown) => {
      return body;
    },
  };

  return { context: fake as unknown as TRouteContext, responseHeaders };
};

const rows = [{ id: 'a' }, { id: 'b' }];

describe('BaseRestController list responses', () => {
  test('respond with a range sets Content-Range, X-Response-Count, X-Response-Format and returns { count, data }', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext();

    const body = controller.respond({
      context,
      format: ResponseFormats.ARRAY,
      payload: { count: rows.length, data: rows },
      range: { start: 0, end: 1, total: 10 },
    });

    expect(body).toEqual({ count: 2, data: rows });
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 0-1/10');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe(ResponseFormats.ARRAY);
  });

  test('an empty page reports records */total with count 0', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext();

    const body = controller.respond({
      context,
      format: ResponseFormats.ARRAY,
      payload: { count: 0, data: [] },
      range: { start: 20, end: 20, total: 10 },
    });

    expect(body).toEqual({ count: 0, data: [] });
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records */10');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('0');
  });

  test.each([
    ['no', rows],
    ['off', rows],
    ['yes', { count: 2, data: rows }],
    ['not-a-boolean', { count: 2, data: rows }],
  ])('x-request-count: %p', (header, expected) => {
    const controller = new ItemsController();
    const { context } = fakeContext({
      requestHeaders: { [HTTP.Headers.REQUEST_COUNT_DATA]: header },
    });

    const body = controller.respond({
      context,
      format: ResponseFormats.ARRAY,
      payload: { count: rows.length, data: rows },
    });

    expect(body).toEqual(expected);
  });

  test('x-request-count: false returns the bare array and keeps every header', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext({
      requestHeaders: { [HTTP.Headers.REQUEST_COUNT_DATA]: 'false' },
    });

    const body = controller.respond({
      context,
      format: ResponseFormats.ARRAY,
      payload: { count: rows.length, data: rows },
      range: { start: 0, end: 1, total: 10 },
    });

    expect(body).toEqual(rows);
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 0-1/10');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe(ResponseFormats.ARRAY);
  });

  test('respond without a range writes no Content-Range and keeps the object format', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext();

    const body = controller.respond({
      context,
      format: ResponseFormats.OBJECT,
      payload: { count: 1, data: rows[0] },
    });

    expect(body).toEqual({ count: 1, data: rows[0] });
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBeUndefined();
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe(ResponseFormats.OBJECT);
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('1');
  });

  test('setListHeaders writes the three list headers without touching the body', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext();

    controller.setListHeaders({ context, range: { start: 3, end: 4, total: 7 }, count: 2 });

    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 3-4/7');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe(ResponseFormats.ARRAY);
    expect(Object.keys(responseHeaders)).toHaveLength(3);
  });

  test('setListHeaders accepts offset + total and derives the inclusive range', () => {
    const controller = new ItemsController();
    const { context, responseHeaders } = fakeContext();

    controller.setListHeaders({ context, offset: 3, total: 7, count: 2 });
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records 3-4/7');
    expect(responseHeaders[HTTP.Headers.RESPONSE_COUNT_DATA]).toBe('2');
    expect(responseHeaders[HTTP.Headers.RESPONSE_FORMAT]).toBe(ResponseFormats.ARRAY);

    controller.setListHeaders({ context, offset: 3, total: 7, count: 0 });
    expect(responseHeaders[HTTP.Headers.CONTENT_RANGE]).toBe('records */7');
  });

  test('DataRangeUtility.toContentRange is exported and pure', () => {
    expect(
      DataRangeUtility.toContentRange({ range: { start: 0, end: 9, total: 42 }, count: 10 }),
    ).toBe('records 0-9/42');
    expect(
      DataRangeUtility.toContentRange({ range: { start: 0, end: 0, total: 42 }, count: 0 }),
    ).toBe('records */42');
  });

  test('DataRangeUtility.buildDataRange starts at skip or offset, and an empty page collapses end onto start', () => {
    expect(DataRangeUtility.buildDataRange({ offset: 3, dataLength: 2, total: 7 })).toEqual({
      start: 3,
      end: 4,
      total: 7,
    });
    expect(DataRangeUtility.buildDataRange({ skip: 5, dataLength: 0, total: 7 })).toEqual({
      start: 5,
      end: 5,
      total: 7,
    });
  });

  test('ResponseFormats is a closed set', () => {
    expect(ResponseFormats.isValid('array')).toBe(true);
    expect(ResponseFormats.isValid('object')).toBe(true);
    expect(ResponseFormats.isValid('list')).toBe(false);
  });
});
