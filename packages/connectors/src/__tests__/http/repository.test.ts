import { RejectionUtility } from '@venizia/dev-configs/testing';
import { HttpDataSource } from '@/http/datasource';
import { HttpRepository } from '@/http/repository';
import { afterEach, describe, expect, test } from 'bun:test';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const stubFetch = (spec: { body?: unknown; contentRange?: string; status?: number }) => {
  const urls: string[] = [];

  globalThis.fetch = (async (url: string | URL) => {
    urls.push(String(url));

    return new Response(JSON.stringify('body' in spec ? spec.body : []), {
      status: spec.status ?? 200,
      headers: spec.contentRange ? { 'content-range': spec.contentRange } : {},
    });
  }) as never;

  return urls;
};

const build = (paths?: { count?: string; findOne?: string }) => {
  return new HttpRepository<{ id: string }>({
    dataSource: new HttpDataSource({ baseUrl: 'https://api.example.com' }),
    resource: 'tickets',
    paths,
  });
};

describe('the total comes from the header, not from the page', () => {
  test('count reads Content-Range while the payload holds one row', async () => {
    stubFetch({ body: [{ id: 'a' }], contentRange: 'items 0-0/7' });

    const result = await build().count({ where: {} });
    expect(result).toEqual({ count: 7 });
  });

  test('find with a range fills the envelope from the header', async () => {
    stubFetch({ body: [{ id: 'a' }, { id: 'b' }], contentRange: 'items 10-11/137' });

    const rs = await build().find({ filter: {}, options: { shouldQueryRange: true } });

    expect(rs.range).toEqual({ start: 10, end: 11, total: 137 });
    expect(rs.data).toHaveLength(2);
  });
});

describe('an empty page still carries its total', () => {
  test('count answers 0 when nothing matches', async () => {
    stubFetch({ body: [], contentRange: 'records */0' });

    const result = await build().count({ where: {} });
    expect(result).toEqual({ count: 0 });
  });

  test('find past the end keeps the total and the requested start', async () => {
    stubFetch({ body: [], contentRange: 'records */137' });

    const rs = await build().find({ filter: { skip: 137 }, options: { shouldQueryRange: true } });

    expect(rs.range).toEqual({ start: 137, end: 137, total: 137 });
    expect(rs.data).toEqual([]);
  });
});

describe('an unknown total is not a total, and the message says which', () => {
  const UNKNOWN = 'records 0-24/*';

  test('count refuses, naming the header it got', async () => {
    stubFetch({ body: [{ id: 'a' }], contentRange: UNKNOWN });

    await RejectionUtility.expectRejection({
      task: build().count({ where: {} }),
      message: /Content-Range "records 0-24\/\*" carries no readable total/,
    });
  });

  test('find with a range refuses the same way', async () => {
    stubFetch({ body: [{ id: 'a' }], contentRange: UNKNOWN });

    await RejectionUtility.expectRejection({
      task: build().find({ filter: {}, options: { shouldQueryRange: true } }),
      message: /carries no readable total/,
    });
  });

  test('plain find and existsWith need no total', async () => {
    stubFetch({ body: [{ id: 'a' }], contentRange: UNKNOWN });

    const result = await build().find({});
    expect(result).toHaveLength(1);
    const result2 = await build().existsWith({ where: {} });
    expect(result2).toBe(true);
  });
});

describe('no header means no total, and it says so', () => {
  test('count refuses rather than reporting the page size', async () => {
    stubFetch({ body: [{ id: 'a' }] });

    await RejectionUtility.expectRejection({
      task: build().count({ where: {} }),
      message: /no Content-Range/,
    });
  });

  test('a range that was asked for and not answered refuses too', async () => {
    stubFetch({ body: [{ id: 'a' }] });

    await RejectionUtility.expectRejection({
      task: build().find({ filter: {}, options: { shouldQueryRange: true } }),
      message: /no Content-Range/,
    });
  });

  test('find without a range is unaffected', async () => {
    stubFetch({ body: [{ id: 'a' }, { id: 'b' }] });

    const result = await build().find({});
    expect(result).toHaveLength(2);
  });

  test('existsWith answers from the rows, with no header', async () => {
    stubFetch({ body: [{ id: 'a' }] });

    const result = await build().existsWith({ where: {} });
    expect(result).toBe(true);
  });
});

describe('paths.count is opt-in convention', () => {
  test('when named, the count route is asked instead', async () => {
    const urls = stubFetch({ body: { count: 42 } });

    const result = await build({ count: 'count' }).count({ where: {} });
    expect(result).toEqual({ count: 42 });
    expect(urls[0]).toContain('/tickets/count');
  });

  test('when absent, the list route answers', async () => {
    const urls = stubFetch({ body: [], contentRange: 'items 0-0/3' });

    await build().count({ where: {} });

    expect(urls[0]).not.toContain('/count');
  });
});

describe('paths.findOne is opt-in convention', () => {
  test('when named, the find-one route is asked and its row comes back bare', async () => {
    const urls = stubFetch({ body: { id: 'a' } });

    const result = await build({ findOne: 'find-one' }).findOne({
      filter: { where: { id: 'a' } },
    });
    expect(result).toEqual({
      id: 'a',
    } as never);
    expect(urls[0]).toContain('/tickets/find-one?');
    expect(urls[0]).toContain('filter=');
    expect(urls[0]).not.toContain('limit');
  });

  test('a missing row is a 200 with a null body, and answers null', async () => {
    stubFetch({ body: null });

    const result = await build({ findOne: 'find-one' }).findOne({ filter: {} });
    expect(result).toBeNull();
  });

  test('when absent, the list route is asked for one row', async () => {
    const urls = stubFetch({ body: [{ id: 'a' }] });

    const result = await build().findOne({ filter: {} });
    expect(result).toEqual({ id: 'a' } as never);
    expect(urls[0]).not.toContain('find-one');
    expect(urls[0]).toContain('limit');
  });
});

describe('both IGNIS list shapes are read, not one assumed', () => {
  test('a count envelope yields its rows, not itself as one row', async () => {
    stubFetch({
      body: { count: 2, data: [{ id: 'a' }, { id: 'b' }] },
      contentRange: 'items 0-1/50',
    });

    const result = await build().find({});
    expect(result).toHaveLength(2);
  });

  test('a bare array is read as it always was', async () => {
    stubFetch({ body: [{ id: 'a' }, { id: 'b' }] });

    const result = await build().find({});
    expect(result).toHaveLength(2);
  });

  test('the total comes from the header even when an envelope carries a count', async () => {
    stubFetch({
      body: { count: 2, data: [{ id: 'a' }, { id: 'b' }] },
      contentRange: 'items 0-1/50',
    });

    const result = await build().count({ where: {} });
    expect(result).toEqual({ count: 50 });
  });

  test('a plain object is not mistaken for an envelope', async () => {
    stubFetch({ body: { id: 'a', count: 3 } });

    const result = await build().findById({ id: 'a' });
    expect(result).toEqual({ id: 'a', count: 3 } as never);
  });
});

describe('a record is never unwrapped, whatever fields it carries', () => {
  test('findById returns a row that happens to carry data and count', async () => {
    stubFetch({ body: { id: 'a', data: { nested: true }, count: 3 } });

    const result = await build().findById({ id: 'a' });
    expect(result).toEqual({
      id: 'a',
      data: { nested: true },
      count: 3,
    } as never);
  });
});

describe('a body that is not a list, and a count route that answers no count', () => {
  test('an envelope missing count is refused, not read as one row', async () => {
    stubFetch({ body: { data: [], page: 1 }, contentRange: 'records */0' });

    await RejectionUtility.expectRejection({
      task: build().find({}),
      message: /neither an array nor a \{ count, data \} envelope/,
    });
  });

  test('existsWith does not answer true for that body', async () => {
    stubFetch({ body: { data: [], page: 1 } });

    await RejectionUtility.expectRejection({
      task: build().existsWith({ where: {} }),
      message: /neither an array/,
    });
  });

  test('a count route answering a different shape is refused, not read as 0', async () => {
    stubFetch({ body: { total: 42 } });

    await RejectionUtility.expectRejection({
      task: build({ count: 'count' }).count({ where: {} }),
      message: /no numeric count/,
    });
  });

  test('findOne answers null for an empty page, and the row for a full one', async () => {
    stubFetch({ body: [] });
    const result = await build().findOne({ filter: {} });
    expect(result).toBeNull();

    stubFetch({ body: [{ id: 'a' }, { id: 'b' }] });
    const result2 = await build().findOne({ filter: {} });
    expect(result2).toEqual({ id: 'a' } as never);
  });

  test('existsWith answers false when no row comes back', async () => {
    stubFetch({ body: [], contentRange: 'records */0' });

    const result = await build().existsWith({ where: {} });
    expect(result).toBe(false);
  });
});

describe('a remote resource has no local model', () => {
  test('the repository carries no entity and no getEntity', () => {
    const repository = build();

    expect('entity' in repository).toBe(false);
    expect('getEntity' in repository).toBe(false);
  });
});
