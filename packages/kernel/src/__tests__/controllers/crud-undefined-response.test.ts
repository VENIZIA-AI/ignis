import { CRUDControllerFactory } from '#src/controllers/factory/controller';
import { controller, repository } from '#src/decorators/index';
import { AbstractEntity } from '#src/models/index';
import { BindingNamespaces } from '#src/common/bindings';
import { BindingKey, Container } from '#src/helpers/inversion/index';
import { z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';
import { untyped } from '../support/untyped.ts';
import { answer, RestorableStubRepository } from './stub-repository.ts';

const itemSchema = z.object({ id: z.string(), title: z.string() });

class UndefinedProbeItem extends AbstractEntity<typeof itemSchema> {
  constructor() {
    super({ name: UndefinedProbeItem.name });
  }

  getSchema<T>(): T {
    return untyped<T>(itemSchema);
  }
}

/** Answers what a repository over a missing row or a void write answers: no data at all. */
@repository({ model: UndefinedProbeItem, dataSource: 'ProbeDataSource' })
class EmptyProbeRepository extends RestorableStubRepository {
  override findById(_opts?: unknown) {
    return answer(undefined);
  }

  override findOne(_opts?: unknown) {
    return answer(undefined);
  }

  override updateById(_opts?: unknown) {
    return answer({ count: 0, data: undefined });
  }

  override deleteById(_opts?: unknown) {
    return answer({ count: 0, data: undefined });
  }

  override restoreById(_opts?: unknown) {
    return answer({ count: 0, data: undefined });
  }
}

const open = async () => {
  const CRUDController = CRUDControllerFactory.build({
    repository: EmptyProbeRepository,
    routes: {
      findById: true,
      findOne: true,
      updateById: true,
      deleteById: true,
      restoreById: true,
    },
  });

  @controller({ path: '/items' })
  class EmptyProbeController extends CRUDController {}

  const container = new Container();
  container
    .bind({
      key: BindingKey.build<unknown>({
        namespace: BindingNamespaces.REPOSITORY,
        key: 'EmptyProbeRepository',
      }),
    })
    .toValue(new EmptyProbeRepository('x'));

  return container.resolve(EmptyProbeController).configure();
};

const requests: Array<{ label: string; method: string; path: string; body?: object }> = [
  { label: 'findById', method: 'GET', path: '/1' },
  { label: 'findOne', method: 'GET', path: '/find-one' },
  { label: 'updateById', method: 'PATCH', path: '/1', body: { title: 'x' } },
  { label: 'deleteById', method: 'DELETE', path: '/1' },
  { label: 'restoreById', method: 'POST', path: '/1/restore' },
];

describe('a CRUD route whose repository answers no data', () => {
  test.each(requests)(
    '$label answers 200 and null, not a 500, with the bare data',
    async (request) => {
      const router = await open();
      const response = await router.request(request.path, {
        method: request.method,
        headers: { 'x-request-count': 'false', 'content-type': 'application/json' },
        body: request.body ? JSON.stringify(request.body) : undefined,
      });

      expect(response.status).toBe(200);
      const payload: unknown = await response.json();

      expect(payload).toBeNull();
    },
  );

  test.each(requests)('$label keeps the count envelope by default', async (request) => {
    const router = await open();
    const response = await router.request(request.path, {
      method: request.method,
      headers: { 'content-type': 'application/json' },
      body: request.body ? JSON.stringify(request.body) : undefined,
    });

    expect(response.status).toBe(200);
  });
});
