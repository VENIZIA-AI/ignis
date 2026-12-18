import { HTTPDataSource } from '#src/http/datasource';
import { HTTP } from '@venizia/ignis-helpers/common';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';

describe('HTTPDataSource.write - an empty count header', () => {
  const spies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    spies.splice(0).forEach((spy) => {
      return spy.mockRestore();
    });
  });

  const countOf = async (opts: { body: unknown; header: string }) => {
    const response = Response.json(opts.body, {
      headers: { [HTTP.Headers.RESPONSE_COUNT_DATA]: opts.header },
    });
    spies.push(spyOn(globalThis, 'fetch').mockResolvedValue(response));
    const dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });
    const result = await dataSource.write({ paths: ['items'], method: 'POST', body: {} });

    return result.count;
  };

  test('counts the rows of the body', async () => {
    const one = await countOf({ body: { id: '1' }, header: '' });
    const two = await countOf({ body: [{ id: '1' }, { id: '2' }], header: '' });

    expect(one).toBe(1);
    expect(two).toBe(2);
  });

  test('a written zero is kept', async () => {
    const count = await countOf({ body: [{ id: '1' }], header: '0' });

    expect(count).toBe(0);
  });
});
