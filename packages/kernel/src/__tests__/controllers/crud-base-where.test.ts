import type { TRouteContext } from '#src/controllers/common/index';
import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';
import { ReadableCRUDController } from '#src/controllers/factory/crud/index';
import { controller as controllerDecorator } from '#src/decorators/index';
import type { AbstractEntity } from '#src/models/index';
import type { AbstractRepository } from '#src/repositories/index';
import type { TFilter, TWhere } from '@venizia/ignis-filter';
import { describe, expect, test } from 'bun:test';
import type { Env } from 'hono';

type TRow = { id: string; tenantId: string; status?: string };

/** Evaluates the two field conditions and the `and` nesting the base-where seam produces - enough to prove a row is in or out of scope. */
const matches = (opts: { row: TRow; where?: TWhere<TRow> }): boolean => {
  const { row, where } = opts;

  if (!where) {
    return true;
  }

  const clauses = where.and ?? [];
  const isNestedMatched = clauses.every((clause) => {
    return matches({ row, where: clause });
  });
  const isIdMatched = where.id === undefined || where.id === row.id;
  const isTenantMatched = where.tenantId === undefined || where.tenantId === row.tenantId;
  const isStatusMatched = where.status === undefined || where.status === row.status;

  return isNestedMatched && isIdMatched && isTenantMatched && isStatusMatched;
};

/** Records every read the controller performs and answers from `rows`; the read verbs are the only members under test. */
class RecordingRepository {
  readonly calls: Array<{ method: string; args: Record<string, unknown> }> = [];
  rows: Array<TRow> = [];

  async count(opts: { where?: TWhere<TRow> }) {
    this.calls.push({ method: 'count', args: { ...opts } });

    return {
      count: this.rows.filter((row) => {
        return matches({ row, where: opts.where });
      }).length,
    };
  }

  async find(opts: { filter?: TFilter<TRow> }) {
    this.calls.push({ method: 'find', args: { ...opts } });
    const data = this.rows.filter((row) => {
      return matches({ row, where: opts.filter?.where });
    });

    return { data, range: { start: 0, end: Math.max(data.length - 1, 0), total: data.length } };
  }

  async findOne(opts: { filter?: TFilter<TRow> }) {
    this.calls.push({ method: 'findOne', args: { ...opts } });

    return (
      this.rows.find((row) => {
        return matches({ row, where: opts.filter?.where });
      }) ?? null
    );
  }

  async findById(opts: { id: string }) {
    this.calls.push({ method: 'findById', args: { ...opts } });

    return (
      this.rows.find((row) => {
        return row.id === opts.id;
      }) ?? null
    );
  }
}

@controllerDecorator({ path: '/items' })
class ItemsController extends ReadableCRUDController<
  AbstractEntity<TAnyObjectSchema>,
  Env,
  {},
  '/',
  {},
  TRow,
  TRow
> {
  constructor(repository: RecordingRepository) {
    super({
      scope: 'ItemsController',
      // The recorder implements the four read verbs under test, not the whole persistable contract.
      repository: repository as unknown as AbstractRepository<TRow, TRow>,
      definitions: {},
    });
  }

  binding() {
    // No routes: the verbs are called directly.
  }
}

/** Narrows every read to one tenant - the override a consumer wrote by copying `find` instead. */
class TenantItemsController extends ItemsController {
  override async getBaseWhere(): Promise<TWhere<TRow> | undefined> {
    return { tenantId: 'acme' };
  }
}

/** Minimal `TRouteContext` fake: serves the validated query/param and records the response body - the only members the read verbs touch. */
const fakeContext = (opts: { query?: unknown; param?: unknown } = {}) => {
  const bodies: Array<unknown> = [];
  const fake = {
    req: {
      header: () => {
        return undefined;
      },
      valid: (target: string) => {
        return target === 'param' ? (opts.param ?? {}) : (opts.query ?? {});
      },
    },
    header: () => {
      return undefined;
    },
    json: (body: unknown) => {
      bodies.push(body);

      return body;
    },
  };

  // The read verbs touch four members of Hono's context; the rest of it is irrelevant here.
  return { context: fake as unknown as TRouteContext, bodies };
};

const callOf = (opts: { repository: RecordingRepository; method: string }) => {
  return opts.repository.calls.find((call) => {
    return call.method === opts.method;
  });
};

describe('ReadableCRUDController base where - default', () => {
  test('find passes the request filter through untouched', async () => {
    const repository = new RecordingRepository();
    const controller = new ItemsController(repository);
    const filter: TFilter<TRow> = { where: { status: 'active' }, limit: 5 };
    const { context } = fakeContext({ query: { filter } });

    await controller.find({ context });

    // Same object, not an equal copy: nothing was rebuilt around it.
    expect(callOf({ repository, method: 'find' })?.args['filter']).toBe(filter);
  });

  test('count passes the request where through untouched', async () => {
    const repository = new RecordingRepository();
    const controller = new ItemsController(repository);
    const where: TWhere<TRow> = { status: 'active' };
    const { context } = fakeContext({ query: { where } });

    await controller.count({ context });

    expect(callOf({ repository, method: 'count' })?.args['where']).toBe(where);
  });

  test('findOne passes the request filter through untouched', async () => {
    const repository = new RecordingRepository();
    const controller = new ItemsController(repository);
    const filter: TFilter<TRow> = { where: { status: 'active' } };
    const { context } = fakeContext({ query: { filter } });

    await controller.findOne({ context });

    expect(callOf({ repository, method: 'findOne' })?.args['filter']).toBe(filter);
  });

  test('findById still reads through repository.findById', async () => {
    const repository = new RecordingRepository();
    repository.rows = [{ id: 'r1', tenantId: 'acme' }];
    const controller = new ItemsController(repository);
    const { context, bodies } = fakeContext({ param: { id: 'r1' } });

    await controller.findById({ context });

    expect(
      repository.calls.map((call) => {
        return call.method;
      }),
    ).toEqual(['findById']);
    expect(bodies[0]).toEqual({ count: 1, data: { id: 'r1', tenantId: 'acme' } });
  });
});

describe('ReadableCRUDController base where - overridden', () => {
  test('find ANDs the base where with the request where', async () => {
    const repository = new RecordingRepository();
    repository.rows = [
      { id: 'r1', tenantId: 'acme', status: 'active' },
      { id: 'r2', tenantId: 'other', status: 'active' },
    ];
    const controller = new TenantItemsController(repository);
    const filter: TFilter<TRow> = { where: { status: 'active' }, limit: 5 };
    const { context, bodies } = fakeContext({ query: { filter } });

    await controller.find({ context });

    expect(callOf({ repository, method: 'find' })?.args['filter']).toEqual({
      where: { and: [{ tenantId: 'acme' }, { status: 'active' }] },
      limit: 5,
    });
    expect(bodies[0]).toEqual({ count: 1, data: [repository.rows[0]] });
  });

  test('find with no request where sends the base where alone', async () => {
    const repository = new RecordingRepository();
    const controller = new TenantItemsController(repository);
    const { context } = fakeContext({ query: {} });

    await controller.find({ context });

    expect(callOf({ repository, method: 'find' })?.args['filter']).toEqual({
      where: { tenantId: 'acme' },
    });
  });

  test('count ANDs the base where with the request where', async () => {
    const repository = new RecordingRepository();
    repository.rows = [
      { id: 'r1', tenantId: 'acme', status: 'active' },
      { id: 'r2', tenantId: 'other', status: 'active' },
    ];
    const controller = new TenantItemsController(repository);
    const { context, bodies } = fakeContext({ query: { where: { status: 'active' } } });

    await controller.count({ context });

    expect(callOf({ repository, method: 'count' })?.args['where']).toEqual({
      and: [{ tenantId: 'acme' }, { status: 'active' }],
    });
    expect(bodies[0]).toEqual({ count: 1 });
  });

  test('findOne ANDs the base where with the request where', async () => {
    const repository = new RecordingRepository();
    repository.rows = [
      { id: 'r1', tenantId: 'other', status: 'active' },
      { id: 'r2', tenantId: 'acme', status: 'active' },
    ];
    const controller = new TenantItemsController(repository);
    const { context, bodies } = fakeContext({ query: { filter: { where: { status: 'active' } } } });

    await controller.findOne({ context });

    expect(callOf({ repository, method: 'findOne' })?.args['filter']).toEqual({
      where: { and: [{ tenantId: 'acme' }, { status: 'active' }] },
    });
    expect(bodies[0]).toEqual({ count: 1, data: repository.rows[1] });
  });

  test('findById inside the scope answers the row', async () => {
    const repository = new RecordingRepository();
    repository.rows = [{ id: 'r1', tenantId: 'acme' }];
    const controller = new TenantItemsController(repository);
    const { context, bodies } = fakeContext({ param: { id: 'r1' } });

    await controller.findById({ context });

    expect(callOf({ repository, method: 'findOne' })?.args['filter']).toEqual({
      where: { and: [{ tenantId: 'acme' }, { id: 'r1' }] },
    });
    expect(bodies[0]).toEqual({ count: 1, data: repository.rows[0] });
  });

  test('findById outside the scope answers the not-found body of a missing id', async () => {
    const repository = new RecordingRepository();
    repository.rows = [{ id: 'r1', tenantId: 'other' }];
    const missing = fakeContext({ param: { id: 'missing' } });
    const outOfScope = fakeContext({ param: { id: 'r1' } });

    const itemsController = new ItemsController(repository);
    await itemsController.findById({ context: missing.context });
    const tenantItemsController = new TenantItemsController(repository);
    await tenantItemsController.findById({ context: outOfScope.context });

    expect(outOfScope.bodies[0]).toEqual(missing.bodies[0]);
    expect(outOfScope.bodies[0]).toEqual({ count: 0, data: null });
  });
});

/** A repository that holds the request's filter to the model's hidden fields, the way `AbstractRepository.assertRequestFilter` does. */
class HidingRepository extends RecordingRepository {
  assertRequestFilter(opts: { filter?: { where?: Record<string, unknown> } }) {
    this.calls.push({ method: 'assertRequestFilter', args: { ...opts } });

    if (opts.filter?.where && 'secret' in opts.filter.where) {
      throw new Error('Column NOT FOUND | key: secret');
    }
  }
}

describe('ReadableCRUDController - a request filter naming a hidden field', () => {
  const build = () => {
    const repository = new HidingRepository();
    const controller = new ItemsController(repository);

    return { repository, controller };
  };

  test.each(['find', 'findOne', 'count'] as const)(
    '%s refuses it before the repository reads anything',
    async (verb) => {
      const { repository, controller } = build();
      const query =
        verb === 'count' ? { where: { secret: 'x' } } : { filter: { where: { secret: 'x' } } };

      let failure: unknown;

      try {
        await controller[verb]({ context: fakeContext({ query }).context });
      } catch (error) {
        failure = error;
      }

      expect(String(failure)).toContain('Column NOT FOUND');

      expect(
        repository.calls.map((call) => {
          return call.method;
        }),
      ).toEqual(['assertRequestFilter']);
    },
  );

  test('findById holds its filter to the check too', async () => {
    const { repository, controller } = build();

    await controller.findById({
      context: fakeContext({ query: { filter: { include: [] } }, param: { id: '1' } }).context,
    });

    expect(repository.calls[0]?.method).toBe('assertRequestFilter');
  });

  test('findById checks the filter without its where, which the read by id never reads', async () => {
    const { repository, controller } = build();

    await controller.findById({
      context: fakeContext({
        query: { filter: { where: { secret: 'x' }, order: ['name ASC'] } },
        param: { id: '1' },
      }).context,
    });

    expect(repository.calls[0]?.args).toEqual({
      filter: { where: undefined, order: ['name ASC'] },
    });
    expect(
      repository.calls.map((call) => {
        return call.method;
      }),
    ).toEqual(['assertRequestFilter', 'findById']);
  });

  test('the check sees what the client sent, not the base where joined to it', async () => {
    const repository = new HidingRepository();
    const controller = new TenantItemsController(repository);

    await controller.find({
      context: fakeContext({ query: { filter: { where: { status: 'open' } } } }).context,
    });

    const checked = repository.calls.find((call) => {
      return call.method === 'assertRequestFilter';
    });

    expect(checked?.args).toEqual({ filter: { where: { status: 'open' } } });
  });

  test('a repository without the check (a stand-in) is served as before', async () => {
    const repository = new RecordingRepository();
    const controller = new ItemsController(repository);

    await controller.find({
      context: fakeContext({ query: { filter: { where: { secret: 'x' } } } }).context,
    });

    expect(
      repository.calls.map((call) => {
        return call.method;
      }),
    ).toEqual(['find']);
  });
});
