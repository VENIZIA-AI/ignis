import { BaseRelationalDataSource } from '#src/relational/core/datasources/index';
import type { TRelationalTransactionOptions } from '#src/relational/core/datasources/index';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { PostgresQueryExecutor } from '#src/relational/postgres/query/executor';

/** Never connected: hands a repository the Postgres dialect and executor and the connector a test stubbed. */
export class StubDataSource extends BaseRelationalDataSource {
  private readonly stubbedConnector: unknown;

  constructor(opts: { connector: unknown }) {
    super({ name: 'stub-datasource', config: {} });

    this.stubbedConnector = opts.connector;
  }

  configure(): void {
    // Never touches a real backend.
  }

  getConnectionString(): string {
    return 'stub://memory';
  }

  protected override buildBeginStatement(_opts?: TRelationalTransactionOptions): string {
    return 'BEGIN';
  }

  override getQueryDialect(): IRelationalQueryDialect {
    return new PostgresQueryDialect();
  }

  override getQueryExecutor(): IRelationalQueryExecutor<unknown> {
    return new PostgresQueryExecutor();
  }

  override getConnector(): unknown {
    return this.stubbedConnector;
  }
}
