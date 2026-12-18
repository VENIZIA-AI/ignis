import { describe, expect, test } from 'bun:test';
import { sql, type SQL } from 'drizzle-orm';
import { expectRead } from './fields-expect.ts';
import type { TNullable } from '@venizia/ignis-helpers/common';

/**
 * A condition holding a subquery selects the same rows with `fields` as without. Expected ids are worked out by hand from
 * the seed. Records (id, ref, level): 1 (9, 0), 2 (2, 1), 3 (3, 1), 4 (4, 0), 5 (5, 9). Links (ref, level): (1, 1),
 * (3, 1), (4, 0). Marks (ref, level): (4, 1), (3, 1), (5, 5). Soft records (id, ref, level): 1 (2, 0), 2 (2, 1),
 * 3 (3, 1) deleted.
 */
export const FIELDS_SUBQUERY_SEED = {
  records: '(1, 9, 0), (2, 2, 1), (3, 3, 1), (4, 4, 0), (5, 5, 9)',
  soft: "(1, 2, 0, null), (2, 2, 1, null), (3, 3, 1, 'gone')",
  links: '(1, 1, 1), (2, 3, 1), (3, 4, 0)',
  marks: '(1, 4, 1), (2, 3, 1), (3, 5, 5)',
};

export type TSubqueryForm = 'inSql' | 'ninSql' | 'not' | 'or' | 'notExists';

const EXPECTED: Record<TSubqueryForm, { level1: number[]; level9: number[] }> = {
  inSql: { level1: [1, 3], level9: [] },
  ninSql: { level1: [2, 4, 5], level9: [1, 2, 3, 4, 5] },
  not: { level1: [2, 4, 5], level9: [1, 2, 3, 4, 5] },
  or: { level1: [1, 3, 4], level9: [] },
  notExists: { level1: [1], level9: [] },
};

export interface ISubqueryTables {
  links: Record<'ref' | 'level', unknown> & object;
  marks: Record<'ref' | 'level', unknown> & object;
}

/** The condition of one form, for the caller level given. */
export const subqueryWhere = (opts: {
  tables: ISubqueryTables;
  form: TSubqueryForm;
  level: number;
}): object => {
  const { tables, form, level } = opts;
  const { links, marks } = tables;
  const linked: SQL = sql`select ${links.ref} from ${links} where ${links.level} = ${level}`;
  const marked: SQL = sql`select ${marks.ref} from ${marks} where ${marks.level} = ${level}`;

  switch (form) {
    case 'inSql': {
      return { id: { inSql: linked } };
    }
    case 'ninSql': {
      return { id: { ninSql: linked } };
    }
    case 'not': {
      return { id: { not: { inSql: linked } } };
    }
    case 'or': {
      return { or: [{ id: { inSql: linked } }, { id: { inSql: marked } }] };
    }
    case 'notExists': {
      return {
        id: {
          inSql: sql`select ${links.ref} from ${links} where ${links.level} = ${level} and not exists (select 1 from ${marks} where ${marks.ref} = ${links.ref})`,
        },
      };
    }
  }
};

export interface ISubqueryRepository {
  find(opts: { filter: object; options?: object }): Promise<unknown>;
  findOne(opts: { filter: object }): Promise<unknown>;
  findById(opts: { id: number; filter?: object }): Promise<unknown>;
  findEvery(opts: { filter?: object; pageSize?: number }): AsyncIterable<unknown>;
}

export interface ISubqueryContext {
  tables: ISubqueryTables;
  /** The condition is the row scope; `setCaller` picks the form and the level, `null` denies, `undefined` is unresolved. */
  scoped: ISubqueryRepository[];
  setCaller(caller: { form: TSubqueryForm; level: TNullable<number> }): void;
  /** The condition is the default filter: `inSql` at level 1, then `or` at level 1; each with both schema keys. */
  defaulted: Array<{ form: TSubqueryForm; repository: ISubqueryRepository }>;
  /** No scope and no default filter: the caller gives the condition; `correlated` and `sameTable` name its table. */
  open: Array<{ repository: ISubqueryRepository; correlated: object; sameTable: object }>;
  /** A row scope, a default filter and, from the caller, a third condition. */
  combined: ISubqueryRepository;
  /** A default filter with a subquery, and default `fields`. */
  defaultFields: ISubqueryRepository;
  /** Soft delete with its default filter, over the row scope. */
  soft: ISubqueryRepository;
}

const idsOf = (rows: unknown) => {
  if (!Array.isArray(rows)) {
    throw new Error('expected a list');
  }

  return rows.map((row: unknown) => {
    return typeof row === 'object' && row !== null && 'id' in row ? row.id : undefined;
  });
};

const expectIds = async (read: Promise<unknown>, expected: number[]) => {
  const rows = await read;

  expect(idsOf(rows)).toEqual(expected);
};

const dataOf = (ranged: unknown) => {
  return typeof ranged === 'object' && ranged !== null && 'data' in ranged
    ? ranged.data
    : undefined;
};

const order = ['id ASC'];

/** Every base read, with and without `fields`, against the hand-worked ids. */
const expectReads = async (opts: {
  repository: ISubqueryRepository;
  where?: object;
  expected: number[];
}) => {
  const { repository, where, expected } = opts;
  const filter = { ...(where && { where }), order };

  await expectIds(repository.find({ filter }), expected);
  await expectRead(
    repository.find({ filter: { ...filter, fields: ['id'] } }),
    expected.map((id) => {
      return { id };
    }),
  );

  const ranged = await repository.find({
    filter: { ...filter, fields: ['id'] },
    options: { shouldQueryRange: true },
  });
  expect(dataOf(ranged)).toStrictEqual(
    expected.map((id) => {
      return { id };
    }),
  );

  const retried = await repository.find({
    filter: { ...filter, fields: ['id'] },
    options: {
      retry: {
        maxAttempts: 1,
        until: () => {
          return true;
        },
      },
    },
  });
  expect(retried).toStrictEqual(
    expected.map((id) => {
      return { id };
    }),
  );

  const first = expected.length > 0 ? { id: expected[0] } : null;
  await expectRead(repository.findOne({ filter: { ...filter, fields: ['id'] } }), first);

  // `findById` replaces the filter's `where` with the id, so only a scope or a default filter reaches it.
  for (const id of where ? [] : [1, 2, 3, 4, 5]) {
    await expectRead(
      repository.findById({ id, filter: { fields: ['id'] } }),
      expected.includes(id) ? { id } : null,
    );
  }

  const paged: unknown[] = [];

  const everyPage = repository.findEvery({
    filter: { ...(where && { where }), fields: ['id'] },
    pageSize: 2,
  });

  for await (const page of everyPage) {
    paged.push(
      ...idsOf(page).map((id) => {
        return { id };
      }),
    );
  }

  expect(paged).toStrictEqual(
    expected.map((id) => {
      return { id };
    }),
  );
};

export const defineFieldsSubqueryCases = (context: () => ISubqueryContext) => {
  const forms: TSubqueryForm[] = ['inSql', 'ninSql', 'not', 'or', 'notExists'];

  describe('a subquery condition with fields: row scope', () => {
    for (const form of forms) {
      test(`${form}`, async () => {
        const { scoped, setCaller } = context();

        for (const repository of scoped) {
          for (const level of [1, 9] as const) {
            setCaller({ form, level });
            await expectReads({
              repository,
              expected: EXPECTED[form][level === 1 ? 'level1' : 'level9'],
            });
          }

          for (const level of [null, undefined]) {
            setCaller({ form, level });
            await expectReads({ repository, expected: [] });
          }
        }
      });
    }

    test('soft delete, with its default filter', async () => {
      const { soft, setCaller } = context();
      setCaller({ form: 'inSql', level: 1 });

      await expectRead(soft.find({ filter: { fields: ['id'], order } }), [{ id: 1 }]);
      await expectRead(soft.findById({ id: 1, filter: { fields: ['id'] } }), {
        id: 1,
      });
      await expectRead(soft.findById({ id: 2, filter: { fields: ['id'] } }), null);
      await expectRead(soft.findById({ id: 3, filter: { fields: ['id'] } }), null);
    });
  });

  describe('a subquery condition with fields: default filter', () => {
    test('inSql and or', async () => {
      const { defaulted } = context();

      for (const { form, repository } of defaulted) {
        await expectReads({ repository, expected: EXPECTED[form].level1 });
      }
    });
  });

  describe('a subquery condition with fields: with default fields', () => {
    test('the default selection reads the filtered rows', async () => {
      const { defaultFields } = context();

      await expectRead(defaultFields.find({ filter: { order } }), [{ id: 1 }, { id: 3 }]);
      await expectRead(defaultFields.findOne({ filter: { order } }), { id: 1 });
    });
  });

  describe('a subquery condition with fields: scope, default filter and caller together', () => {
    test('each condition narrows the others', async () => {
      const { combined, tables } = context();
      const where = subqueryWhere({ tables, form: 'ninSql', level: 1 });

      await expectReads({ repository: combined, where, expected: [2] });
      await expectReads({ repository: combined, expected: [1, 2] });
    });
  });

  describe('a subquery condition with fields: the caller where', () => {
    for (const form of forms) {
      test(`${form}`, async () => {
        const { open, tables } = context();

        for (const { repository } of open) {
          for (const level of [1, 9] as const) {
            await expectReads({
              repository,
              where: subqueryWhere({ tables, form, level }),
              expected: EXPECTED[form][level === 1 ? 'level1' : 'level9'],
            });
          }
        }
      });
    }

    test('a subquery that refers to the outer row', async () => {
      const { open } = context();

      for (const { repository, correlated } of open) {
        await expectReads({ repository, where: correlated, expected: [1, 3] });
      }
    });

    test('a subquery over the same table under another name', async () => {
      const { open } = context();

      for (const { repository, sameTable } of open) {
        await expectReads({ repository, where: sameTable, expected: [2, 3] });
      }
    });

    test('an order on another column, with limit and offset', async () => {
      const { open, tables } = context();
      const filter = {
        where: subqueryWhere({ tables, form: 'ninSql', level: 1 }),
        order: ['level DESC', 'id ASC'],
        offset: 1,
      };

      for (const { repository } of open) {
        await expectIds(repository.find({ filter: { ...filter, limit: 1 } }), [2]);
        await expectRead(repository.find({ filter: { ...filter, limit: 1, fields: ['id'] } }), [
          { id: 2 },
        ]);
        await expectRead(repository.findOne({ filter: { ...filter, fields: ['id'] } }), { id: 2 });
      }
    });
  });
};
