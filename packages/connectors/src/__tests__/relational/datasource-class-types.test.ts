import { describe, expect, test } from 'bun:test';
import { pgTable, text } from 'drizzle-orm/pg-core';
import { BindingKeys, datasource, model, repository, RestApplication } from '@venizia/ignis-kernel';
import type { IApplicationInfo, TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { getError } from '@venizia/ignis-helpers/core';
import type { IRelationalConnection, IRelationalDriver } from '@/relational/core';
import { BasePostgresDataSource, DefaultCRUDRepository, ModelFactory } from '@/relational/postgres';
import type { FakeConnector, IFakeSettings } from './fixtures/fake-engine.fixture';
import { FakeClient, FakeDriver } from './fixtures/fake-engine.fixture';

/** A hand-made driver with no connection to lend: a transaction on it is refused. */
class NoTransactionDriver
  extends FakeDriver
  implements IRelationalDriver<FakeConnector, FakeClient>
{
  acquire(): Promise<IRelationalConnection<FakeConnector>> {
    throw getError({ message: '[NoTransactionDriver] This engine has no transactions' });
  }
}

@datasource({ driver: NoTransactionDriver, when: () => true })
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

  wire(opts: { driver: FakeDriver }): void {
    // @ts-expect-error a relational datasource refuses a driver with no acquire()
    this.useDriver(opts);
  }
}

const lineTable = pgTable('CustomDriverLine', { id: text('id').primaryKey() });

@model()
class CustomDriverLine extends ModelFactory.defineEntity({ table: lineTable }) {}

@repository({ model: CustomDriverLine, dataSource: CustomDriverDataSource })
class LineRepository extends DefaultCRUDRepository<typeof lineTable> {}

class CustomDriverApplication extends RestApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'custom-driver-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}
}

describe('a Postgres datasource with a hand-made driver', () => {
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
      key: BindingKeys.build<LineRepository>({ key: 'repositories.LineRepository' }),
    });
    const dataSource = application.get({
      key: BindingKeys.build<CustomDriverDataSource>({ key: 'datasources.CustomDriverDataSource' }),
    });
    const client: FakeClient = dataSource.getClient();
    const result: unknown = await lines.connector.execute('select 1');

    expect(result).toEqual({ rows: [{ host: 'custom.local', statement: 'select 1' }] });
    expect(client.statements).toEqual(['select 1']);
    await dataSource.close();
    expect(client.ended).toBe(true);
  });
});
