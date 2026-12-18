import { describe, expect, test } from 'bun:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';
import type { TWhere } from '@venizia/ignis-kernel';
import { PostgresFilterBuilder } from '#src/relational/postgres/query/filter';

/**
 * A `@model` `settings.query.filter` is a SCOPE (soft-delete, tenant, ownership): a caller filter may only
 * NARROW it - dropping a default condition is a data-leak primitive.
 */
const mergeWhere = (defaultWhere: TWhere, userWhere: TWhere): TWhere => {
  const builder = new PostgresFilterBuilder();
  // `mergeWhere` is private; the test reads it by name.
  const merge: unknown = Reflect.get(builder, 'mergeWhere');

  if (typeof merge !== 'function') {
    throw new Error('[mergeWhere] FilterBuilder has no mergeWhere');
  }

  return Reflect.apply(merge, builder, [{ defaultWhere, userWhere }]);
};

/** Flattens the merge result into the set of conditions that must ALL hold. */
const conjuncts = (merged: TWhere): TWhere[] => {
  const { and: andGroup, ...rest } = merged;

  return [
    ...Object.entries(rest).map(([key, value]) => {
      return { [key]: value };
    }),
    ...(andGroup ?? []),
  ];
};

describe('mergeWhere - a default AND-group survives a caller AND-group', () => {
  test("the caller's `and` is added to the default's, never substituted for it", () => {
    const merged = mergeWhere(
      { and: [{ isDeleted: false }, { tenantId: 7 }] },
      { and: [{ status: 'active' }] },
    );

    const flat = JSON.stringify(merged);

    expect(flat).toContain('isDeleted');
    expect(flat).toContain('tenantId');
    expect(flat).toContain('status');
  });

  test('every default conjunct is preserved when the caller sends a colliding and', () => {
    const merged = mergeWhere({ and: [{ isDeleted: false }] }, { and: [{ status: 'active' }] });

    expect(conjuncts(merged)).toEqual(
      expect.arrayContaining([{ isDeleted: false }, { status: 'active' }]),
    );
  });
});

describe('mergeWhere - a default OR-group survives a caller OR-group', () => {
  test("a visibility scope `or` is AND-composed with the caller's `or`, not replaced", () => {
    const merged = mergeWhere(
      { or: [{ ownerId: 7 }, { isPublic: true }] },
      { or: [{ status: 'draft' }, { status: 'archived' }] },
    );

    const flat = JSON.stringify(merged);

    expect(flat).toContain('ownerId');
    expect(flat).toContain('isPublic');
    expect(flat).toContain('status');

    // Both groups must end up as separate conjuncts - either one alone would widen the query.
    const composed = conjuncts(merged).filter((entry) => {
      return 'or' in entry;
    });
    expect(composed).toHaveLength(2);
  });
});

describe('an EMPTY logical group', () => {
  const table = pgTable('articles', {
    id: serial('id').primaryKey(),
    orgId: text('org_id'),
    isPublished: text('is_published'),
  });

  const dialect = new PgDialect();

  const compile = (where: TWhere): string => {
    const builder = new PostgresFilterBuilder();
    const condition = builder.toWhere({ tableName: 'articles', schema: table, where });

    return condition ? dialect.sqlToQuery(condition).sql : 'NO CONDITION';
  };

  test('`or: []` compiles to FALSE - an empty permission list must match NOTHING', () => {
    // An `or` built from a permission list is empty when the user belongs to zero orgs. Dropping
    // the clause would return every row of every org instead of none.
    const compiled = compile({ isPublished: 'true', or: [] });

    expect(compiled).toContain('false');
  });

  test('`and: []` is still vacuously TRUE - dropping it is correct', () => {
    const compiled = compile({ isPublished: 'true', and: [] });

    expect(compiled).not.toContain('false');
    expect(compiled).not.toBe('NO CONDITION');
  });
});

describe('mergeWhere - the established rules still hold', () => {
  test('a scalar-over-scalar collision composes: the caller cannot opt out of soft delete', () => {
    const merged = mergeWhere({ isDeleted: false }, { isDeleted: true });

    expect(merged.isDeleted).toBeUndefined();
    expect(merged.and).toEqual([{ isDeleted: false }, { isDeleted: true }]);
  });

  test('the caller restating the default scalar is a no-op', () => {
    expect(mergeWhere({ isDeleted: false }, { isDeleted: false })).toEqual({ isDeleted: false });
  });

  test('an operator-object collision is still AND-composed', () => {
    const merged = mergeWhere({ status: 'active' }, { status: { neq: 'archived' } });
    const flat = JSON.stringify(merged);

    expect(flat).toContain('active');
    expect(flat).toContain('archived');
  });

  test('a key only the caller sends passes straight through', () => {
    expect(mergeWhere({ isDeleted: false }, { name: 'x' })).toEqual({
      isDeleted: false,
      name: 'x',
    });
  });
});
