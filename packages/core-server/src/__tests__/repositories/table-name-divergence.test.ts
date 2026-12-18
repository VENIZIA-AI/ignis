import { describe, test, expect } from 'bun:test';
import { pgTable, serial, varchar, boolean } from 'drizzle-orm/pg-core';
import { getError } from '@venizia/ignis-helpers/core';

import { model, repository } from '#src/metadata/index';
import {
  BasePostgresDataSource,
  BasePostgresEntity,
  DefaultCRUDRepository,
  type TTableInsert,
  type TTableObject,
} from '@venizia/ignis-connectors/postgres';
import {
  BaseSearchDataSource,
  BaseSearchEntity,
  SearchCollectionFactory,
  field,
  type ISearchCollectionDefinition,
  type ISearchConnector,
  type ISearchDataSourceOptions,
  type ISearchQueryDialect,
} from '@venizia/ignis-connectors/search';
import { type ICRUDRepository } from '@venizia/ignis-kernel';
import { TypesenseQueryDialect } from '@venizia/ignis-connectors/typesense';
import { MetadataRegistry } from '@venizia/ignis-kernel';

/** `entity.name` and the model-registry key both read `@model({ name })`, else the class name, so keying off either finds the settings registered for the model. */

const divergedTable = pgTable('diverged_y', {
  id: serial('id').primaryKey(),
  secret: varchar('secret', { length: 255 }),
  isActive: boolean('is_active'),
});

/** A named model: the registry key is 'diverged_y' and the entity answers the same name. */
@model({
  type: 'entity',
  name: 'diverged_y',
  settings: {
    properties: { hidden: ['secret'] },
    query: { filter: { where: { isActive: true } }, limit: { default: 5 } },
  },
})
class DivergedEntity extends BasePostgresEntity {
  static override schema = divergedTable;
}

const plainTable = pgTable('plain_entities', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }),
});

/** A named model whose name is its class name, the control case. */
@model({ name: 'PlainEntity', type: 'entity' })
class PlainEntity extends BasePostgresEntity {
  static override schema = plainTable;
}

class PostgresDivergedDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

@repository({ model: DivergedEntity, dataSource: PostgresDivergedDataSource })
class DivergedRepo {}

@repository({ model: PlainEntity, dataSource: PostgresDivergedDataSource })
class PlainRepo {}

describe('registry dual-key: repositories.bind keys by the SAME formula as models.register', () => {
  test('postgres datasources.schema() sees a model whose @model tableName diverges from its class/static name', () => {
    const dataSource = new PostgresDivergedDataSource({ name: 'postgres-diverged-ds', config: {} });
    const schema = dataSource.getSchema();

    // Would be {} if the datasource registry were keyed by class name instead of metadata.tableName.
    expect(schema['diverged_y']).toBe(divergedTable);
  });

  test('datasources.models() path is unaffected for a plain entity with no tableName divergence', () => {
    const dataSource = new PostgresDivergedDataSource({ name: 'postgres-plain-ds', config: {} });
    const schema = dataSource.getSchema();

    expect(schema['PlainEntity']).toBe(plainTable);
  });

  test('@repository bindings were registered for both fixture repositories', () => {
    const registry = MetadataRegistry.getInstance();

    expect(registry.repositories.binding({ name: DivergedRepo.name })).toBeDefined();
    expect(registry.repositories.binding({ name: PlainRepo.name })).toBeDefined();
  });
});

class SearchDivergedDataSource extends BaseSearchDataSource<{}> {
  constructor(opts: ISearchDataSourceOptions<{}>) {
    super(opts);
  }

  protected createConnector(): ISearchConnector {
    throw getError({
      message: '[SearchDivergedDataSource][createConnector] Not needed for this test',
    });
  }

  getQueryDialect(): ISearchQueryDialect {
    return new TypesenseQueryDialect();
  }

  compileCollection(opts: { definition: ISearchCollectionDefinition }): unknown {
    return opts.definition;
  }

  async ensureCollection(): Promise<void> {}
}

/** BaseSearchEntity's `entity.name` resolves via `COLLECTION_NAME ?? definition.name ?? class name`, which can also diverge from `@model({ tableName })`. */
@model({ type: 'entity', name: 'diverged-search-collection' })
class DivergedSearchDocument extends BaseSearchEntity {
  static override schema = SearchCollectionFactory.define({
    name: 'diverged-search-collection',
    fields: [field.string('title', { searchable: true })],
  });
}

@repository({ model: DivergedSearchDocument, dataSource: SearchDivergedDataSource })
class DivergedSearchRepo {}

describe('registry dual-key: search-branch discovery sees a diverged tableName model', () => {
  test('getSchema() (datasources.modelClasses -> discoverCollections) sees the collection', () => {
    const dataSource = new SearchDivergedDataSource({ name: 'search-diverged-ds', config: {} });
    const schema = dataSource.getSchema();

    // Same registry-key mismatch as the postgres case above.
    expect(schema['diverged-search-collection']).toBe(DivergedSearchDocument.schema);
  });

  test('@repository binding was registered', () => {
    const registry = MetadataRegistry.getInstance();
    expect(registry.repositories.binding({ name: DivergedSearchRepo.name })).toBeDefined();
  });
});

@repository({ model: DivergedEntity, dataSource: PostgresDivergedDataSource })
class DivergedCRUDRepository extends DefaultCRUDRepository<typeof divergedTable> {}

describe('DefaultCRUDRepository resolves @model settings for a divergent-name entity', () => {
  test('hiddenFields/defaultWhere/defaultLimit resolve through the base class-keyed getters', () => {
    const repo = new DivergedCRUDRepository(
      new PostgresDivergedDataSource({ name: 'diverged-crud-ds', config: {} }),
    );

    expect(repo.getEntity().name).toBe('diverged_y');
    expect(repo.getHiddenProperties().has('secret')).toBe(true);
    expect(repo.hasHiddenProperties()).toBe(true);
    expect(repo.getDefaultFilter()).toEqual({ where: { isActive: true } });
    expect(repo.hasDefaultFilter()).toBe(true);
    expect(repo.getDefaultLimit()).toBe(5);
  });
});

// Type-level only: fails to compile if DefaultCRUDRepository stops satisfying ICRUDRepository.
function assertDefaultCRUDSatisfiesICRUDRepository(
  repo: DivergedCRUDRepository,
): ICRUDRepository<TTableObject<typeof divergedTable>, TTableInsert<typeof divergedTable>> {
  return repo;
}

describe('DefaultCRUDRepository satisfies ICRUDRepository (type-level, compile-time only)', () => {
  test('assignment compiles - see assertDefaultCRUDSatisfiesICRUDRepository above', () => {
    const repo = new DivergedCRUDRepository(
      new PostgresDivergedDataSource({ name: 'diverged-crud-type-ds', config: {} }),
    );
    expect(assertDefaultCRUDSatisfiesICRUDRepository(repo)).toBe(repo);
  });
});
