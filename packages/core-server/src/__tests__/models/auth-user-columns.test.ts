// The `parentId` column of `AuthModelColumns.buildUser`. The typecheck is the test of the types.
import { AuthModelColumns } from '@/components/auth/models/entities/columns';
import type { TIdSchemaType } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { getTableColumns } from 'drizzle-orm';
import { pgTable } from 'drizzle-orm/pg-core';

type TSame<Left, Right> =
  (<Probe>() => Probe extends Left ? 1 : 2) extends <Probe>() => Probe extends Right ? 1 : 2
    ? true
    : false;

const check = <Holds extends true>(): Holds | undefined => {
  return undefined;
};

declare const wideIdType: TIdSchemaType;

const buildTables = (idType: TIdSchemaType) => {
  const text = pgTable('text_user', { ...AuthModelColumns.buildUser({ idType: 'string' }) });
  const count = pgTable('count_user', { ...AuthModelColumns.buildUser({ idType: 'number' }) });
  const either = pgTable('either_user', { ...AuthModelColumns.buildUser({ idType }) });

  return { text, count, either };
};

type TTables = ReturnType<typeof buildTables>;

const rows = () => {
  check<TSame<TTables['text']['$inferSelect']['parentId'], string | null>>();
  check<TSame<TTables['count']['$inferSelect']['parentId'], number | null>>();
  check<TSame<TTables['either']['$inferSelect']['parentId'], string | number | null>>();
};

const refused = () => {
  // @ts-expect-error `idType` is required
  AuthModelColumns.buildUser();
  // @ts-expect-error `idType` is required
  AuthModelColumns.buildUser({});
  // @ts-expect-error the option and the type argument agree
  AuthModelColumns.buildUser<'string'>({ idType: 'number' });
  // @ts-expect-error not an id type
  AuthModelColumns.buildUser({ idType: 'uuid' });

  return buildTables(wideIdType);
};

describe('AuthModelColumns.buildUser', () => {
  test('types are checked by the typecheck', () => {
    expect([rows, refused]).toHaveLength(2);
  });

  test('parentId takes the column type of the id', () => {
    const tables = buildTables('string');

    expect(getTableColumns(tables.text).parentId.getSQLType()).toBe('text');
    expect(getTableColumns(tables.count).parentId.getSQLType()).toBe('integer');
    expect(getTableColumns(tables.count).parentId.name).toBe('parent_id');
  });

  test('every call builds its own column', () => {
    expect(AuthModelColumns.buildUser({ idType: 'string' }).parentId).not.toBe(
      AuthModelColumns.buildUser({ idType: 'string' }).parentId,
    );
  });

  test('untyped code with no id type, or an unknown one, is refused', () => {
    for (const options of [undefined, {}, { idType: 'uuid' }, { idType: 'toString' }]) {
      expect(() => {
        return Reflect.apply(AuthModelColumns.buildUser, AuthModelColumns, [options]);
      }).toThrow('[AuthModelColumns.buildUser] Invalid idType');
    }
  });
});
