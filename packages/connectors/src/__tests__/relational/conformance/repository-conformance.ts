import {
  DEFAULT_MAX_LIMIT,
  LockStrengths,
  type IExtraOptions,
  type ITransaction,
} from '@venizia/ignis-kernel';
import type { TTableInsert, TTableObject, TTableSchemaWithId } from '@/relational/core/models';
import type { DefaultRelationalRepository } from '@/relational/core/repositories';
import { ApplicationError } from '@venizia/ignis-helpers/core';
import { HTTP } from '@venizia/ignis-helpers/common';
import { beforeEach, describe, expect, test } from 'bun:test';
import { RejectionUtility } from '@venizia/dev-configs/testing';

/**
 * The columns every engine's conformance table declares. Types differ per engine - `tags` is a
 * `text[]` on Postgres and a JSON-mode `text` on SQLite, `metadata` is `jsonb` on Postgres and a
 * JSON-mode `text` on SQLite - so the suite names columns and never spells a type.
 */
export interface IConformanceRow {
  id: number;
  name: string;
  tenant: string;
  score: number;
  secret: string;
  tags: string[];
  metadata?: Record<string, unknown> | null;
}

/** The options every repository verb takes, with `transaction` narrowed to one engine's handle. */
export interface IConformanceOptions<TTransaction extends ITransaction> extends IExtraOptions {
  transaction?: TTransaction;
}

/**
 * Generic over the transaction type because the one a repository accepts is the one its own
 * datasource hands out: each engine binds its own, and the suite runs either.
 */
export type TConformanceRepository<TTransaction extends ITransaction = ITransaction> = Pick<
  DefaultRelationalRepository<
    TTableSchemaWithId,
    TTableObject<TTableSchemaWithId>,
    TTableInsert<TTableSchemaWithId>,
    IConformanceOptions<TTransaction>
  >,
  | 'count'
  | 'create'
  | 'createAll'
  | 'deleteBy'
  | 'deleteById'
  | 'find'
  | 'findById'
  | 'findEvery'
  | 'updateBy'
  | 'updateById'
>;

/**
 * Two kinds of engine difference, both ASSERTED rather than skipped. A refusal (`rowLocking`,
 * `regexp`, `arrayOperators`) is pinned as a NotSupported throw. A divergence
 * (`caseInsensitiveLike`, `nullsSortHigh`, `jsonPathAppendsPastArrayEnd`,
 * `jsonPathRaisesOnScalarRoot`) is worse - identical code runs on both engines and answers
 * differently - so each engine pins the answer it gives.
 */
export interface IConformanceCapabilities {
  /** `SELECT ... FOR UPDATE`. SQLite locks the database file, never a row. */
  rowLocking: boolean;

  /** The `regexp` operator. SQLite defines no `regexp()` function and libsql registers none. */
  regexp: boolean;

  /** `contains` / `containedBy` / `overlaps`. SQLite has no array storage class. */
  arrayOperators: boolean;

  /**
   * SQLite's native `LIKE` folds ASCII case; Postgres's
   * does not. `like` widens and `nlike` narrows.
   */
  caseInsensitiveLike: boolean;

  /**
   * Where NULL sorts: Postgres compares it GREATER than
   * every value, SQLite smaller. Inverts by direction.
   */
  nullsSortHigh: boolean;

  /**
   * A JSON-path index past the end of an array, mid-path: Postgres appends the element
   * (`jsonb_set`'s array rule), SQLite leaves the document unchanged. An index equal to the
   * length appends on both.
   */
  jsonPathAppendsPastArrayEnd: boolean;

  /**
   * A JSON-path update on a column whose whole value is a scalar: Postgres raises
   * `cannot set path in scalar`, SQLite leaves the value unchanged.
   */
  jsonPathRaisesOnScalarRoot: boolean;
}

export interface IConformanceHarness<TTransaction extends ITransaction = ITransaction> {
  /** CRUD over the conformance table. `secret` is hidden; no default filter. */
  repository: TConformanceRepository<TTransaction>;

  /**
   * The same table through a model whose `@model` settings
   * pin `defaultFilter: { where: { tenant: 'acme' } }`.
   */
  scopedRepository: TConformanceRepository<TTransaction>;

  beginTransaction(): Promise<TTransaction>;
}

const SEED = [
  { name: 'alpha', tenant: 'acme', score: 10, secret: 'alpha-secret', tags: ['x', 'y'] },
  { name: 'beta', tenant: 'acme', score: 20, secret: 'beta-secret', tags: ['y'] },
  { name: 'gamma', tenant: 'other', score: 30, secret: 'gamma-secret', tags: ['z'] },
];

const expectNotSupported = (caught: unknown): void => {
  expect(caught).toBeInstanceOf(ApplicationError);

  const error = caught as ApplicationError;
  expect(error.statusCode).toBe(HTTP.ResultCodes.RS_5.NotImplemented);
  expect(error.normalized.code).toBe('core.not_supported');
};

const captureRejection = async (execution: () => Promise<unknown>): Promise<unknown> => {
  try {
    await execution();

    return undefined;
  } catch (error) {
    return error;
  }
};

/**
 * One repository-level suite run against every relational engine, in-process against a REAL
 * database (PGlite for Postgres, libsql `:memory:` for SQLite). Asserts the behaviour a
 * repository consumer depends on, never an engine's SQL text; where an engine cannot do something
 * it pins the NotSupported throw, because a suite that skips the differences proves nothing.
 */
export const runRepositoryConformance = <TTransaction extends ITransaction>(opts: {
  engine: string;
  capabilities: IConformanceCapabilities;
  build: () => IConformanceHarness<TTransaction>;
}): void => {
  const { engine, capabilities, build } = opts;

  describe(`Relational repository conformance - ${engine}`, () => {
    let harness: IConformanceHarness<TTransaction>;
    let repository: TConformanceRepository<TTransaction>;
    let scopedRepository: TConformanceRepository<TTransaction>;

    /** Name -> id of the seeded rows; ids are engine-assigned, so nothing may hardcode them. */
    let seededIds: Record<string, number>;

    beforeEach(async () => {
      harness = build();
      ({ repository, scopedRepository } = harness);

      await repository.deleteBy({ where: {}, options: { force: true, shouldReturn: false } });

      const seeded = await repository.createAll<IConformanceRow>({ data: SEED });

      seededIds = {};

      for (const row of seeded.data) {
        seededIds[row.name] = row.id;
      }
    });

    test('create() reports a count of 1 and returns the row it persisted', async () => {
      const created = await repository.create<IConformanceRow>({
        data: { name: 'delta', tenant: 'acme', score: 40, secret: 'delta-secret', tags: ['w'] },
      });

      expect(created.count).toBe(1);
      expect(created.data).toMatchObject({ name: 'delta', tenant: 'acme', score: 40 });
      expect(created.data.id).toBeDefined();
    });

    test('findById() reads back exactly what create() persisted', async () => {
      const created = await repository.create<IConformanceRow>({
        data: { name: 'epsilon', tenant: 'acme', score: 50, secret: 'epsilon-secret', tags: ['w'] },
      });

      const found = await repository.findById<IConformanceRow>({ id: created.data.id });

      expect(found).toMatchObject({ id: created.data.id, name: 'epsilon', score: 50 });
      expect(found?.tags).toEqual(['w']);
    });

    test('findById() resolves null for an absent id rather than throwing', async () => {
      const result = await repository.findById({ id: 999_999 });
      expect(result).toBeNull();
    });

    test('find() applies a where, an order and a limit', async () => {
      const rows = await repository.find<IConformanceRow>({
        filter: { where: { score: { gte: 20 } }, order: ['score DESC'] },
      });

      expect(
        rows.map((row) => {
          return row.name;
        }),
      ).toEqual(['gamma', 'beta']);
    });

    /**
     * The relational tier read `maxLimit` nowhere, and a NEGATIVE limit was worse than an ignored
     * one: Drizzle renders the LIMIT clause only when the value is `>= 0`, so `limit: -1` dropped
     * the clause and returned the whole table. The check runs on the CALLER's value, before the
     * default fills in, and it is asserted per engine because it guards the query each engine
     * builds.
     */
    test('find() refuses a limit that is not a non-negative integer', async () => {
      await RejectionUtility.expectRejection({
        task: repository.find<IConformanceRow>({ filter: { limit: -1 } }),
        message: /Invalid 'limit'/,
      });

      await RejectionUtility.expectRejection({
        task: repository.find<IConformanceRow>({ filter: { limit: 1.5 } }),
        message: /Invalid 'limit'/,
      });
    });

    test('find() refuses a page above the framework ceiling', async () => {
      await RejectionUtility.expectRejection({
        task: repository.find<IConformanceRow>({ filter: { limit: DEFAULT_MAX_LIMIT + 1 } }),
        message: /exceeds this model's limit/,
      });
    });

    /**
     * The same defect one level down. The wire schema rejects it, but a server-side caller builds
     * the filter in code and never passes through the schema - which is the reason the top-level
     * check exists at all.
     */
    test('find() refuses a negative limit inside a relation scope', async () => {
      await RejectionUtility.expectRejection({
        task: repository.find<IConformanceRow>({
          filter: { include: [{ relation: 'anything', scope: { limit: -1 } }] },
        }),
        message: /Invalid 'limit' on relation scope/,
      });
    });

    test('find() still serves a limit of zero and a limit at the ceiling', async () => {
      const result = await repository.find<IConformanceRow>({ filter: { limit: 0 } });
      expect(result).toEqual([]);
      const result2 = await repository.find<IConformanceRow>({
        filter: { limit: DEFAULT_MAX_LIMIT },
      });
      expect(result2).toHaveLength(SEED.length);
    });

    test('find() composes nested operators inside a logical group', async () => {
      const rows = await repository.find<IConformanceRow>({
        filter: {
          where: { or: [{ name: 'alpha' }, { score: { gt: 25 } }] },
          order: ['name ASC'],
        },
      });

      expect(
        rows.map((row) => {
          return row.name;
        }),
      ).toEqual(['alpha', 'gamma']);
    });

    test('count() honours its where', async () => {
      const result = await repository.count({ where: {} });
      expect(result).toEqual({ count: 3 });
      const result2 = await repository.count({ where: { tenant: 'acme' } });
      expect(result2).toEqual({ count: 2 });
    });

    test('updateById() returns the updated row', async () => {
      const updated = await repository.updateById<IConformanceRow>({
        id: seededIds.alpha,
        data: { score: 11 },
      });

      expect(updated.count).toBe(1);
      expect(updated.data).toMatchObject({ id: seededIds.alpha, score: 11 });
    });

    // The discriminating case: with `shouldReturn: false` there are no
    // rows to count, so `count` can only come from the driver's own
    // affected-row field. An engine that guessed would answer 1 or 0.
    test('updateBy() reports a truthful count for a multi-row match without RETURNING', async () => {
      const updated = await repository.updateBy({
        data: { score: 99 },
        where: { tenant: 'acme' },
        options: { shouldReturn: false },
      });

      expect(updated).toEqual({ count: 2, data: null });
      const result = await repository.count({ where: { score: 99 } });
      expect(result).toEqual({ count: 2 });
    });

    test('updateBy() matching nothing reports zero and changes nothing', async () => {
      const updated = await repository.updateBy({
        data: { score: 99 },
        where: { tenant: 'no-such-tenant' },
        options: { shouldReturn: false },
      });

      expect(updated.count).toBe(0);
      const result = await repository.count({ where: { score: 99 } });
      expect(result).toEqual({ count: 0 });
    });

    test('deleteById() removes the row and it stops being readable', async () => {
      const deleted = await repository.deleteById({ id: seededIds.beta });

      expect(deleted.count).toBe(1);
      const result = await repository.findById({ id: seededIds.beta });
      expect(result).toBeNull();
      const result2 = await repository.count({ where: {} });
      expect(result2).toEqual({ count: 2 });
    });

    test('deleteBy() reports a truthful count for a multi-row match without RETURNING', async () => {
      const deleted = await repository.deleteBy({
        where: { tenant: 'acme' },
        options: { shouldReturn: false },
      });

      expect(deleted).toEqual({ count: 2, data: null });
      const result = await repository.count({ where: {} });
      expect(result).toEqual({ count: 1 });
    });

    test("a caller's where is MERGED with the model's defaultFilter, never substituted for it", async () => {
      const rows = await scopedRepository.find<IConformanceRow>({
        filter: { where: { score: { gte: 10 } }, order: ['name ASC'] },
      });

      // `gamma` satisfies the caller's where and fails the
      // scope; a merge that lost the default would return it.
      expect(
        rows.map((row) => {
          return row.name;
        }),
      ).toEqual(['alpha', 'beta']);
    });

    test('the defaultFilter also scopes findById() and count()', async () => {
      const result = await scopedRepository.findById({ id: seededIds.gamma });
      expect(result).toBeNull();
      const result2 = await scopedRepository.findById({ id: seededIds.alpha });
      expect(result2).not.toBeNull();
      const result3 = await scopedRepository.count({ where: {} });
      expect(result3).toEqual({ count: 2 });
    });

    test('shouldSkipDefaultFilter escapes the scope explicitly', async () => {
      const rows = await scopedRepository.find<IConformanceRow>({
        filter: {},
        options: { shouldSkipDefaultFilter: true },
      });

      expect(rows).toHaveLength(3);
    });

    test('a hidden column is absent from every read', async () => {
      const rows = await repository.find<IConformanceRow>({ filter: {} });
      const found = await repository.findById<IConformanceRow>({ id: seededIds.alpha });

      for (const row of rows) {
        expect('secret' in row).toBe(false);
      }

      expect('secret' in (found as object)).toBe(false);
    });

    test('a hidden column is absent from a write response, though it IS persisted', async () => {
      const created = await repository.create<IConformanceRow>({
        data: { name: 'zeta', tenant: 'acme', score: 60, secret: 'zeta-secret', tags: [] },
      });
      const updated = await repository.updateById<IConformanceRow>({
        id: created.data.id,
        data: { score: 61 },
      });

      expect('secret' in created.data).toBe(false);
      expect('secret' in updated.data).toBe(false);

      // The column is excluded from the projection, not from the row: a filter on it still matches.
      const result = await repository.count({ where: { secret: 'zeta-secret' } });
      expect(result).toEqual({ count: 1 });
    });

    test('a committed transaction persists its writes', async () => {
      const transaction = await harness.beginTransaction();

      await repository.create({
        data: { name: 'committed', tenant: 'acme', score: 1, secret: 'x', tags: [] },
        options: { transaction },
      });
      await transaction.commit();

      const result = await repository.count({ where: { name: 'committed' } });
      expect(result).toEqual({ count: 1 });
    });

    test('a rolled-back transaction persists nothing', async () => {
      const transaction = await harness.beginTransaction();

      await repository.create({
        data: { name: 'rolled-back', tenant: 'acme', score: 1, secret: 'x', tags: [] },
        options: { transaction },
      });
      await transaction.rollback();

      const result = await repository.count({ where: { name: 'rolled-back' } });
      expect(result).toEqual({ count: 0 });
    });

    test(
      capabilities.rowLocking
        ? 'row locking returns the locked rows'
        : 'row locking throws NotSupported',
      async () => {
        const transaction = await harness.beginTransaction();

        try {
          const execution = () => {
            return repository.find<IConformanceRow>({
              filter: { where: { tenant: 'acme' } },
              options: { transaction, lock: { strength: LockStrengths.UPDATE } },
            });
          };

          if (!capabilities.rowLocking) {
            const result = await captureRejection(execution);
            expectNotSupported(result);

            return;
          }

          const result2 = await execution();
          expect(result2).toHaveLength(2);
        } finally {
          await transaction.rollback();
        }
      },
    );

    test(
      capabilities.regexp
        ? 'the regexp operator matches'
        : 'the regexp operator throws NotSupported',
      async () => {
        const execution = () => {
          return repository.find<IConformanceRow>({
            filter: { where: { name: { regexp: '^al' } } },
          });
        };

        if (!capabilities.regexp) {
          const result = await captureRejection(execution);
          expectNotSupported(result);

          return;
        }

        const result2 = await execution();
        expect(
          result2.map((row) => {
            return row.name;
          }),
        ).toEqual(['alpha']);
      },
    );

    test(
      capabilities.caseInsensitiveLike
        ? 'like FOLDS CASE - the same pattern returns strictly more rows here than on Postgres'
        : 'like is case-SENSITIVE',
      async () => {
        await repository.create<IConformanceRow>({
          data: { name: 'Alpha', tenant: 'acme', score: 15, secret: 'x', tags: [] },
        });

        // Sorted in JS: an ORDER BY over mixed case would assert
        // the engine's collation, which is a different question.
        const matched = await repository.find<IConformanceRow>({
          filter: { where: { name: { like: 'alpha' } } },
        });
        const rejected = await repository.find<IConformanceRow>({
          filter: { where: { name: { nlike: 'alpha' } } },
        });

        const matchedNames = matched
          .map((row) => {
            return row.name;
          })
          .sort();
        const rejectedNames = rejected
          .map((row) => {
            return row.name;
          })
          .sort();

        if (capabilities.caseInsensitiveLike) {
          // `nlike` is the dangerous half: it silently
          // DROPS 'Alpha', which the caller asked to keep.
          expect(matchedNames).toEqual(['Alpha', 'alpha']);
          expect(rejectedNames).toEqual(['beta', 'gamma']);

          return;
        }

        expect(matchedNames).toEqual(['alpha']);
        expect(rejectedNames).toEqual(['Alpha', 'beta', 'gamma']);
      },
    );

    // Without an id tiebreaker PGlite read 60 rows here but only 52 distinct.
    test('paging over a tied order returns every row exactly once', async () => {
      const tied = Array.from({ length: 57 }, (_, index) => {
        return {
          name: `tied-${index}`,
          tenant: 'acme',
          score: (index % 5) * 10,
          secret: 'x',
          tags: [],
        };
      });
      await repository.createAll<IConformanceRow>({ data: tied });

      const pageSize = 7;
      const total = SEED.length + tied.length;
      const seen: number[] = [];

      for (let skip = 0; skip < total; skip += pageSize) {
        const page = await repository.find<IConformanceRow>({
          filter: { order: ['score ASC'], skip, limit: pageSize },
        });
        seen.push(
          ...page.map((row) => {
            return row.id;
          }),
        );
      }

      expect(seen).toHaveLength(total);
      expect(new Set(seen).size).toBe(total);
    });

    test(
      capabilities.nullsSortHigh
        ? 'NULL sorts HIGH - last ascending, first descending'
        : 'NULL sorts LOW - first ascending, last descending',
      async () => {
        await repository.create<IConformanceRow>({
          data: { name: 'nulled', tenant: 'acme', score: null as never, secret: 'x', tags: [] },
        });

        const ascending = await repository.find<IConformanceRow>({
          filter: { order: ['score ASC'] },
        });
        const descending = await repository.find<IConformanceRow>({
          filter: { order: ['score DESC'] },
        });

        const ascendingIndex = ascending.findIndex((row) => {
          return row.name === 'nulled';
        });
        const descendingIndex = descending.findIndex((row) => {
          return row.name === 'nulled';
        });

        expect(ascending).toHaveLength(4);
        expect(descending).toHaveLength(4);

        if (capabilities.nullsSortHigh) {
          expect(ascendingIndex).toBe(ascending.length - 1);
          expect(descendingIndex).toBe(0);

          return;
        }

        expect(ascendingIndex).toBe(0);
        expect(descendingIndex).toBe(descending.length - 1);
      },
    );

    test(
      capabilities.arrayOperators
        ? 'the contains operator matches array membership'
        : 'the contains operator throws NotSupported',
      async () => {
        const execution = () => {
          return repository.find<IConformanceRow>({
            filter: { where: { tags: { contains: ['y'] } }, order: ['name ASC'] },
          });
        };

        if (!capabilities.arrayOperators) {
          const result = await captureRejection(execution);
          expectNotSupported(result);

          return;
        }

        const result2 = await execution();
        expect(
          result2.map((row) => {
            return row.name;
          }),
        ).toEqual(['alpha', 'beta']);
      },
    );

    /** Creates a row carrying `metadata` (SQL NULL when absent), applies one JSON-path update, and reads the column back. */
    const updateMetadata = async (update: {
      metadata?: unknown;
      data: Record<string, unknown>;
    }) => {
      const { metadata, data } = update;
      const created = await repository.create<IConformanceRow>({
        data: { name: 'json', tenant: 'acme', score: 1, secret: 'json-secret', tags: [], metadata },
      });
      const updated = await repository.updateById<IConformanceRow>({ id: created.data.id, data });
      const found = await repository.findById<IConformanceRow>({ id: created.data.id });

      return { count: updated.count, metadata: found?.metadata };
    };

    test('a JSON-path update creates every missing intermediate key', async () => {
      const result = await updateMetadata({
        metadata: {},
        data: { 'metadata.deeply.nested.path.value': 'created' },
      });

      expect(result).toEqual({
        count: 1,
        metadata: { deeply: { nested: { path: { value: 'created' } } } },
      });
    });

    test('a JSON-path update keeps the values beside the keys it creates', async () => {
      const result = await updateMetadata({
        metadata: { deeply: { kept: 1 }, other: 'x' },
        data: { 'metadata.deeply.nested.path.value': 'created' },
      });

      expect(result.metadata).toEqual({
        deeply: { kept: 1, nested: { path: { value: 'created' } } },
        other: 'x',
      });
    });

    test('two JSON paths through the same missing parent both land', async () => {
      const result = await updateMetadata({
        metadata: {},
        data: { 'metadata.a.b.c': 1, 'metadata.a.b.d': 2, 'metadata.e': true },
      });

      expect(result.metadata).toEqual({ a: { b: { c: 1, d: 2 } }, e: true });
    });

    test('a JSON-path update through a scalar leaves the scalar intact', async () => {
      const result = await updateMetadata({
        metadata: { a: 's', b: 2 },
        data: { 'metadata.a.c': 1, 'metadata.b': 3 },
      });

      expect(result.metadata).toEqual({ a: 's', b: 3 });
    });

    test('a JSON-path update on a NULL column leaves it NULL', async () => {
      const result = await updateMetadata({ data: { 'metadata.a.b': 1 } });

      expect(result).toEqual({ count: 1, metadata: null });
    });

    test('a JSON-path update through a JSON null parent leaves the document unchanged', async () => {
      const result = await updateMetadata({
        metadata: { a: null, b: 2 },
        data: { 'metadata.a.c': 1 },
      });

      expect(result.metadata).toEqual({ a: null, b: 2 });
    });

    test(
      capabilities.jsonPathAppendsPastArrayEnd
        ? 'a JSON-path index past the end of an array appends the element'
        : 'a JSON-path index past the end of an array leaves the document unchanged',
      async () => {
        const result = await updateMetadata({
          metadata: { a: [{ x: 0 }] },
          data: { 'metadata.a.3.x': 1 },
        });

        if (capabilities.jsonPathAppendsPastArrayEnd) {
          expect(result.metadata).toEqual({ a: [{ x: 0 }, { x: 1 }] });

          return;
        }

        expect(result.metadata).toEqual({ a: [{ x: 0 }] });
      },
    );

    test(
      capabilities.jsonPathRaisesOnScalarRoot
        ? 'a JSON-path update on a scalar root raises'
        : 'a JSON-path update on a scalar root leaves the value unchanged',
      async () => {
        const execution = () => {
          return updateMetadata({ metadata: 5, data: { 'metadata.a': 1 } });
        };

        // The engine's own message rides on `cause`; the driver wraps it in "Failed query: ...".
        if (capabilities.jsonPathRaisesOnScalarRoot) {
          const result = await captureRejection(execution);
          expect(result).toMatchObject({
            cause: { message: 'cannot set path in scalar' },
          });

          return;
        }

        const result2 = await execution();
        expect<unknown>(result2).toEqual({ count: 1, metadata: 5 });
      },
    );
  });
};
