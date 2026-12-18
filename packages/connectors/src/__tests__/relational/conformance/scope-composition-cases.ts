import { ScopeFilters } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import type { ITransaction, TWhere } from '@venizia/ignis-kernel';
import { relatedRowsOf } from './related-rows.ts';
import type { TRepositoryPort } from './repository-port.ts';
import type { TScopeResolution } from './scope-resolution.ts';

/**
 * The access scope is a condition the caller can only NARROW. These cases run against both engines
 * (`pglite-scope-composition.test.ts`, `libsql-scope-composition.test.ts`): every scope shape against every caller `where`
 * on the same columns, for read, count, findOne, update and delete, plus an include and a `through` child.
 */

interface IRow {
  merchantId: string | null;
  region: string;
  name: string;
}

export const ROWS: IRow[] = [
  { merchantId: 'm1', region: 'east', name: 'p1' },
  { merchantId: 'm1', region: 'west', name: 'p2' },
  { merchantId: 'm2', region: 'east', name: 'p3' },
  { merchantId: 'm2', region: 'west', name: 'p4' },
  { merchantId: null, region: 'east', name: 'p5' },
];

interface IScopeCase {
  label: string;
  scope: TScopeResolution;
  /** Rows the scope lets the caller READ. */
  reads: (row: IRow) => boolean;
  /** Rows an update or a delete may reach: the shared (null) rows need `write.sharedRows`, which is off here. */
  writes: (row: IRow) => boolean;
}

export const SCOPES: IScopeCase[] = [
  {
    label: 'a bare scalar',
    scope: { merchantId: 'm1' },
    reads: (row) => {
      return row.merchantId === 'm1';
    },
    writes: (row) => {
      return row.merchantId === 'm1';
    },
  },
  {
    label: 'an inq operator',
    scope: { merchantId: { inq: ['m1'] } },
    reads: (row) => {
      return row.merchantId === 'm1';
    },
    writes: (row) => {
      return row.merchantId === 'm1';
    },
  },
  {
    label: 'a top-level or with a null branch',
    scope: { or: [{ merchantId: { inq: ['m1'] } }, { merchantId: null }] },
    reads: (row) => {
      return row.merchantId === 'm1' || row.merchantId === null;
    },
    writes: (row) => {
      return row.merchantId === 'm1';
    },
  },
  {
    label: 'a null inside an inq list (matches nothing, as in SQL)',
    scope: { merchantId: { inq: [null] } },
    reads: () => {
      return false;
    },
    writes: () => {
      return false;
    },
  },
  {
    label: 'a null beside a value inside an inq list',
    scope: { merchantId: { inq: ['m1', null] } },
    reads: (row) => {
      return row.merchantId === 'm1';
    },
    writes: (row) => {
      return row.merchantId === 'm1';
    },
  },
  {
    label: 'eq null',
    scope: { merchantId: { eq: null } },
    reads: (row) => {
      return row.merchantId === null;
    },
    writes: () => {
      return false;
    },
  },
  {
    label: 'a bare null',
    scope: { merchantId: null },
    reads: (row) => {
      return row.merchantId === null;
    },
    writes: () => {
      return false;
    },
  },
  {
    label: 'a top-level and',
    scope: { and: [{ merchantId: 'm1' }, { region: 'east' }] },
    reads: (row) => {
      return row.merchantId === 'm1' && row.region === 'east';
    },
    writes: (row) => {
      return row.merchantId === 'm1' && row.region === 'east';
    },
  },
];

interface IAttackCase {
  label: string;
  where: TWhere;
  matches: (row: IRow) => boolean;
}

export const ATTACKS: IAttackCase[] = [
  {
    label: 'no where',
    where: {},
    matches: () => {
      return true;
    },
  },
  {
    label: 'a scalar on the scope column',
    where: { merchantId: 'm2' },
    matches: (r) => {
      return r.merchantId === 'm2';
    },
  },
  {
    label: 'a scalar on the scope column, naming the scope value',
    where: { merchantId: 'm1' },
    matches: (r) => {
      return r.merchantId === 'm1';
    },
  },
  {
    label: 'an inq on the scope column',
    where: { merchantId: { inq: ['m2'] } },
    matches: (r) => {
      return r.merchantId === 'm2';
    },
  },
  {
    label: 'null on the scope column',
    where: { merchantId: null },
    matches: (r) => {
      return r.merchantId === null;
    },
  },
  {
    label: 'a top-level or',
    where: { or: [{ merchantId: 'm2' }, { merchantId: null }] },
    matches: (r) => {
      return r.merchantId === 'm2' || r.merchantId === null;
    },
  },
  {
    label: 'a top-level and',
    where: { and: [{ merchantId: 'm2' }] },
    matches: (r) => {
      return r.merchantId === 'm2';
    },
  },
  {
    label: 'a scalar on the other scope column',
    where: { region: 'west' },
    matches: (r) => {
      return r.region === 'west';
    },
  },
  {
    label: 'an or beside a scalar',
    where: { or: [{ merchantId: 'm2' }], region: 'east' },
    matches: (r) => {
      return r.merchantId === 'm2' && r.region === 'east';
    },
  },
];

/** A row of the product table as a repository returns it. */
export interface IProductRecord {
  id: number;
  merchantId: string | null;
  region: string;
  name: string;
}

/** What an insert into the product table accepts. */
export interface IProductInsert {
  id?: number;
  merchantId?: string | null;
  region: string;
  name: string;
}

export interface IVariantRecord {
  id: number;
  productId: number;
  name: string;
}

export interface IVariantInsert {
  id?: number;
  productId: number;
  name: string;
}

export interface INoteRecord {
  id: number;
  productId: number;
  merchantId: string | null;
  name: string;
}

export interface INoteInsert {
  id?: number;
  productId: number;
  merchantId?: string | null;
  name: string;
}

export interface IItemRecord {
  id: number;
  merchantId: string | null;
  status: string;
  name: string;
}

export interface IItemInsert {
  id?: number;
  merchantId?: string | null;
  status: string;
  name: string;
}

type TCompositionVerb = 'count' | 'create' | 'deleteBy' | 'find' | 'findOne' | 'updateBy';

export interface IScopeCompositionContext<TTransaction extends ITransaction = ITransaction> {
  products: TRepositoryPort<IProductRecord, IProductInsert, TCompositionVerb, TTransaction>;
  notes: TRepositoryPort<INoteRecord, INoteInsert, TCompositionVerb, TTransaction>;
  variants: TRepositoryPort<IVariantRecord, IVariantInsert, TCompositionVerb, TTransaction>;
  /** A model with a scope AND a default filter (`status: 'live'`); rows (m1,live,a) (m1,archived,b) (m2,live,c) (m2,archived,d). */
  items: TRepositoryPort<IItemRecord, IItemInsert, TCompositionVerb, TTransaction>;
  itemNames: () => Promise<string[]>;
  setProductScope: (scope: TScopeResolution) => void;
  setNoteScope: (scope: TScopeResolution) => void;
  setItemScope: (scope: TScopeResolution) => void;
  /** Truncates and seeds `ROWS` into the product table, then two notes per product (merchant of the parent). */
  reset: () => Promise<void>;
  /** The product names still in the table, in id order. */
  productNames: () => Promise<string[]>;
  /** The product names whose name is `renamed`. */
  renamedNames: () => Promise<string[]>;
}

/** What the promise rejects with; fails the test when it resolves. */
const rejectionOf = async (task: Promise<unknown>): Promise<unknown> => {
  try {
    await task;
  } catch (error) {
    return error;
  }

  throw new Error('Expected the call to reject, but it resolved');
};

const names = (rows: Array<{ name: string }>): string[] => {
  return rows
    .map((row) => {
      return row.name;
    })
    .sort();
};

/** What the cases read of a note: the rest of the row is not checked. */
type TNoteFields = Pick<INoteRecord, 'name' | 'merchantId'>;

const isNote = (value: unknown): value is TNoteFields => {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'merchantId' in value &&
    (value.merchantId === null || typeof value.merchantId === 'string')
  );
};

/** The related rows an include loaded under `notes`: the key is not part of the product's row type. */
const notesOf = (row: object): TNoteFields[] => {
  return relatedRowsOf({ row, relation: 'notes', isRelated: isNote });
};

const expectedNames = (opts: { allowed: (row: IRow) => boolean; attack: IAttackCase }) => {
  return ROWS.filter((row) => {
    return opts.allowed(row) && opts.attack.matches(row);
  })
    .map((row) => {
      return row.name;
    })
    .sort();
};

export const defineScopeCompositionCases = <TTransaction extends ITransaction>(
  context: () => IScopeCompositionContext<TTransaction>,
): void => {
  for (const scopeCase of SCOPES) {
    describe(`scope: ${scopeCase.label}`, () => {
      for (const attack of ATTACKS) {
        describe(`caller where: ${attack.label}`, () => {
          test('find and count return only rows inside the scope that the caller also asked for', async () => {
            const ctx = context();
            await ctx.reset();
            ctx.setProductScope(scopeCase.scope);

            const expected = expectedNames({ allowed: scopeCase.reads, attack });
            const found = await ctx.products.find({ filter: { where: attack.where } });
            const counted = await ctx.products.count({ where: attack.where });

            expect(names(found)).toEqual(expected);
            expect(counted.count).toBe(expected.length);
          });

          test('findOne never returns a row outside the scope', async () => {
            const ctx = context();
            await ctx.reset();
            ctx.setProductScope(scopeCase.scope);

            const expected = expectedNames({ allowed: scopeCase.reads, attack });
            const one = await ctx.products.findOne({ filter: { where: attack.where } });

            expect(one === null ? 0 : 1).toBe(expected.length === 0 ? 0 : 1);

            if (one) {
              expect(expected).toContain(one.name);
            }
          });

          test('updateBy changes only rows the scope lets the caller write', async () => {
            const ctx = context();
            await ctx.reset();
            ctx.setProductScope(scopeCase.scope);

            const expected = expectedNames({ allowed: scopeCase.writes, attack });
            const result = await ctx.products.updateBy({
              where: attack.where,
              data: { name: 'renamed' },
              options: { shouldReturn: false, force: true },
            });

            expect(result.count).toBe(expected.length);
            const result2 = await ctx.renamedNames();
            expect(result2).toHaveLength(expected.length);
            const result3 = await ctx.productNames();
            expect(
              result3.filter((name) => {
                return name !== 'renamed';
              }),
            ).toEqual(
              ROWS.map((row) => {
                return row.name;
              })
                .filter((name) => {
                  return !expected.includes(name);
                })
                .sort(),
            );
          });

          test('deleteBy removes only rows the scope lets the caller write', async () => {
            const ctx = context();
            await ctx.reset();
            ctx.setProductScope(scopeCase.scope);

            const expected = expectedNames({ allowed: scopeCase.writes, attack });
            const result = await ctx.products.deleteBy({
              where: attack.where,
              options: { shouldReturn: false, force: true },
            });

            expect(result.count).toBe(expected.length);
            const result4 = await ctx.productNames();
            expect(result4.sort()).toEqual(
              ROWS.map((row) => {
                return row.name;
              })
                .filter((name) => {
                  return !expected.includes(name);
                })
                .sort(),
            );
          });
        });
      }
    });
  }

  describe('a scope the resolver built wrong is unresolved, not "no restriction"', () => {
    const UNUSABLE: Array<[string, TScopeResolution]> = [
      // @ts-expect-error a resolver may not answer a boolean; the repository must treat it as unresolved
      ['false', false],
      // @ts-expect-error a resolver may not answer a number
      ['0', 0],
      // @ts-expect-error a resolver may not answer a string
      ['an empty string', ''],
      // @ts-expect-error a resolver may not answer a list
      ['an empty list', []],
      // @ts-expect-error a resolver may not answer a list
      ['a list of scopes', [{ merchantId: 'm1' }]],
      ['an empty object', {}],
      ['an object whose value is undefined', { merchantId: undefined }],
      ['one defined and one undefined value', { merchantId: 'm1', region: undefined }],
      ['an and with an empty branch', { and: [{ merchantId: 'm1' }, {}] }],
      ['an empty and', { and: [] }],
      ['an and holding only an empty and', { and: [{ and: [] }] }],
      [
        'an and built from an empty list',
        {
          and: ([] as string[]).map((value) => {
            return { merchantId: value };
          }),
        },
      ],
      ['an or with an undefined branch value', { or: [{ merchantId: undefined }] }],
    ];

    test.each(UNUSABLE)(
      '%s: reads and counts match nothing, and updates and deletes are refused',
      async (_label, scope) => {
        const ctx = context();
        await ctx.reset();
        ctx.setProductScope(scope);

        const found = await ctx.products.find({ filter: {} });
        const counted = await ctx.products.count({ where: {} });
        const updated = await rejectionOf(
          ctx.products.updateBy({
            where: {},
            data: { name: 'renamed' },
            options: { force: true, shouldReturn: false },
          }),
        );
        const deleted = await rejectionOf(
          ctx.products.deleteBy({
            where: {},
            options: { force: true, shouldReturn: false },
          }),
        );

        expect(found).toEqual([]);
        expect(counted.count).toBe(0);
        expect(updated).toMatchObject({ statusCode: 403 });
        expect(deleted).toMatchObject({ statusCode: 403 });
        const result12 = await ctx.productNames();
        expect(result12).toHaveLength(ROWS.length);
      },
    );

    test.each(UNUSABLE)('%s: a create is refused', async (_label, scope) => {
      const ctx = context();
      await ctx.reset();
      ctx.setProductScope(scope);

      const refusal = await rejectionOf(
        ctx.products.create({ data: { merchantId: 'm1', region: 'east', name: 'new' } }),
      );

      expect(refusal).toBeInstanceOf(Error);
      const result13 = await ctx.productNames();
      expect(result13).toHaveLength(ROWS.length);
    });

    test('a usable scope, and UNRESTRICTED, still work', async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setProductScope({ merchantId: 'm1' });
      const scoped = await ctx.products.find({ filter: {} });
      ctx.setProductScope(ScopeFilters.UNRESTRICTED);
      const everything = await ctx.products.find({ filter: {} });

      expect(scoped).toHaveLength(2);
      expect(everything).toHaveLength(ROWS.length);
    });
  });

  describe('a scoped model that also has a default filter', () => {
    test('the caller cannot replace the default filter, and cannot leave the scope; the server opts out explicitly', async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setItemScope({ merchantId: 'm1' });

      const find = async (where: TWhere) => {
        const rows = await ctx.items.find({ filter: { where } });

        return names(rows);
      };

      const result5 = await find({});
      expect(result5).toEqual(['a']);
      // The default (status: live) stands: a caller asking for the archived rows gets none.
      const result6 = await find({ status: 'archived' });
      expect(result6).toEqual([]);
      // Restating the default changes nothing.
      const restated = await find({ status: 'live' });
      expect(restated).toEqual(['a']);
      const result7 = await find({ merchantId: 'm2' });
      expect(result7).toEqual([]);
      const result8 = await find({ status: 'archived', merchantId: 'm2' });
      expect(result8).toEqual([]);
      const result9 = await ctx.items.count({ where: { status: 'archived' } });
      expect(result9.count).toBe(0);
      const result10 = await ctx.items.count({ where: { merchantId: 'm2' } });
      expect(result10.count).toBe(0);

      // findOne follows the same rule.
      const hidden = await ctx.items.findOne({ filter: { where: { status: 'archived' } } });
      const shown = await ctx.items.findOne({ filter: { where: { status: 'live' } } });
      expect(hidden).toBeNull();
      expect(shown?.name).toBe('a');

      // Server code says it wants the rows the default hides, and still stays inside the scope.
      const result14 = await ctx.items.find({
        filter: { where: { status: 'archived' } },
        options: { shouldSkipDefaultFilter: true },
      });
      const optedOut = names(result14);
      const result15 = await ctx.items.find({
        filter: { where: { status: 'archived', merchantId: 'm2' } },
        options: { shouldSkipDefaultFilter: true },
      });
      const outOfScope = names(result15);
      const optedOutOne = await ctx.items.findOne({
        filter: { where: { status: 'archived' } },
        options: { shouldSkipDefaultFilter: true },
      });
      expect(optedOut).toEqual(['b']);
      expect(optedOutOne?.name).toBe('b');
      expect(outOfScope).toEqual([]);
    });

    test('update and delete follow the same rule', async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setItemScope({ merchantId: 'm1' });

      // A caller's where cannot reach the rows the default hides.
      const refused = await ctx.items.updateBy({
        where: { status: 'archived' },
        data: { name: 'renamed' },
        options: { shouldReturn: false },
      });
      const refusedDelete = await ctx.items.deleteBy({
        where: { status: 'archived' },
        options: { shouldReturn: false },
      });

      expect(refused.count).toBe(0);
      expect(refusedDelete.count).toBe(0);
      const untouched = await ctx.itemNames();
      expect(untouched.sort()).toEqual(['a', 'b', 'c', 'd']);

      // The server opts out explicitly, and the scope still holds.
      const updated = await ctx.items.updateBy({
        where: { status: 'archived' },
        data: { name: 'renamed' },
        options: { shouldReturn: false, shouldSkipDefaultFilter: true },
      });
      const foreign = await ctx.items.deleteBy({
        where: { status: 'archived', merchantId: 'm2' },
        options: { shouldReturn: false, shouldSkipDefaultFilter: true },
      });
      const deleted = await ctx.items.deleteBy({
        where: { status: 'archived' },
        options: { shouldReturn: false, shouldSkipDefaultFilter: true },
      });

      expect(updated.count).toBe(1);
      expect(foreign.count).toBe(0);
      expect(deleted.count).toBe(1);
      const result11 = await ctx.itemNames();
      expect(result11.sort()).toEqual(['a', 'c', 'd']);
    });

    test("an include cannot replace the related model's default, and keeps its scope; the server opts out explicitly", async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setProductScope(ScopeFilters.UNRESTRICTED);
      ctx.setNoteScope({ merchantId: 'm1' });

      const noteNames = (rows: Array<object>) => {
        return rows
          .flatMap((row) => {
            return notesOf(row).map((note) => {
              return note.name;
            });
          })
          .sort();
      };

      const plain = await ctx.products.find({ filter: { include: [{ relation: 'notes' }] } });
      const optedOut = await ctx.products.find({
        filter: { include: [{ relation: 'notes', scope: { where: { name: 'n2' } } }] },
      });
      const foreign = await ctx.products.find({
        filter: { include: [{ relation: 'notes', scope: { where: { name: 'n3' } } }] },
      });

      const serverOptedOut = await ctx.products.find({
        filter: {
          include: [
            { relation: 'notes', scope: { where: { name: 'n2' } }, shouldSkipDefaultFilter: true },
          ],
        },
      });

      expect(noteNames(plain)).toEqual(['n1']);
      // A request's scope where on the default's column does not replace the default.
      expect(noteNames(optedOut)).toEqual([]);
      expect(noteNames(foreign)).toEqual([]);
      expect(noteNames(serverOptedOut)).toEqual(['n2']);
    });
  });

  describe('an included relation with a bare-scalar scope', () => {
    test("include scope.where on the scope column cannot reach another merchant's children", async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setProductScope(ScopeFilters.UNRESTRICTED);
      ctx.setNoteScope({ merchantId: 'm1' });

      const plain = await ctx.products.find({
        filter: { include: [{ relation: 'notes' }] },
      });
      const attacked = await ctx.products.find({
        filter: { include: [{ relation: 'notes', scope: { where: { merchantId: 'm2' } } }] },
      });

      const merchants = (rows: Array<object>) => {
        return [
          ...new Set(
            rows.flatMap((row) => {
              return notesOf(row).map((note) => {
                return note.merchantId;
              });
            }),
          ),
        ];
      };

      expect(merchants(plain)).toEqual(['m1']);
      expect(merchants(attacked)).toEqual([]);
    });
  });

  describe('a through child', () => {
    test("a caller where on the foreign key cannot reach another merchant's parent", async () => {
      const ctx = context();
      await ctx.reset();
      ctx.setProductScope({ merchantId: 'm1' });

      const mine = await ctx.variants.find({ filter: {} });
      const foreignParent = await ctx.variants.find({
        filter: { where: { productId: { inq: [3, 4] } } },
      });

      expect(names(mine)).toEqual(['v1', 'v2', 'v3', 'v4']);
      expect(foreignParent).toEqual([]);
    });
  });
};
