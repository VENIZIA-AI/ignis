import { HTTPDataSource } from '#src/http/datasource';
import { HTTPRepository } from '#src/http/repository';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { captureRejection } from '../meilisearch/connector/test-helpers.ts';

describe('HTTPRepository - a { count, data } list answer', () => {
  const spies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    spies.splice(0).forEach((spy) => {
      return spy.mockRestore();
    });
  });

  const repositoryAnswering = (body: unknown) => {
    spies.push(
      spyOn(globalThis, 'fetch').mockImplementation(
        Object.assign(
          async () => {
            return Response.json(body);
          },
          { preconnect: () => {} },
        ),
      ),
    );

    return new HTTPRepository<{ id: string }>({
      dataSource: new HTTPDataSource({ baseURL: 'https://api.example.com' }),
      resource: 'items',
    });
  };

  test.each([[{ note: 'answer-value' }], [null], ['answer-value']])(
    'needs a list in data, got %p',
    async (data) => {
      const repository = repositoryAnswering({ count: 1, data });

      for (const read of [
        () => {
          return repository.find({ filter: {} });
        },
        () => {
          return repository.findOne({ filter: {} });
        },
        () => {
          return repository.existsWith({ where: {} });
        },
        () => {
          return repository.count({ where: {} });
        },
      ]) {
        const error = await captureRejection(read);

        expect(String(error)).toContain('whose data must be an array');
        expect(String(error)).not.toContain('answer-value');
      }
    },
  );

  test('a list in data is read', async () => {
    const repository = repositoryAnswering({ count: 1, data: [{ id: '1' }] });

    const result = await repository.find({ filter: {} });
    expect<unknown>(result).toEqual([{ id: '1' }]);
  });
});
