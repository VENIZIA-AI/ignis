// The `parentId` column of `AuthModelColumn.buildUser`. The typecheck is the test of the types.
import { AuthModelColumn } from '#src/components/auth/models/entities/columns';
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
  const text = pgTable('text_user', { ...AuthModelColumn.buildUser({ idType: 'string' }) });
  const count = pgTable('count_user', { ...AuthModelColumn.buildUser({ idType: 'number' }) });
  const either = pgTable('either_user', { ...AuthModelColumn.buildUser({ idType }) });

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
  AuthModelColumn.buildUser();
  // @ts-expect-error `idType` is required
  AuthModelColumn.buildUser({});
  // @ts-expect-error the option and the type argument agree
  AuthModelColumn.buildUser<'string'>({ idType: 'number' });
  // @ts-expect-error not an id type
  AuthModelColumn.buildUser({ idType: 'uuid' });

  return buildTables(wideIdType);
};

describe('AuthModelColumn.buildUser', () => {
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
    expect(AuthModelColumn.buildUser({ idType: 'string' }).parentId).not.toBe(
      AuthModelColumn.buildUser({ idType: 'string' }).parentId,
    );
  });

  test('untyped code with no id type, or an unknown one, is refused', () => {
    for (const options of [undefined, {}, { idType: 'uuid' }, { idType: 'toString' }]) {
      expect(() => {
        return Reflect.apply(AuthModelColumn.buildUser, AuthModelColumn, [options]);
      }).toThrow('[AuthModelColumn.buildUser] Invalid idType');
    }
  });
});
