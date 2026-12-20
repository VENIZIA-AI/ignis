import { BindingNamespaces } from '#src/common/bindings';
import { CRUDControllerFactory } from '#src/controllers/factory/controller';
import { controller, repository } from '#src/decorators/index';
import { BindingKey, Container } from '#src/helpers/inversion/index';
import { BaseAppErrorMiddleware } from '#src/middlewares/index';
import { AbstractEntity } from '#src/models/index';
import { z } from '@hono/zod-openapi';
import { LoggerFactory } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';
import { untyped } from '../support/untyped.ts';
import { answer, StubRepository } from './stub-repository.ts';

const itemSchema = z.object({ id: z.string(), title: z.string() });

class DeleteByItem extends AbstractEntity<typeof itemSchema> {
  constructor() {
    super({ name: DeleteByItem.name });
  }

  getSchema<T>(): T {
    return untyped<T>(itemSchema);
  }
}

@repository({ model: DeleteByItem, dataSource: 'ProbeDataSource' })
class RecordingRepository extends StubRepository {
  readonly deleted: object[] = [];

  override deleteBy(opts: { where: object }) {
    this.deleted.push(opts.where);

    return answer({ count: 0, data: [] });
  }
}

const open = async () => {
  const CRUDController = CRUDControllerFactory.build({
    repository: RecordingRepository,
    routes: { deleteBy: true },
  });

  @controller({ path: '/items' })
  class DeleteByController extends CRUDController {}

  const repositoryInstance = new RecordingRepository('x');
  const container = new Container();
  container
    .bind({
      key: BindingKey.build<unknown>({
        namespace: BindingNamespaces.REPOSITORY,
        key: 'RecordingRepository',
      }),
    })
    .toValue(repositoryInstance);

  const router = await container.resolve(DeleteByController).configure();
  router.onError(
    new BaseAppErrorMiddleware({ logger: LoggerFactory.getLogger(['DeleteByTest']) }).value(),
  );

  return { router, repositoryInstance };
};

const QUERY = `?where=${encodeURIComponent(JSON.stringify({ title: 'from-query' }))}`;

describe('deleteBy reads the body it is given', () => {
  test('no body, and a body that is not JSON, leave the query alone', async () => {
    const { router, repositoryInstance } = await open();

    const none = await router.request(`/${QUERY}`, { method: 'DELETE' });
    const text = await router.request(`/${QUERY}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: 'not json',
    });

    expect(none.status).toBe(200);
    expect(text.status).toBe(200);
    expect(repositoryInstance.deleted).toEqual([{ title: 'from-query' }, { title: 'from-query' }]);
  });

  test('a body { where } alone selects the rows', async () => {
    const { router, repositoryInstance } = await open();

    const response = await router.request('/', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ where: { title: 'from-body' } }),
    });

    expect(response.status).toBe(200);
    expect(repositoryInstance.deleted).toEqual([{ title: 'from-body' }]);
  });

  test('a JSON body that is not { where? } answers 400 and nothing is deleted', async () => {
    const { router, repositoryInstance } = await open();

    for (const body of [{ where: 'everything' }, { where: [1] }, [1, 2], 'text', 7]) {
      const response = await router.request(`/${QUERY}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      expect(response.status).toBe(400);
      const payload: unknown = await response.json();

      expect(payload).toMatchObject({
        message: expect.stringContaining('{ where?: filter }'),
      });
    }

    expect(repositoryInstance.deleted).toEqual([]);
  });
});
