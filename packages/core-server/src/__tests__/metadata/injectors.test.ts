// Import order guard: see controllers/route-registration.test.ts.
import '#src/applications/index';

import { describe, expect, test } from 'bun:test';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';

import { inject, model, repository } from '#src/metadata/index';
import { BasePostgresDataSource, BasePostgresEntity } from '@venizia/ignis-connectors/postgres';
import { MetadataRegistry, BindingKey, type TBindingKey } from '@venizia/ignis-kernel';

const registry = MetadataRegistry.getInstance();

class InjectorPrimaryDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

class InjectorSecondaryDataSource extends BasePostgresDataSource<{}> {
  configure(): void {
    // no-op: this fixture never opens a real connection.
  }

  getConnectionString(): string {
    return '';
  }
}

@model({ type: 'entity' })
class InjectorAccount extends BasePostgresEntity<typeof InjectorAccount.schema> {
  static override schema = pgTable('injector_account', {
    id: serial('id').primaryKey(),
    email: varchar('email', { length: 255 }),
  });
}

/** bun does not resolve the tsconfig `extends` chain carrying `experimentalDecorators`, so `@inject` and `design:paramtypes` never emit in these tests - both are reproduced by hand as `tsc` emits them. */
const declareParamTypes = (opts: { target: Function; paramTypes: Array<Function> }): void => {
  Reflect.defineMetadata('design:paramtypes', opts.paramTypes, opts.target);
};

const applyParamInject = (opts: { target: Function; index: number; key: TBindingKey }): void => {
  inject({ key: opts.key })(opts.target, undefined, opts.index);
};

describe('@repository - datasource auto-injection at param[0]', () => {
  test('a repository with no constructor gets the datasource injected at param[0], by class with the derived key as fallback', () => {
    class AutoInjectedRepository {}

    repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
      AutoInjectedRepository,
    );

    const injects = registry.getInjectMetadata({ target: AutoInjectedRepository });
    expect(injects?.[0]).toEqual({
      target: InjectorPrimaryDataSource,
      key: BindingKey.build<unknown>({ key: 'datasources.InjectorPrimaryDataSource' }),
      index: 0,
      isOptional: false,
    });
  });

  test('a string dataSource name yields the same namespaced binding key', () => {
    class StringDataSourceRepository {}

    repository({ model: InjectorAccount, dataSource: 'InjectorPrimaryDataSource' })(
      StringDataSourceRepository,
    );

    expect(
      String(registry.getInjectMetadata({ target: StringDataSourceRepository })?.[0]?.key),
    ).toBe('datasources.InjectorPrimaryDataSource');
  });

  test('resolver-form model and dataSource are resolved into the binding', () => {
    class ResolvedRepository {}

    repository({
      model: () => {
        return InjectorAccount;
      },
      dataSource: () => {
        return InjectorPrimaryDataSource;
      },
    })(ResolvedRepository);

    const binding = registry.repositories.binding({ name: ResolvedRepository.name });
    expect(binding?.model).toBe(InjectorAccount);
    expect(binding?.dataSource).toBe(InjectorPrimaryDataSource);
  });

  test('an explicit @inject at param[0] wins - the auto-injection does NOT overwrite it', () => {
    class ExplicitInjectRepository {
      constructor(public dataSource: InjectorSecondaryDataSource) {}
    }

    declareParamTypes({
      target: ExplicitInjectRepository,
      paramTypes: [InjectorSecondaryDataSource],
    });
    applyParamInject({
      target: ExplicitInjectRepository,
      index: 0,
      key: BindingKey.build<unknown>({ key: 'datasources.InjectorSecondaryDataSource' }),
    });

    repository({ model: InjectorAccount, dataSource: InjectorSecondaryDataSource })(
      ExplicitInjectRepository,
    );

    expect(String(registry.getInjectMetadata({ target: ExplicitInjectRepository })?.[0]?.key)).toBe(
      'datasources.InjectorSecondaryDataSource',
    );
  });

  test('an explicit @inject at param[0] with a non-datasource key is rejected', () => {
    class ServiceInjectedRepository {
      constructor(public dataSource: InjectorPrimaryDataSource) {}
    }

    declareParamTypes({
      target: ServiceInjectedRepository,
      paramTypes: [InjectorPrimaryDataSource],
    });
    applyParamInject({
      target: ServiceInjectedRepository,
      index: 0,
      key: BindingKey.build<unknown>({ key: 'services.AccountService' }),
    });

    expect(() => {
      repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
        ServiceInjectedRepository,
      );
    }).toThrow(/First parameter must be a DataSource/);
  });

  test('a constructor whose first parameter is not a DataSource is rejected', () => {
    class NotADataSource {}
    class BadConstructorRepository {
      constructor(public other: NotADataSource) {}
    }

    declareParamTypes({ target: BadConstructorRepository, paramTypes: [NotADataSource] });

    expect(() => {
      repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
        BadConstructorRepository,
      );
    }).toThrow(/must extend AbstractDataSource/);
  });

  // tsc emits `Function` for a type-only class import (`import { type X }`, as the house lint writes it)
  // and `Object` for an interface; neither names the class, so the decorator injects without judging.
  for (const [label, emitted] of [
    ['a type-only class import (tsc emits Function)', Function],
    ['an interface (tsc emits Object)', Object],
  ] as const) {
    test(`a first parameter typed by ${label} is not judged, and the datasource is injected`, () => {
      class TypeOnlyParameterRepository {
        constructor(public dataSource: unknown) {}
      }

      declareParamTypes({ target: TypeOnlyParameterRepository, paramTypes: [emitted] });

      expect(() => {
        repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
          TypeOnlyParameterRepository,
        );
      }).not.toThrow();
      expect(registry.getInjectMetadata({ target: TypeOnlyParameterRepository })?.[0]).toEqual({
        target: InjectorPrimaryDataSource,
        key: BindingKey.build<unknown>({ key: 'datasources.InjectorPrimaryDataSource' }),
        index: 0,
        isOptional: false,
      });
    });
  }

  test('a constructor DataSource type incompatible with @repository dataSource is rejected', () => {
    class MismatchedRepository {
      constructor(public dataSource: InjectorSecondaryDataSource) {}
    }

    declareParamTypes({ target: MismatchedRepository, paramTypes: [InjectorSecondaryDataSource] });

    expect(() => {
      repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
        MismatchedRepository,
      );
    }).toThrow(/Type mismatch/);
  });

  test('a repository subclass gets ITS OWN dataSource injected, not the base repository one', () => {
    class BaseAccountRepository {}
    class ReplicaAccountRepository extends BaseAccountRepository {}

    repository({ model: InjectorAccount, dataSource: InjectorPrimaryDataSource })(
      BaseAccountRepository,
    );
    repository({ model: InjectorAccount, dataSource: InjectorSecondaryDataSource })(
      ReplicaAccountRepository,
    );

    expect(String(registry.getInjectMetadata({ target: ReplicaAccountRepository })?.[0]?.key)).toBe(
      'datasources.InjectorSecondaryDataSource',
    );

    // ...and the subclass must not have rewritten the base repository's own injection.
    expect(String(registry.getInjectMetadata({ target: BaseAccountRepository })?.[0]?.key)).toBe(
      'datasources.InjectorPrimaryDataSource',
    );
  });

  test('@repository without a model or without a dataSource is rejected', () => {
    class NoModelRepository {}
    class NoDataSourceRepository {}

    expect(() => {
      // Reflect.apply takes untyped arguments: the missing `model` is what this test feeds on purpose.
      const decorate: ClassDecorator = Reflect.apply(repository, undefined, [
        { dataSource: InjectorPrimaryDataSource },
      ]);
      decorate(NoModelRepository);
    }).toThrow(/Missing 'model'/);

    expect(() => {
      const decorate: ClassDecorator = Reflect.apply(repository, undefined, [
        { model: InjectorAccount },
      ]);
      decorate(NoDataSourceRepository);
    }).toThrow(/Missing 'dataSource'/);
  });
});

describe('@inject - property injection', () => {
  test('a property @inject records property metadata, not constructor metadata', () => {
    class PropertyInjectedService {
      dataSource!: InjectorPrimaryDataSource;
    }

    inject({ key: BindingKey.build<unknown>({ key: 'datasources.InjectorPrimaryDataSource' }) })(
      PropertyInjectedService.prototype,
      'dataSource',
      undefined,
    );

    const properties = registry.getPropertiesMetadata({
      target: PropertyInjectedService.prototype,
    });
    expect(properties?.get('dataSource')).toEqual({
      bindingKey: BindingKey.build<unknown>({ key: 'datasources.InjectorPrimaryDataSource' }),
      isOptional: false,
    });
    expect(registry.getInjectMetadata({ target: PropertyInjectedService })).toBeUndefined();
  });

  test('@inject outside a property or constructor parameter is rejected', () => {
    expect(() => {
      inject({ key: BindingKey.build<unknown>({ key: 'datasources.InjectorPrimaryDataSource' }) })(
        class Orphan {},
        undefined,
        undefined,
      );
    }).toThrow(/class properties or constructor parameters/);
  });
});
