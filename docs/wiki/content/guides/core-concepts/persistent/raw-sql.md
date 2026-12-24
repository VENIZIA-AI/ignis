# Raw SQL Engines

An analytics engine beside your main database (ClickHouse, DuckDB, BigQuery) only runs SQL text. Extend `AbstractRelationalDataSource`: it opens, closes, and rotates your engine's client, with no query dialect or transactions to write. IGNIS ships no engine connector, so you supply the connector and driver. `@venizia/ignis-connectors/relational` still requires `drizzle-orm`, `drizzle-zod`, `hono`, and `@hono/zod-openapi` to be installed.

The example below mirrors the test contract in [`sql-only-engine.test.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/connectors/src/__tests__/relational/contracts/sql-only-engine.test.ts).

```typescript
import type { IConnectorDriver } from '@venizia/ignis-connectors/relational';
import { AbstractRelationalDataSource } from '@venizia/ignis-connectors/relational';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { datasource, inject, service } from '@venizia/ignis-kernel';

class GizmoClient {
  constructor(readonly opts: { url: string }) {}

  async run(opts: { statement: string }): Promise<Array<Record<string, unknown>>> {
    return [{ url: this.opts.url, statement: opts.statement }];
  }

  async close(): Promise<void> {}
}

class GizmoConnector {
  constructor(private readonly client: GizmoClient) {}

  execute(opts: { statement: string }): Promise<Array<Record<string, unknown>>> {
    return this.client.run(opts);
  }
}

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

Register the datasource and service [like any other](../application/bootstrapping). Bind query values through your engine's client, never by joining strings.

- **Schema:** Pass `schema: {}`. Nothing is discovered, and omitting it breaks driver wiring.
- **Lifecycle:** `close()` ends the engine once through the driver. Secret rotation opens a new client, swaps the connector, and drains the old client; on failure, the old client stays live and `this.settings` is restored.
- **Transactions:** `getCapabilities()` returns `{ transactions: false }`, and `beginTransaction()` rejects with `NotSupported`.
- **Opening:** The engine opens at startup. `open: { on: 'first-use' }` is refused at boot.
- **Full SQL engines:** If the engine has a connection string, dialect, executor, and transactions, extend `BaseRelationalDataSource` instead. See [Connectors](/references/base/connectors).

You can also wrap these queries in a `RepositoryTypes.RAW` repository; see [a RAW repository](/references/base/repositories/#run-the-datasource-s-own-queries).
