import { AbstractDataSource } from '@/base/datasources';
import { AbstractEntity } from '@/base/models';
import { MetadataRegistry } from '@/helpers/inversion';
import { afterEach, describe, expect, test } from 'bun:test';

const { datasources, repositories, models } = MetadataRegistry.getInstance();

class Source extends AbstractDataSource {
  async configure(): Promise<void> {}
}

class Item extends AbstractEntity {
  static schema = { table: 'items' };

  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

class Other extends AbstractEntity {
  static schema = { table: 'others' };

  getSchema<T = unknown>(): T {
    return JSON.parse('{}');
  }
}

describe('MetadataRegistry.repositories', () => {
  afterEach(() => {
    repositories.reset();
    datasources.reset();
    models.reset();
  });

  test('bind stores the binding by class and by name, and attaches the model to its datasource', () => {
    class ItemRepository {}
    const binding = { repository: ItemRepository, model: Item, dataSource: Source };
    repositories.bind(binding);

    expect(repositories.binding({ target: ItemRepository })).toBe(binding);
    expect(repositories.binding({ name: 'ItemRepository' })).toBe(binding);
    expect(datasources.modelClasses({ dataSource: Source })).toEqual([Item]);
  });

  test('a binding given as resolvers is stored by the classes they return', () => {
    class ResolvedRepository {}
    repositories.bind({
      repository: () => ResolvedRepository,
      model: () => Item,
      dataSource: () => Source,
    });

    expect(repositories.binding({ name: 'ResolvedRepository' })?.model).toBeInstanceOf(Function);
    expect(repositories.binding({ target: ResolvedRepository })).toBeDefined();
    expect(datasources.modelClasses({ dataSource: Source })).toEqual([Item]);
  });

  test('a datasource named by a string collects its models under that string', () => {
    class NamedRepository {}
    repositories.bind({ repository: NamedRepository, model: Item, dataSource: 'Source' });

    expect(datasources.modelClasses({ dataSource: 'Source' })).toEqual([Item]);
    expect(datasources.modelClasses({ dataSource: Source })).toEqual([Item]);
  });

  test('binding by class walks up to the nearest decorated parent; by name it is exact', () => {
    class Parent {}
    class Child extends Parent {}
    class Grandchild extends Child {}
    const binding = { repository: Parent, model: Item, dataSource: Source };
    repositories.bind(binding);

    expect(repositories.binding({ target: Grandchild })).toBe(binding);
    expect(repositories.binding({ name: 'Grandchild' })).toBeUndefined();
    expect(repositories.binding({ name: 'Nothing' })).toBeUndefined();
    expect(repositories.binding({ target: class Unrelated {} })).toBeUndefined();
  });

  test('two classes with one name: the name finds the last, each class finds its own', () => {
    const first = (() => class Same {})();
    const second = (() => class Same {})();
    const bindingA = { repository: first, model: Item, dataSource: Source };
    const bindingB = { repository: second, model: Other, dataSource: Source };
    repositories.bind(bindingA);
    repositories.bind(bindingB);

    expect(repositories.binding({ target: first })).toBe(bindingA);
    expect(repositories.binding({ target: second })).toBe(bindingB);
    expect(repositories.binding({ name: 'Same' })).toBe(bindingB);
  });

  test('metadata is stored on the class and read along the prototype chain', () => {
    class Decorated {}
    class Sub extends Decorated {}
    const metadata = { model: Item, dataSource: Source };
    repositories.setMetadata({ target: Decorated, metadata });

    expect(repositories.metadata({ target: Decorated })).toBe(metadata);
    expect(repositories.metadata({ target: Sub })).toBe(metadata);
    expect(repositories.metadata({ target: class Bare {} })).toBeUndefined();
  });

  test('reset drops every binding', () => {
    class Gone {}
    repositories.bind({ repository: Gone, model: Item, dataSource: Source });
    repositories.reset();

    expect(repositories.binding({ name: 'Gone' })).toBeUndefined();
    expect(repositories.binding({ target: Gone })).toBeUndefined();
  });

  test('clearAll empties the bindings and the datasource links', () => {
    class Cleared {}
    repositories.bind({ repository: Cleared, model: Item, dataSource: Source });
    MetadataRegistry.getInstance().clearAll();

    expect(repositories.binding({ name: 'Cleared' })).toBeUndefined();
    expect(datasources.has({ dataSource: Source })).toBe(false);
  });

  test('the flat members answer from the same stores until they are removed', () => {
    const registry = MetadataRegistry.getInstance();
    class FlatRepository {}
    const binding = { repository: FlatRepository, model: Item, dataSource: Source };
    registry.registerRepositoryBinding(binding);

    expect(registry.getRepositoryBinding({ name: 'FlatRepository' })).toBe(binding);
    expect(registry.getRepositoryBinding({ target: FlatRepository })).toBe(binding);
    expect(repositories.binding({ target: FlatRepository })).toBe(binding);
    expect(registry.getModelClasses({ dataSource: Source })).toEqual([Item]);
    const owned = registry.getDataSourceModelClasses({ dataSource: Source });
    expect(owned).toBeInstanceOf(Set);
    expect([...owned]).toEqual([Item]);
    expect(registry.getDataSourceModelClasses({ dataSource: 'Nobody' })).toEqual(new Set());
    expect(registry.hasModels({ dataSource: Source })).toBe(true);
    expect(registry.getModels({ dataSource: Source })).toEqual(
      datasources.models({ dataSource: Source }),
    );
    expect(registry.buildSchema({ dataSource: Source })).toEqual(
      datasources.schema({ dataSource: Source }),
    );

    registry.setRepositoryMetadata({
      target: FlatRepository,
      metadata: { model: Item, dataSource: Source },
    });
    expect(registry.getRepositoryMetadata({ target: FlatRepository })).toBe(
      repositories.metadata({ target: FlatRepository }),
    );

    registry.setDataSourceMetadata({ target: Source, metadata: {} });
    expect(registry.getDataSourceMetadata({ target: Source })).toBe(
      datasources.metadata({ target: Source }),
    );
  });
});
