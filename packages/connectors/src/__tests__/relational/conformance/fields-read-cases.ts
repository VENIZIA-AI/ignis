import { ApplicationError } from '@venizia/ignis-helpers/core';
import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { captureRejection } from '../../meilisearch/connector/test-helpers.ts';
import { expectRead, expectRefusal, refusalOf } from './fields-expect.ts';

/**
 * Root reads with `fields` and no `include`: row shape, value types, key order, selection forms, hidden properties,
 * defaults, ranges, transactions, locks and refusals. Shared by PGlite and libsql.
 */
type TRow = Record<string, unknown>;

export interface IFieldsReadRepository {
  find(opts: { filter: object; options?: object }): Promise<unknown>;
  findOne(opts: { filter: object; options?: object }): Promise<unknown>;
  findById(opts: { id: number; filter?: object; options?: object }): Promise<unknown>;
  findEvery(opts: { filter?: object; pageSize?: number }): AsyncIterable<unknown>;
  create(opts: { data: object; options?: object }): Promise<unknown>;
  beginTransaction(): Promise<{ rollback(): Promise<void> }>;
}

export interface IFieldsReadContext {
  /** Row 1 as a read without `fields` returns it, every column. */
  row: TRow;
  plain: IFieldsReadRepository;
  /** `secret` hidden. */
  hidden: IFieldsReadRepository;
  /** Default `fields`: `id`, `name`. */
  defaulted: IFieldsReadRepository;
  /** `secret` hidden, default `fields`: `id`, `secret`. */
  hiddenDefault: IFieldsReadRepository;
  /** Soft delete; row 2 is deleted. */
  soft: IFieldsReadRepository;
  /** `buildQuery` adds the condition `id = 2`. */
  narrowed: IFieldsReadRepository;
  /** The model name is no schema key of the datasource. */
  unregistered: IFieldsReadRepository;
  /** The model name is the schema key of another table. */
  moved: IFieldsReadRepository;
  /** `secret` hidden; `buildQuery` removes `columns`. */
  withoutColumns: IFieldsReadRepository;
  /** `secret` hidden; `buildQuery` selects `id` and `secret`. */
  overrideSelected: IFieldsReadRepository;
  /** `buildQuery` returns its query with the keys last given to `setShape`. */
  shaped: IFieldsReadRepository;
  setShape(shape: Record<string, unknown>): void;
  /** `secret` hidden; `buildQuery` selects with the `columns` last given to `setColumns`. */
  overrideColumns: IFieldsReadRepository;
  setColumns(columns: Record<string, unknown>): void;
  /** `buildQuery` adds `extras` with the value last given to `setExtras`, and a key of its own. */
  extended: IFieldsReadRepository;
  setExtras(value: unknown): void;
  /** The statements the database client received while `task` ran. */
  statementsOf(task: () => Promise<unknown>): Promise<number>;
}

const pick = (row: TRow, names: string[]) => {
  return Object.fromEntries(
    names.map((name) => {
      return [name, row[name]];
    }),
  );
};

const isRow = (value: unknown): value is TRow => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/** The keys of the row a read returned: the value itself, or the first of a list. */
const keysOf = (value: unknown) => {
  const row: unknown = Array.isArray(value) ? value[0] : value;

  if (!isRow(row)) {
    throw new Error('expected a row');
  }

  return Object.keys(row);
};

const statusOf = (error: unknown) => {
  return ApplicationError.isApplicationError(error) ? error.statusCode : undefined;
};

export const defineFieldsReadCases = (context: () => IFieldsReadContext) => {
  describe('fields: shape, types and key order', () => {
    test('every column comes back with the value of a read without fields, keys in the requested order', async () => {
      const { plain, row } = context();
      const names = Object.keys(row).reverse();

      const found = await plain.find({ filter: { fields: names, where: { id: 1 } } });
      const single = await plain.findOne({ filter: { fields: names, where: { id: 1 } } });

      expect(found).toStrictEqual([pick(row, names)]);
      expect(single).toStrictEqual(pick(row, names));
      expect(keysOf(found)).toEqual(names);
      expect(keysOf(single)).toEqual(names);
    });

    test('the object form keeps its key order and a name given twice is read once', async () => {
      const { plain } = context();

      const fromObject = await plain.find({
        filter: { fields: { name: true, id: true }, order: ['id ASC'] },
      });
      const twice = await plain.find({ filter: { fields: ['name', 'name'], order: ['id ASC'] } });
      const mixed = await plain.find({
        filter: { fields: { name: true, id: false }, order: ['id ASC'] },
      });

      expect(fromObject).toStrictEqual([
        { name: 'ann', id: 1 },
        { name: null, id: 2 },
      ]);
      expect(keysOf(fromObject)).toEqual(['name', 'id']);
      expect(twice).toStrictEqual([{ name: 'ann' }, { name: null }]);
      expect(mixed).toStrictEqual([{ name: 'ann' }, { name: null }]);
    });

    test('a selection that names nothing reads the whole row', async () => {
      const { plain, row } = context();

      for (const fields of [[], {}, { name: false }]) {
        await expectRead(plain.find({ filter: { fields, where: { id: 1 } } }), [row]);
        await expectRead(plain.findOne({ filter: { fields, where: { id: 1 } } }), row);
      }
    });

    test('a name that is not a column is left out beside a column, and refused on its own', async () => {
      const { plain } = context();

      await expectRead(plain.find({ filter: { fields: ['id', 'nope'], limit: 1 } }), [{ id: 1 }]);
      await expectRead(plain.find({ filter: { fields: ['id', 'doc.a'], limit: 1 } }), [{ id: 1 }]);

      for (const fields of [['nope'], { nope: true }]) {
        const error = await captureRejection(() => {
          return plain.find({ filter: { fields } });
        });

        expect(String(error)).toContain('No fields selected');
      }
    });

    test('only the names of the table own columns are read, an inherited name like any other', async () => {
      const { plain } = context();

      await expectRead(plain.find({ filter: { fields: ['id', 'toString'], limit: 1 } }), [
        { id: 1 },
      ]);
      await expectRead(
        plain.findOne({ filter: { fields: ['constructor', 'id'], where: { id: 1 } } }),
        { id: 1 },
      );
    });

    test('a selection with no column of the table is refused before any statement', async () => {
      const { hidden, statementsOf } = context();
      const messages = new Set<string>();

      for (const fields of [
        ['nope'],
        ['secret'],
        ['constructor'],
        ['toString', 'nope'],
        { nope: true },
        { secret: true },
      ]) {
        for (const read of [
          () => {
            return hidden.find({ filter: { fields } });
          },
          () => {
            return hidden.findOne({ filter: { fields } });
          },
        ]) {
          const { sent, error } = await refusalOf({ task: read, statementsOf });

          expect(sent).toBe(0);
          messages.add(String(error));
        }
      }

      expect([...messages]).toHaveLength(1);
      expect([...messages][0]).toContain('No fields selected for table "FieldsHidden"');
    });

    test('the statement counter counts a read', async () => {
      const { plain, statementsOf } = context();

      await expectRead(
        statementsOf(() => {
          return plain.find({ filter: { fields: ['id'] } });
        }),
        1,
      );
    });
  });

  describe('fields: hidden properties and defaults', () => {
    test('a hidden property is never read, asked for or not', async () => {
      const { hidden, hiddenDefault } = context();

      await expectRead(hidden.find({ filter: { fields: ['id', 'secret'], limit: 1 } }), [
        { id: 1 },
      ]);
      await expectRead(hiddenDefault.find({ filter: { limit: 1 } }), [{ id: 1 }]);
      await expectRead(hiddenDefault.findOne({ filter: {} }), { id: 1 });
    });

    test('a selection of hidden properties only is refused on find, findOne and findById', async () => {
      const { hidden } = context();

      for (const read of [
        () => {
          return hidden.find({ filter: { fields: ['secret'] } });
        },
        () => {
          return hidden.findOne({ filter: { fields: ['secret'] } });
        },
        () => {
          return hidden.findById({ id: 1, filter: { fields: { secret: true } } });
        },
      ]) {
        await expectRefusal(read, 'No fields selected');
      }
    });

    test('default fields apply, and the caller selection replaces them, an empty one included', async () => {
      const { defaulted, row } = context();

      await expectRead(defaulted.find({ filter: { order: ['id ASC'] } }), [
        { id: 1, name: 'ann' },
        { id: 2, name: null },
      ]);
      await expectRead(defaulted.findOne({ filter: {} }), {
        id: 1,
        name: 'ann',
      });
      await expectRead(defaulted.findById({ id: 1 }), { id: 1, name: 'ann' });
      await expectRead(defaulted.find({ filter: { fields: ['amount'], limit: 1 } }), [
        { amount: row.amount },
      ]);
      await expectRead(defaulted.find({ filter: { fields: [], limit: 1 } }), [row]);
    });
  });

  describe('fields: ways in', () => {
    test('no match', async () => {
      const { plain } = context();

      await expectRead(plain.find({ filter: { fields: ['id'], where: { id: 99 } } }), []);
      await expectRead(plain.findOne({ filter: { fields: ['id'], where: { id: 99 } } }), null);
      await expectRead(plain.findById({ id: 99, filter: { fields: ['id'] } }), null);
    });

    test('a range and findEvery', async () => {
      const { plain } = context();
      const pages: unknown[] = [];

      const ranged = await plain.find({
        filter: { fields: ['name'], order: ['id ASC'], limit: 1, skip: 1 },
        options: { shouldQueryRange: true },
      });

      const everyPage = plain.findEvery({ filter: { fields: ['name'] }, pageSize: 1 });

      for await (const page of everyPage) {
        pages.push(page);
      }

      expect(ranged).toStrictEqual({
        data: [{ name: null }],
        range: { start: 1, end: 1, total: 2 },
      });
      expect(pages).toStrictEqual([[{ name: 'ann' }], [{ name: null }]]);
    });

    test('soft delete', async () => {
      const { soft } = context();

      await expectRead(soft.find({ filter: { fields: ['id'], order: ['id ASC'] } }), [{ id: 1 }]);
      await expectRead(soft.findById({ id: 2, filter: { fields: ['id'] } }), null);

      const error = await captureRejection(() => {
        return soft.findById({ id: 2, filter: { fields: ['id'] }, options: { isStrict: true } });
      });

      expect(String(error)).toContain('not found');
    });

    test('a transaction reads its own rows', async () => {
      const { plain } = context();
      const transaction = await plain.beginTransaction();

      try {
        await plain.create({ data: { id: 9, name: 'tx' }, options: { transaction } });

        await expectRead(
          plain.find({ filter: { fields: ['name'], where: { id: 9 } }, options: { transaction } }),
          [{ name: 'tx' }],
        );
        await expectRead(
          plain.findOne({
            filter: { fields: ['name'], where: { id: 9 } },
            options: { transaction },
          }),
          { name: 'tx' },
        );
      } finally {
        await transaction.rollback();
      }

      await expectRead(plain.find({ filter: { fields: ['name'], where: { id: 9 } } }), []);
    });

    test('a condition added by a buildQuery override applies', async () => {
      const { narrowed } = context();

      await expectRead(narrowed.find({ filter: { fields: ['id'] } }), [{ id: 2 }]);
      await expectRead(narrowed.findOne({ filter: { fields: ['id'] } }), {
        id: 2,
      });
    });
  });

  describe('fields: buildQuery overrides on a model with a hidden property', () => {
    test('with columns removed, the visible columns are read', async () => {
      const { withoutColumns, row } = context();
      const visible = Object.fromEntries(
        Object.entries(row).filter(([name]) => {
          return name !== 'secret';
        }),
      );

      await expectRead(withoutColumns.find({ filter: { fields: ['id'], where: { id: 1 } } }), [
        visible,
      ]);
      await expectRead(
        withoutColumns.findOne({ filter: { fields: ['id'], where: { id: 1 } } }),
        visible,
      );
    });

    test('a caller never selects a hidden property', async () => {
      const { hidden, hiddenDefault, row } = context();
      const visible = Object.fromEntries(
        Object.entries(row).filter(([name]) => {
          return name !== 'secret';
        }),
      );
      const forms: Array<[unknown, TRow]> = [
        [{ secret: true, id: true }, { id: 1 }],
        [['secret', 'id'], { id: 1 }],
        [{ secret: false }, visible],
        [{ name: false }, visible],
      ];

      for (const [fields, expected] of forms) {
        for (const repository of [hidden, hiddenDefault]) {
          await expectRead(repository.find({ filter: { fields, where: { id: 1 } } }), [expected]);
          await expectRead(repository.findOne({ filter: { fields, where: { id: 1 } } }), expected);
        }
      }
    });

    test('a column the override itself selects is read', async () => {
      const { overrideSelected } = context();

      await expectRead(overrideSelected.find({ filter: { fields: ['id'], where: { id: 1 } } }), [
        { id: 1, secret: 'hidden-value' },
      ]);
      await expectRead(overrideSelected.findOne({ filter: { fields: ['id'], where: { id: 1 } } }), {
        id: 1,
        secret: 'hidden-value',
      });
    });
  });

  describe('fields: the columns a buildQuery override returns, on a model with a hidden property', () => {
    const read = { filter: { fields: ['id'], where: { id: 1 } } };

    const visibleExcept = (row: TRow, excluded: string[]) => {
      return Object.fromEntries(
        Object.entries(row).filter(([name]) => {
          return name !== 'secret' && !excluded.includes(name);
        }),
      );
    };

    test('a selection without a true value leaves its columns out of the visible ones', async () => {
      const { overrideColumns, setColumns, row } = context();

      const forms: Array<[Record<string, unknown>, string[]]> = [
        [{ name: false }, ['name']],
        [{ secret: false }, []],
        [{ name: 1 }, ['name']],
        [{ name: null }, ['name']],
        [{ name: false, nope: false }, ['name']],
      ];

      for (const [columns, excluded] of forms) {
        setColumns(columns);
        const expected = visibleExcept(row, excluded);

        await expectRead(overrideColumns.find(read), [expected]);
        await expectRead(overrideColumns.findOne(read), expected);
      }
    });

    test('beside a true value, only the true columns are read', async () => {
      const { overrideColumns, setColumns } = context();
      setColumns({ name: 0, id: true });

      await expectRead(overrideColumns.find(read), [{ id: 1 }]);
      await expectRead(overrideColumns.findOne(read), { id: 1 });
    });

    test('a selection that leaves no column is refused before any statement', async () => {
      const { overrideColumns, setColumns, statementsOf, row } = context();
      const everyColumn = Object.keys(row);

      const selections = [
        everyColumn.filter((name) => {
          return name !== 'secret';
        }),
        everyColumn,
        [],
      ];

      for (const names of selections) {
        setColumns(
          names.length > 0
            ? Object.fromEntries(
                names.map((name) => {
                  return [name, false];
                }),
              )
            : { name: undefined },
        );

        for (const task of [
          () => {
            return overrideColumns.find(read);
          },
          () => {
            return overrideColumns.findOne(read);
          },
        ]) {
          const { sent, error } = await refusalOf({ task: task, statementsOf });

          expect(sent).toBe(0);
          expect(String(error)).toContain('No fields selected');
        }
      }
    });
  });

  describe('fields: other keys a buildQuery override returns', () => {
    const read = { filter: { fields: ['id'], where: { id: 1 } } };

    test('extras with entries are refused before any statement, and a function is not called', async () => {
      const { extended, setExtras, statementsOf } = context();
      let calls = 0;

      const asFunction = () => {
        calls += 1;

        return {};
      };

      const extrasValues = [{ total: sql`1`.as('total') }, asFunction, 'ab'];

      for (const value of extrasValues) {
        setExtras(value);

        for (const task of [
          () => {
            return extended.find(read);
          },
          () => {
            return extended.findOne(read);
          },
        ]) {
          const { sent, error } = await refusalOf({ task: task, statementsOf });

          expect(sent).toBe(0);
          expect(String(error)).toMatch(/\[\w+\]\[\w+\] .*'extras'/);
          expect(statusOf(error)).toBe(500);
        }
      }

      expect(calls).toBe(0);
    });

    test('extras that add nothing, and a key the query does not read, change nothing', async () => {
      const { extended, setExtras } = context();

      for (const value of [undefined, null, {}, false, 0, 5, []]) {
        setExtras(value);

        await expectRead(extended.find(read), [{ id: 1 }]);
        await expectRead(extended.findOne(read), { id: 1 });
      }
    });

    test('a read with include refuses extras', async () => {
      const { extended, setExtras, statementsOf } = context();
      setExtras({ total: sql`7`.as('total') });

      const { sent, error } = await refusalOf({
        task: () => {
          return extended.find({
            filter: { fields: ['id'], where: { id: 1 }, include: [{ relation: 'parts' }] },
          });
        },
        statementsOf,
      });

      expect(sent).toBe(0);
      expect(String(error)).toBe(
        'Error: [IncludeStatement] Query keys that are not supported: extras',
      );
    });
  });

  describe('fields: the where and orderBy a buildQuery override returns', () => {
    const read = { filter: { fields: ['id'] } };

    test('a where that is not SQL, and an orderBy that is not an array of columns or SQL, are refused', async () => {
      const { shaped, setShape, statementsOf } = context();
      let calls = 0;

      const called = <Value>(value: Value) => {
        calls += 1;

        return value;
      };

      const forms: Array<[string, Record<string, unknown>]> = [
        [
          'where',
          {
            where: (columns: TRow) => {
              return called(columns['deletedAt'] ? sql`1 = 0` : undefined);
            },
          },
        ],
        ['where', { where: 'id = 2' }],
        ['orderBy', { orderBy: sql`id desc` }],
        [
          'orderBy',
          {
            orderBy: () => {
              return called([]);
            },
          },
        ],
        [
          'orderBy',
          {
            orderBy: (columns: TRow) => {
              return called([columns['id']]);
            },
          },
        ],
        [
          'orderBy',
          {
            orderBy: [
              () => {
                return called(sql`id desc`);
              },
            ],
          },
        ],
      ];

      for (const [key, shape] of forms) {
        setShape(shape);

        for (const task of [
          () => {
            return shaped.find(read);
          },
          () => {
            return shaped.findOne(read);
          },
        ]) {
          const { sent, error } = await refusalOf({ task: task, statementsOf });

          expect(sent).toBe(0);
          expect(String(error)).toMatch(new RegExp(`\\[\\w+\\]\\[\\w+\\] .*'${key}'`));
          expect(statusOf(error)).toBe(500);
        }
      }

      expect(calls).toBe(0);
    });

    test('an SQL where and an array orderBy apply, and a where with no value changes nothing', async () => {
      const { shaped, setShape } = context();

      setShape({ where: sql`id = 2` });
      await expectRead(shaped.find(read), [{ id: 2 }]);
      await expectRead(shaped.findOne(read), { id: 2 });

      setShape({ orderBy: [sql`id desc`] });
      await expectRead(shaped.find(read), [{ id: 2 }, { id: 1 }]);
      await expectRead(shaped.findOne(read), { id: 2 });

      for (const shape of [
        { where: undefined },
        { where: null },
        { where: false },
        { where: 0 },
        { where: '' },
        { orderBy: [] },
        { orderBy: null },
        { orderBy: undefined },
      ]) {
        setShape(shape);

        await expectRead(shaped.find(read), [{ id: 1 }, { id: 2 }]);
      }
    });
  });

  describe('fields: the table of the entity', () => {
    test('a model whose name is not a schema key reads its own table, as a read without fields does', async () => {
      const { unregistered } = context();

      const whole = await unregistered.find({ filter: { order: ['id ASC'] } });

      expect(whole).toMatchObject([
        { id: 1, name: 'ann' },
        { id: 2, name: null },
      ]);
      await expectRead(
        unregistered.find({ filter: { fields: ['id', 'name'], order: ['id ASC'] } }),
        [
          { id: 1, name: 'ann' },
          { id: 2, name: null },
        ],
      );
      await expectRead(unregistered.findById({ id: 1, filter: { fields: ['name'] } }), {
        name: 'ann',
      });
    });

    test('a model whose name is registered for another table reads its own table', async () => {
      const { moved } = context();

      await expectRead(moved.find({ filter: { fields: ['id', 'name'], order: ['id ASC'] } }), [
        { id: 1, name: 'ann' },
        { id: 2, name: null },
      ]);
      await expectRead(moved.findOne({ filter: { fields: ['name'], where: { id: 1 } } }), {
        name: 'ann',
      });
    });
  });

  describe('fields: refusals', () => {
    test('a lock needs a transaction, and is refused for a read with fields', async () => {
      const { plain } = context();
      const lock = { strength: 'update' };

      await expectRefusal(() => {
        return plain.find({ filter: { fields: ['id'] }, options: { lock } });
      }, 'requires a transaction');

      const transaction = await plain.beginTransaction();

      try {
        for (const read of [
          () => {
            return plain.find({ filter: { fields: ['id'] }, options: { transaction, lock } });
          },
          () => {
            return plain.findOne({ filter: { fields: ['id'] }, options: { transaction, lock } });
          },
        ]) {
          await expectRefusal(read, 'incompatible with Query API');
        }
      } finally {
        await transaction.rollback();
      }
    });

    test('an unknown order is refused before an unknown where key, and a bad limit first', async () => {
      const { plain } = context();
      const filter = { fields: ['id'], where: { nope: 1 }, order: ['nah ASC'] };

      for (const read of [
        () => {
          return plain.find({ filter });
        },
        () => {
          return plain.findOne({ filter });
        },
      ]) {
        await expectRefusal(read, "[toOrderBy] Table: FieldsPlain | Column NOT FOUND | key: 'nah'");
      }

      await expectRefusal(() => {
        return plain.find({ filter: { fields: ['nope'], limit: -1 } });
      }, "Invalid 'limit'");
    });
  });
};
