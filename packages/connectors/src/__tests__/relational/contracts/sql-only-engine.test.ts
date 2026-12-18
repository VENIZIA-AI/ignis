import { describe, expect, spyOn, test } from 'bun:test';
import {
  BindingKey,
  MetadataRegistry,
  repository,
  RepositoryTypes,
  RESTApplication,
} from '@venizia/ignis-kernel';
import type { IApplicationInfo } from '@venizia/ignis-kernel';
import { captureRejection } from '../fixtures/fake-engine.fixture.ts';
import type { IRelationalDataSource } from '#src/relational/core/index';
// ---- the example of docs/wiki/content/guides/core-concepts/persistent/raw-sql.md starts here ----
import { datasource, inject, service } from '@venizia/ignis-kernel';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { AbstractRelationalDataSource } from '#src/relational/core/index';
import type { IConnectorDriver } from '#src/relational/core/index';

/** The engine's own client: it takes SQL text and answers with rows. */
class GizmoClient {
  constructor(readonly opts: { url: string }) {}

  async run(opts: { statement: string }): Promise<Array<Record<string, unknown>>> {
    return [{ url: this.opts.url, statement: opts.statement }];
  }

  async close(): Promise<void> {}
}

/** The connector is yours: its methods and its results are what your services see. */
class GizmoConnector {
  constructor(private readonly client: GizmoClient) {}

  execute(opts: { statement: string }): Promise<Array<Record<string, unknown>>> {
    return this.client.run(opts);
  }
}

/** The driver builds the connector over the client, hands the client back, and ends it. */
class GizmoDriver implements IConnectorDriver<GizmoConnector, GizmoClient> {
  constructor(private readonly opts: { client: GizmoClient }) {}

  createConnector(): GizmoConnector {
    return new GizmoConnector(this.opts.client);
  }

  getClient(): GizmoClient {
    return this.opts.client;
  }

  end(): Promise<void> {
    return this.opts.client.close();
  }
}

/** The datasource names the driver and builds the client in `configure()`. */
@datasource({ driver: GizmoDriver })
class GizmoDataSource extends AbstractRelationalDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  GizmoClient,
  GizmoConnector
> {
  constructor() {
    super({ name: GizmoDataSource.name, config: { url: 'gizmo://analytics' }, schema: {} });
  }

  configure(): void {
    this.client = new GizmoClient({ url: this.settings.url });
  }
}

/** A service writes the statements. */
@service()
class RevenueService {
  constructor(@inject({ target: GizmoDataSource }) private readonly dataSource: GizmoDataSource) {}

  readDaily() {
    return this.dataSource
      .getConnector()
      .execute({ statement: 'select day, sum(total) from revenue group by day' });
  }
}
// ---- the example ends here ----

@repository({ type: RepositoryTypes.RAW, dataSource: GizmoDataSource })
class RevenueRepository {
  constructor(readonly dataSource: GizmoDataSource) {}

  readDaily() {
    return this.dataSource.getConnector().execute({ statement: 'select day from revenue' });
  }
}

@datasource({ driver: GizmoDriver, open: { on: 'first-use' } })
class FirstUseGizmoDataSource extends GizmoDataSource {}

class GizmoApplication extends RESTApplication {
  getAppInfo(): IApplicationInfo {
    return { name: 'gizmo-app', version: '0.0.0', description: '' };
  }

  preConfigure(): void {}
  postConfigure(): void {}
  staticConfigure(): void {}
  setupMiddlewares(): void {}

  stop(): Promise<void> {
    return this.closeDataSources();
  }
}

const buildApplication = (): GizmoApplication => {
  const application = new GizmoApplication({
    scope: GizmoApplication.name,
    config: { path: { base: '/', isStrict: false } },
  });
  application.init();

  return application;
};

describe('an engine that only runs SQL extends AbstractRelationalDataSource', () => {
  test('the application opens it, injects it, reads rows through its connector and closes it, with no schema discovery', async () => {
    const buildSchema = spyOn(MetadataRegistry.getInstance().datasources, 'schema');
    const application = buildApplication();
    application.dataSource(GizmoDataSource);
    application.service(RevenueService);
    await application.registerDataSources();

    const dataSource = application.get({
      key: BindingKey.build<GizmoDataSource>({ key: 'datasources.GizmoDataSource' }),
    });
    // @ts-expect-error a SQL-only datasource has no connection string, dialect or executor
    const relational: IRelationalDataSource = dataSource;
    const revenue = application.get({
      key: BindingKey.build<RevenueService>({ key: 'services.RevenueService' }),
    });
    const rows = await revenue.readDaily();
    const close = spyOn(dataSource.getClient(), 'close');

    expect(relational.name).toBe('GizmoDataSource');
    expect(rows).toEqual([
      {
        url: 'gizmo://analytics',
        statement: 'select day, sum(total) from revenue group by day',
      },
    ]);
    expect(close).not.toHaveBeenCalled();

    await application.stop();

    expect(close).toHaveBeenCalledTimes(1);
    expect(buildSchema).not.toHaveBeenCalled();
    buildSchema.mockRestore();
  });

  test('the boot refuses to open it on first use', async () => {
    const application = buildApplication();
    application.dataSource(FirstUseGizmoDataSource);

    const error = await captureRejection(() => {
      return application.registerDataSources();
    });

    expect(String(error)).toContain("open: 'first-use' is not supported");
  });

  test('without a schema, wiring the driver says so', () => {
    class NoSchemaDataSource extends AbstractRelationalDataSource<{}, {}, {}, GizmoClient> {
      configure(): void {
        this.useDriver({
          driver: new GizmoDriver({ client: new GizmoClient({ url: 'gizmo://none' }) }),
        });
      }
    }

    const dataSource = new NoSchemaDataSource({ name: NoSchemaDataSource.name, config: {} });

    expect(() => {
      return dataSource.configure();
    }).toThrow('Schema not initialized');
  });
});

describe(`a ${RepositoryTypes.RAW} repository over a SQL-only datasource`, () => {
  const readThrough = async (application: GizmoApplication) => {
    await application.registerDataSources();
    const revenue = application.get({
      key: BindingKey.build<RevenueRepository>({ key: 'repositories.RevenueRepository' }),
    });
    const rows = await revenue.readDaily();
    await application.stop();

    return { revenue, rows };
  };

  test('registered with application.repository(), it is injected and runs the connector', async () => {
    const application = buildApplication();
    application.dataSource(GizmoDataSource);
    application.repository(RevenueRepository);

    const { revenue, rows } = await readThrough(application);

    expect(revenue.dataSource).toBeInstanceOf(GizmoDataSource);
    expect(rows).toEqual([{ url: 'gizmo://analytics', statement: 'select day from revenue' }]);
  });

  test('registered through artifacts.repositories, it is injected and runs the connector', async () => {
    const application = buildApplication();
    await application.registerArtifacts({
      dataSources: [GizmoDataSource],
      repositories: [RevenueRepository],
    });

    const { revenue, rows } = await readThrough(application);

    expect(revenue.dataSource).toBeInstanceOf(GizmoDataSource);
    expect(rows).toEqual([{ url: 'gizmo://analytics', statement: 'select day from revenue' }]);
  });
});
