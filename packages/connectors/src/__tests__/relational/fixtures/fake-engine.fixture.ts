import { AbstractRelationalDataSource } from '#src/relational/core/datasources/index';
import type { IConnectorDriver } from '#src/relational/core/drivers/index';
import type { TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { datasource } from '@venizia/ignis-kernel';

/**
 * A made-up analytics engine, the shape a ClickHouse or DuckDB adapter has: a client that runs SQL
 * text and a connector that turns a statement into that call. Nothing here is a real engine.
 */
export class FakeClient {
  readonly statements: string[] = [];
  ended = false;

  constructor(readonly settings: { host: string; token?: string }) {}

  async run(statement: string): Promise<Array<Record<string, unknown>>> {
    this.statements.push(statement);

    return [{ host: this.settings.host, statement }];
  }

  async end(): Promise<void> {
    this.ended = true;
  }
}

/** The extra method proves a caller sees the connector's own type. */
export class FakeConnector {
  constructor(private readonly client: FakeClient) {}

  async execute(statement: string): Promise<{ rows: Array<Record<string, unknown>> }> {
    const result = await this.client.run(statement);

    return { rows: result };
  }

  hostName(): string {
    return this.client.settings.host;
  }
}

export class FakeDriver implements IConnectorDriver<FakeConnector, FakeClient> {
  readonly client: FakeClient;

  constructor(opts: { client: FakeClient }) {
    this.client = opts.client;
  }

  createConnector(_opts: { schema: TAnyDataSourceSchema }): FakeConnector {
    return new FakeConnector(this.client);
  }

  getClient(): FakeClient {
    return this.client;
  }

  async end(): Promise<void> {
    await this.client.end();
  }
}

export interface IFakeSettings {
  host: string;
  token?: string;
}

export abstract class FakeEngineDataSource extends AbstractRelationalDataSource<
  IFakeSettings,
  TAnyDataSourceSchema,
  {},
  FakeClient,
  FakeConnector
> {
  readonly builds: FakeClient[] = [];
  failNextConfigure = false;

  configure(): void {
    const client = new FakeClient({ ...this.getSettings() });
    this.builds.push(client);
    this.client = client;

    if (this.failNextConfigure) {
      throw new Error('bad rotated token');
    }
  }
}

@datasource({ driver: FakeDriver })
export class FakeDataSource extends FakeEngineDataSource {
  constructor() {
    super({
      name: 'fake-engine',
      config: { host: 'analytics.local', token: 'old' },
      schema: {},
    });
  }
}

/** bun's `expect().rejects` is not typed as a Thenable, so a rejection is captured explicitly. */
export const captureRejection = async (task: () => Promise<unknown>): Promise<unknown> => {
  try {
    await task();
  } catch (error) {
    return error;
  }

  return undefined;
};
