import {
  BasePostgresDataSource,
  DefaultCRUDRepository,
  ModelFactory,
} from '#src/relational/postgres/index';
import { BindingKey, datasource, model, repository, RESTApplication } from '@venizia/ignis-kernel';
import type { IApplicationInfo, TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { pgTable, text } from 'drizzle-orm/pg-core';
import type { IFakeSettings } from '../fixtures/fake-engine.fixture.ts';
import { FakeClient, FakeDriver } from '../fixtures/fake-engine.fixture.ts';
import { StubDataSource } from '../fixtures/stub-datasource.fixture.ts';

@datasource({
  driver: FakeDriver,
  when: () => {
    return true;
  },
})
class CustomDriverDataSource extends BasePostgresDataSource<
  IFakeSettings,
  TAnyDataSourceSchema,
  {},
  FakeClient
> {
  constructor() {
    super({ name: CustomDriverDataSource.name, config: { host: 'custom.local' } });
  }

  configure(): void {
    this.client = new FakeClient(this.settings);
  }

  getConnectionString(): string {
    return '';
  }
}

const lineTable = pgTable('CustomDriverLine', { id: text('id').primaryKey() });

@model()
class CustomDriverLine extends ModelFactory.defineEntity({ table: lineTable }) {}

@repository({ model: CustomDriverLine, dataSource: CustomDriverDataSource })
class LineRepository extends DefaultCRUDRepository<typeof lineTable> {}

class CustomDriverApplication extends RESTApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'custom-driver-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

describe('a relational datasource and a hand-made driver', () => {
  test('a driver named with `when` serves repository.connector.execute(string) over the client configure() made', async () => {
    const application = new CustomDriverApplication({
      scope: CustomDriverApplication.name,
      config: { path: { base: '/', isStrict: false } },
    });
    application.init();
    await application.registerArtifacts({
      dataSources: [CustomDriverDataSource],
      repositories: [LineRepository],
    });
    await application.registerDataSources();

    const lines = application.get({
      key: BindingKey.build<LineRepository>({ key: 'repositories.LineRepository' }),
    });
    const dataSource = application.get({
      key: BindingKey.build<CustomDriverDataSource>({ key: 'datasources.CustomDriverDataSource' }),
    });
    const client: FakeClient = dataSource.getClient();
    const result: unknown = await lines.connector.execute('select 1');

    expect(result).toEqual({ rows: [{ host: 'custom.local', statement: 'select 1' }] });
    expect(client.statements).toEqual(['select 1']);
    await dataSource.close();
    expect(client.ended).toBe(true);
  });

  test('a relational datasource refuses, in its types, a driver with no acquire()', () => {
    class DirectDataSource extends StubDataSource {
      wire(opts: { driver: FakeDriver }): void {
        // @ts-expect-error acquire() is all the driver lacks: this datasource's connector is unknown
        this.useDriver(opts);
      }
    }

    expect(new DirectDataSource({ connector: {} }).getCapabilities()).toEqual({
      transactions: true,
    });
  });
});
