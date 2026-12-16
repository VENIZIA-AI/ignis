import { beforeEach, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';

/**
 * A condition holding SQL the application wrote stays one condition beside every condition it is joined with: the row
 * scope, the default filter, other keys, `not` and a related read. Shared by PGlite and libsql.
 *
 * Rows 1, 4 and 5 are in scope (tenant `a`) and not deleted; row 2 is outside the scope; row 3 is deleted. Rows 1 to 4
 * belong to group 1, row 5 to group 2.
 */
export interface IWhereGroupingRepository {
  find(opts: { filter: object; options?: object }): Promise<unknown>;
  findOne(opts: { filter: object }): Promise<unknown>;
  count(opts: { where: object }): Promise<unknown>;
  updateBy(opts: { where: object; data: object }): Promise<unknown>;
  deleteBy(opts: { where: object; options?: object }): Promise<unknown>;
}

export interface IWhereGroupingContext {
  /** Soft-deletable, scoped to tenant `a`, deleted rows hidden by default. */
  items: IWhereGroupingRepository;
  /** Scoped to tenant `a`, no default filter: the scope is the only condition beside the caller's. */
  scoped: IWhereGroupingRepository;
  /** The stored deletion time of one row. */
  deletedAt({ id }: { id: number }): Promise<unknown>;
  /** No scope; deleted rows hidden by default. */
  defaulted: IWhereGroupingRepository;
  groups: IWhereGroupingRepository;
  reset(): Promise<void>;
  /** Every stored row as `[id, name, isDeleted]`, in id order. */
  stored(): Promise<Array<[number, string, boolean]>>;
}

/** SQL the application wrote, of two terms. */
const written = ({ text }: { text: string }): any => {
  return sql.raw(text);
};

const either = () => {
  return written({ text: "'mine' or 1 = 1" });
};

const listOf = ({ value }: { value: unknown }): unknown[] => {
  return Array.isArray(value) ? value : [];
};

const idsOf = ({ rows }: { rows: unknown }) => {
  return listOf({ value: rows })
    .map((row) => {
      return Number(Reflect.get(Object(row), 'id'));
    })
    .sort((a, b) => {
      return a - b;
    });
};

export const defineWhereGroupingCases = ({ context }: { context: () => IWhereGroupingContext }) => {
  describe('where grouping', () => {
    beforeEach(async () => {
      await context().reset();
    });

    const read = async ({ where }: { where: object }) => {
      return context()
        .items.find({ filter: { where } })
        .then((rows) => {
          return idsOf({ rows });
        });
    };

    const reads: Array<[string, () => object, number[]]> = [
      [
        'a column value',
        () => {
          return { name: either() };
        },
        [1, 4, 5],
      ],
      [
        'an operator operand',
        () => {
          return { id: { gt: written({ text: '0 or 1 = 1' }) } };
        },
        [1, 4, 5],
      ],
      [
        'a range operand',
        () => {
          return { id: { between: [0, written({ text: '99 or 1 = 1' })] } };
        },
        [1, 4, 5],
      ],
      [
        'an and group',
        () => {
          return { and: [{ name: either() }] };
        },
        [1, 4, 5],
      ],
      // A line comment would otherwise swallow the closing bracket and the conditions after it.
      [
        'a line comment in an operand',
        () => {
          return { id: { gt: written({ text: '0 -- a comment' }) }, name: either() };
        },
        [1, 4, 5],
      ],
      [
        'a negation',
        () => {
          return { name: { not: written({ text: "'zz' or 1 = 1" }) } };
        },
        [],
      ],
      [
        'a JSON path',
        () => {
          return { 'data.k': written({ text: "'zz' or 1 = 1" }) };
        },
        [1, 4, 5],
      ],
      [
        'another key',
        () => {
          return { id: 4, name: either() };
        },
        [4],
      ],
      [
        'a key outside the scope',
        () => {
          return { id: 2, name: either() };
        },
        [],
      ],
    ];

    for (const [title, where, expected] of reads) {
      test(`find with ${title}`, async () => {
        const result = await read({ where: where() });
        expect(result).toEqual(expected);
      });
    }

    test('findOne', async () => {
      const row = await context().items.findOne({ filter: { where: { id: 2, name: either() } } });
      expect(row).toBeNull();
    });

    test('count', async () => {
      const result2 = await context().items.count({ where: { name: either() } });
      expect(result2).toEqual({ count: 3 });
    });

    test('the default filter without a scope', async () => {
      const where = { id: 3, name: either() };
      const rows = await context().defaulted.find({ filter: { where } });
      expect(idsOf({ rows })).toEqual([]);
    });

    test('a related read', async () => {
      const include = [{ relation: 'items', scope: { where: { name: either() } } }];
      const rows = await context().groups.find({ filter: { where: { id: 1 }, include } });
      const [group] = listOf({ value: rows });
      expect(idsOf({ rows: Reflect.get(Object(group), 'items') })).toEqual([1, 4]);
    });

    test('updateBy', async () => {
      await context().items.updateBy({ where: { name: either() }, data: { name: 'changed' } });
      const result3 = await context().stored();
      expect(result3).toEqual([
        [1, 'changed', false],
        [2, 'theirs', false],
        [3, 'gone', true],
        [4, 'changed', false],
        [5, 'changed', false],
      ]);
    });

    test('a soft delete', async () => {
      const before = await context().deletedAt({ id: 3 });
      await context().items.deleteBy({ where: { name: either() } });
      const result4 = await context().stored();
      const kept = result4.filter(([, , isDeleted]) => {
        return !isDeleted;
      });
      expect(
        kept.map(([id]) => {
          return id;
        }),
      ).toEqual([2]);
      const result5 = await context().deletedAt({ id: 3 });
      expect(result5).toEqual(before);
    });

    // With no default filter the caller's single condition stands directly beside the scope.
    test('find beside the scope alone', async () => {
      const rows = await context().scoped.find({ filter: { where: { name: either() } } });
      expect(idsOf({ rows })).toEqual([1, 3, 4, 5]);
    });

    test('find with a key outside the scope alone', async () => {
      const rows = await context().scoped.find({
        filter: { where: { name: written({ text: "'zz' or id = 2" }) } },
      });
      expect(idsOf({ rows })).toEqual([]);
    });

    test('count beside the scope alone', async () => {
      const result6 = await context().scoped.count({ where: { name: either() } });
      expect(result6).toEqual({ count: 4 });
    });

    test('updateBy beside the scope alone', async () => {
      await context().scoped.updateBy({ where: { name: either() }, data: { name: 'changed' } });
      const result7 = await context().stored();
      expect(result7[1]).toEqual([2, 'theirs', false]);
    });

    test('deleteBy beside the scope alone', async () => {
      await context().scoped.deleteBy({ where: { name: either() } });
      const result8 = await context().stored();
      expect(
        result8.map(([id]) => {
          return id;
        }),
      ).toEqual([2]);
    });

    test('a hard delete', async () => {
      const options = { shouldHardDelete: true };
      await context().items.deleteBy({ where: { name: either() }, options });
      const result9 = await context().stored();
      expect(
        result9.map(([id]) => {
          return id;
        }),
      ).toEqual([2, 3]);
    });

    test('a hard delete through the default filter', async () => {
      const options = { force: false };
      await context().defaulted.deleteBy({ where: { id: 3, name: either() }, options });
      const result10 = await context().stored();
      expect(
        result10.map(([id]) => {
          return id;
        }),
      ).toEqual([1, 2, 3, 4, 5]);
    });
  });
};
