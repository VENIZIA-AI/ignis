import { afterEach, describe, expect, test } from 'bun:test';
import { MetadataRegistry, model } from '@venizia/ignis-kernel';
import { integer, pgTable } from 'drizzle-orm/pg-core';
import { IncludeQuery } from '#src/relational/core/query/include-query';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { ScopeThroughLink } from '#src/relational/core/scope/through';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';

const registry = MetadataRegistry.getInstance();

const first = pgTable('guard_first', { id: integer('id').primaryKey() });

const second = pgTable('guard_second', { id: integer('id').primaryKey() });

const KEYS = ['GuardA', 'GuardB', 'GuardStatic', 'GuardFixed', 'GuardLazy'];

describe('a name is one model', () => {
  afterEach(() => {
    for (const key of KEYS) {
      registry.models.remove({ name: key });
    }
  });

  test('datasources.schema refuses a key that two tables would share', () => {
    class A extends BasePostgresEntity<typeof first> {
      static override schema = first;
    }
    class B extends BasePostgresEntity<typeof second> {
      static override schema = second;
    }
    const holder = class Holder {};

    registry.models.setMetadata({ target: A, metadata: { name: 'GuardA' } });
    registry.models.setMetadata({ target: B, metadata: { name: 'GuardA' } });
    registry.repositories.bind({ repository: holder, dataSource: 'GuardSource', model: A });
    registry.repositories.bind({
      repository: class Other {},
      dataSource: 'GuardSource',
      model: B,
    });

    expect(() => {
      return registry.datasources.schema({ dataSource: 'GuardSource' });
    }).toThrow("The model name 'GuardA' is held by two different tables");
  });

  test('an include refuses a datasource schema whose key is another table', () => {
    const connector = {
      _: { schema: {}, fullSchema: { ['guard_first']: second }, tableNamesMap: {} },
    };

    const prepare = () => {
      return IncludeQuery.prepare({
        query: {},
        schema: first,
        hidden: new Set<string>(),
        tableKey: 'guard_first',
        scope: 'Guard',
        dialect: new PostgresQueryDialect(),
        connector,
      });
    };

    expect(prepare).toThrow(
      "The datasource schema key 'guard_first' is not the table of the model read",
    );
  });

  test('a through parent on a table that two models share is refused, not read as unscoped', () => {
    @model({ type: 'entity' })
    class GuardA extends BasePostgresEntity<typeof first> {
      static override schema = first;
    }

    @model({ type: 'entity' })
    class GuardB extends BasePostgresEntity<typeof first> {
      static override schema = first;
    }

    expect(GuardA.name).toBe('GuardA');
    expect(GuardB.name).toBe('GuardB');
    expect(() => {
      return ScopeThroughLink.entryOf({ schema: first });
    }).toThrow(/is refused/);
  });

  test('the table can be assigned in a subclass, as AUTHORIZATION_SUBJECT can', () => {
    @model({ type: 'entity' })
    class GuardFixed extends BasePostgresEntity<typeof second> {
      static override schema = second;
      static override table = { name: 'fixed_name' };
    }

    expect(GuardFixed.table).toEqual({ name: 'fixed_name' });
    expect(registry.models.get({ name: 'GuardFixed' })?.table).toEqual({ name: 'fixed_name' });
  });

  test("declaring a model does not run the table's extra-config callback", () => {
    let ran = 0;
    const lazy = pgTable('guard_lazy', { id: integer('id').primaryKey() }, () => {
      ran += 1;

      return [];
    });

    @model({ name: 'GuardLazy' })
    class Lazy extends BasePostgresEntity<typeof lazy> {
      static override schema = lazy;
    }

    expect(ran).toBe(0);
    expect(registry.models.get({ name: 'GuardLazy' })?.table).toEqual({
      name: 'guard_lazy',
      schema: undefined,
    });
    expect(ran).toBe(0);
    expect(Lazy.getTableConfig().name).toBe('guard_lazy');
    expect(Lazy.getTableConfig()).toBe(Lazy.getTableConfig());
    expect(ran).toBe(1);
  });
});
