import { ModelFactory } from '#src/relational/core/models/factory';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import { MetadataRegistry, model } from '@venizia/ignis-kernel';
import { afterEach, describe, expect, test } from 'bun:test';
import { integer, pgSchema, pgTable } from 'drizzle-orm/pg-core';
import { integer as lite, sqliteTable } from 'drizzle-orm/sqlite-core';

const registry = MetadataRegistry.getInstance();

const appSchema = pgSchema('billing');

const invoices = appSchema.table('Invoice', { id: integer('id').primaryKey() });

const users = pgTable('users_table', { id: integer('id').primaryKey() });

const notes = sqliteTable('notes_table', { id: lite('id').primaryKey() });

describe('getTableConfig', () => {
  afterEach(() => {
    for (const key of ['Invoice', 'PlainUser', 'Note', 'ChosenName', 'HandWritten', 'Later']) {
      registry.models.remove({ name: key });
    }
  });

  test("is Drizzle's own result for a PostgreSQL entity, schema and policies included", () => {
    class Invoice extends ModelFactory.defineEntity({ table: invoices }) {}

    const config = Invoice.getTableConfig();

    expect(config.name).toBe('Invoice');
    expect(config.schema).toBe('billing');
    expect(config.policies).toEqual([]);
    expect(
      config.columns.map((column) => {
        return column.name;
      }),
    ).toEqual(['id']);
  });

  test('has no schema for the default one', () => {
    class PlainUser extends ModelFactory.defineEntity({ table: users }) {}

    expect(PlainUser.getTableConfig().name).toBe('users_table');
    expect(PlainUser.getTableConfig().schema).toBeUndefined();
  });

  test('is the SQLite config for a SQLite entity', () => {
    class Note extends ModelFactory.defineEntity({ table: notes }) {}

    const config = Note.getTableConfig();

    expect(config.name).toBe('notes_table');
    expect('policies' in config).toBe(false);
  });

  test('is on a hand-written entity too, and a subclass with another table gets its own', () => {
    class Base extends BasePostgresEntity<typeof users> {
      static override schema = users;
    }

    // A subclass that swaps the table changes the static type, which TypeScript refuses for a plain class.
    // @ts-expect-error: the point is the runtime answer for the other table
    class Other extends Base {
      static override schema = invoices;
    }

    class Lite extends BaseSqliteEntity<typeof notes> {
      static override schema = notes;
    }

    expect(Base.getTableConfig().name).toBe('users_table');
    expect(Other.getTableConfig().name).toBe('Invoice');
    expect(Other.getTableConfig().schema).toBe('billing');
    expect(Base.getTableConfig()).toBe(Base.getTableConfig());
    expect(Lite.getTableConfig().name).toBe('notes_table');
  });
});

describe('the name and the table of a model', () => {
  afterEach(() => {
    for (const key of ['Invoice', 'PlainUser', 'Note', 'ChosenName', 'HandWritten', 'Later']) {
      registry.models.remove({ name: key });
    }
  });

  test('the entity is named by its class, and the registry holds its table', () => {
    @model()
    class Invoice extends ModelFactory.defineEntity({ table: invoices }) {}

    const entry = registry.models.get({ name: 'Invoice' });

    expect(new Invoice().name).toBe('Invoice');
    expect(entry?.table).toEqual({ name: 'Invoice', schema: 'billing' });
  });

  test('the entity is named by the decorator, and the registry key is the same name', () => {
    @model({ name: 'ChosenName' })
    class PlainUser extends ModelFactory.defineEntity({ table: users }) {}

    expect(new PlainUser().name).toBe('ChosenName');
    expect(registry.models.get({ name: 'ChosenName' })?.target).toBe(PlainUser);
    expect(registry.models.get({ name: 'ChosenName' })?.table).toEqual({
      name: 'users_table',
      schema: undefined,
    });
  });

  test('a hand-written entity gets the same', () => {
    @model()
    class HandWritten extends BaseSqliteEntity<typeof notes> {
      static override schema = notes;
    }

    expect(new HandWritten().name).toBe('HandWritten');
    expect(registry.models.get({ name: 'HandWritten' })?.table?.name).toBe('notes_table');
  });

  test('an entity with no Drizzle table has none', () => {
    @model()
    class Later extends BaseSqliteEntity {}

    expect(registry.models.get({ name: 'Later' })?.target).toBe(Later);
    expect(registry.models.get({ name: 'Later' })?.table).toBeUndefined();
  });
});
