import { describe, expect, test } from 'bun:test';
import { Relations } from 'drizzle-orm';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { RelationTypes } from '@venizia/ignis-kernel';
// Imported as a VALUE, not a type: the module body of `connectors/relational/datasources/base.ts`
// installs the concrete relation builder (`RelationBuilderRegistry.set({ builder: RelationsFactory.create })`)
// as a side effect of that module loading. Referencing `BaseRelationalDataSource` below - and only
// this reference - is what guarantees the install has run before `datasources.schema()` is exercised. A
// later "unused import" cleanup that deletes this import would silently disable this test's guard.
import { BaseRelationalDataSource } from '#src/relational/core/index';
import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import type { TRelationConfig } from '#src/relational/core/models/common/index';
import { MetadataRegistry } from '@venizia/ignis-kernel';

const parentTable = pgTable('relation_wiring_parent', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 50 }),
});

const childTable = pgTable('relation_wiring_child', {
  id: serial('id').primaryKey(),
  label: varchar('label', { length: 50 }),
});

const relationsConfig: Array<TRelationConfig> = [
  { name: 'child', type: RelationTypes.ONE, schema: childTable, metadata: undefined },
];

class RelationWiringParentEntity extends BasePostgresEntity<typeof parentTable> {
  static override schema = parentTable;
  static override relations = () => {
    return relationsConfig;
  };
}

class RelationWiringParentRepository {}

class RelationWiringParentDataSource extends BasePostgresDataSource {
  override configure(): void {}

  override getConnectionString(): string {
    return 'postgresql://relation-wiring';
  }
}

/**
 * The wiring this test protects: `ModelRegistry.relations()` never imports
 * `drizzle-orm` itself - it calls whatever `RelationBuilderRegistry.resolve()` returns. The concrete
 * builder (`RelationsFactory.create`) is installed only by loading `connectors/relational/datasources/base.ts`.
 * Every existing test that reaches `datasources.schema()`/`datasources.models()` exercises the zero-relations case
 * and asserts `relations: {}`, so none of them would notice if that install line were ever lost -
 * this is the one that does.
 */
describe('relation builder wiring - registry-driven relation building end-to-end', () => {
  test('datasources.schema() resolves a declared relation through the installed builder', () => {
    // Forces this module's reference to be real (see the import comment above), and confirms the
    // datasource-base module - the one that installs the builder - has actually loaded.
    expect(typeof BaseRelationalDataSource).toBe('function');

    const registry = MetadataRegistry.getInstance();

    registry.models.register({
      target: RelationWiringParentEntity,
      metadata: { type: 'entity', name: 'relation_wiring_parent' },
    });

    registry.repositories.bind({
      repository: RelationWiringParentRepository,
      model: RelationWiringParentEntity,
      dataSource: RelationWiringParentDataSource,
    });

    const built = registry.datasources.schema({
      dataSource: RelationWiringParentDataSource,
    });

    // 1. Relations were actually produced, not the empty-case default every other test asserts.
    expect(Object.keys(built.relations).length).toBeGreaterThan(0);

    // 2. Keyed the way datasources.schema() documents: `${tableName}Relations`.
    const builtRelations = built.relations['relation_wiring_parentRelations'];
    expect(builtRelations).toBeDefined();

    // 3. Structural, not a passthrough: only `RelationsFactory.create()` calling drizzle-orm's own
    // `relations()` produces an actual `Relations` instance wrapping the source table. A stub that
    // echoed back the raw `TRelationConfig` array (or `{ relations: opts.relations }`) would be a
    // plain object/array here and fail both checks below.
    expect(builtRelations).toBeInstanceOf(Relations);
    expect(builtRelations instanceof Relations ? builtRelations.table : undefined).toBe(
      parentTable,
    );
  });
});
