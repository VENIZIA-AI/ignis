# Raw SQL Engines

An analytics engine beside your main database (ClickHouse, DuckDB, BigQuery) only runs SQL text. Extend `AbstractRelationalDataSource`: it opens, closes and rotates your engine's client, and has no query dialect and no transactions to write. IGNIS ships no engine connector, so you write the connector and the driver. `@venizia/ignis-connectors/relational` needs `drizzle-orm`, `drizzle-zod`, `hono` and `@hono/zod-openapi` installed, even when the engine uses none of them.

The engine below is made up. Replace its client and connector with yours. This code runs in the test suite, in [`sql-only-engine.test.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/__tests__/relational/contracts/sql-only-engine.test.ts).

```typescript
import { datasource, inject, service } from '@venizia/ignis-kernel';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { AbstractRelationalDataSource } from '@venizia/ignis-connectors/relational';
import type { IConnectorDriver } from '@venizia/ignis-connectors/relational';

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
```

Register the datasource and the service [like any other](../application/bootstrapping). The example has no values to bind. When yours does, pass them through your engine's client, never by joining strings.

- **Schema.** Pass `schema: {}`. Nothing is discovered, and without a schema the driver cannot be wired.
- **Lifecycle.** `close()` ends the engine once, through the driver. A secret rotation opens a new client, swaps the connector and drains the old client. If that fails, the old client keeps serving and the settings are restored.
- **Transactions.** `getCapabilities()` returns `{ transactions: false }`, and `beginTransaction()` rejects with NotSupported.
- **Opening.** The engine opens when the application starts. `open: { on: 'first-use' }` is refused at boot.
- **A full SQL engine** has a connection string, a query dialect, an executor and transactions. It extends `BaseRelationalDataSource` instead. See [Connectors](/references/base/connectors).

A repository of type `RepositoryTypes.RAW` can hold those queries too; see [a RAW repository](/references/base/repositories/#run-the-datasource-s-own-queries).
