import { AbstractDataSource } from '@/base/datasources';
import { BaseComponent } from '@/base/components';
import { BaseConfiguration } from '@/base/configurations';
import type { IComponentMixin, IConfigurationMixin, IRepositoryMixin } from '@/base/mixins';
import type { TMixinOpts } from '@/metadata';
import type { TValueOrPromise } from '@venizia/ignis-helpers/common';
import { describe, expect, test } from 'bun:test';

/**
 * Type cases, checked by `bun check` (the runtime test below only keeps the file in the suite). The
 * first case is the one ARDOR hit: an inline `options` literal holding a class instance of a type
 * narrower than the declared field.
 */
interface ISource {
  read(): string;
}

class JsonSource implements ISource {
  constructor(public readonly url: string) {}

  read() {
    return this.url;
  }

  invalidate() {}
}

interface IFooOptions {
  source: ISource;
  flag?: boolean;
}

class FooComponent extends BaseComponent<IFooOptions> {
  constructor() {
    super({ scope: FooComponent.name });
  }

  binding(): TValueOrPromise<void> {}
}

class FooConfiguration extends BaseConfiguration<{ a: string }> {}

class FooDataSource extends AbstractDataSource<
  { url: string },
  Record<string, unknown>,
  { pool: number }
> {
  async configure(_opts?: { pool: number }): Promise<void> {}
}

class NarrowConfiguration extends BaseConfiguration<IFooOptions> {}

class NarrowDataSource extends AbstractDataSource<{}, Record<string, unknown>, IFooOptions> {
  async configure(_opts?: IFooOptions): Promise<void> {}
}

declare const components: IComponentMixin;
declare const configurations: IConfigurationMixin;
declare const dataSources: IRepositoryMixin;

const typeCases = () => {
  components.component(FooComponent, { options: { source: new JsonSource('/x') } });
  components.component(FooComponent, { options: { source: new JsonSource('/x'), flag: true } });
  components.component(FooComponent);
  components.component<FooComponent, IFooOptions>(FooComponent, {
    options: { source: new JsonSource('/x') },
  });

  // @ts-expect-error a field the options do not have
  components.component(FooComponent, { options: { source: new JsonSource('/x'), wrong: 1 } });

  // @ts-expect-error a required field is missing
  components.component(FooComponent, { options: { flag: true } });

  configurations.configuration(FooConfiguration, { options: { a: 'x' } });
  configurations.configuration(FooConfiguration);
  configurations.configuration(NarrowConfiguration, { options: { source: new JsonSource('/x') } });

  dataSources.dataSource(FooDataSource);
  dataSources.dataSource(FooDataSource, { options: { pool: 1 } });
  dataSources.dataSource(NarrowDataSource, { options: { source: new JsonSource('/x') } });

  // @ts-expect-error a field the options do not have
  dataSources.dataSource(FooDataSource, { options: { pool: 1, wrong: 1 } });

  // @ts-expect-error a required field is missing
  dataSources.dataSource(FooDataSource, { options: {} });
};

const opts: TMixinOpts = { allowOverride: false };

describe('options typing of component(), configuration() and dataSource()', () => {
  test('TMixinOpts is the registration options type and the type cases compile', () => {
    expect(typeof typeCases).toBe('function');
    expect(opts.allowOverride).toBe(false);
  });
});
