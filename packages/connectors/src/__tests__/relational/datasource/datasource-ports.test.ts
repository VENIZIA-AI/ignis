import { BaseRelationalDataSource } from '#src/relational/core/datasources/index';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { PostgresQueryExecutor } from '#src/relational/postgres/query/executor';
import { describe, expect, test } from 'bun:test';

describe('datasource supplies both ports', () => {
  test('the neutral base does not supply a dialect or an executor', () => {
    const source = BaseRelationalDataSource.prototype;
    expect(Reflect.get(source, 'getQueryDialect')).toBeUndefined();
    expect(Reflect.get(source, 'getQueryExecutor')).toBeUndefined();
  });

  /**
   * Asserts the concrete `PostgresQueryDialect`, not its `PostgresFilterBuilder` base. The base has
   * no `transformUpdate` / `toUpdateData`, so a bare filter builder would satisfy a looser check
   * while every JSON-path update silently broke.
   */
  test('the postgres datasource supplies a PostgresQueryDialect and a PostgresQueryExecutor', async () => {
    const { PostgresDataSourceFixture } =
      await import('../fixtures/postgres-datasource.fixture.js');
    const dataSource = new PostgresDataSourceFixture();

    expect(dataSource.getQueryDialect()).toBeInstanceOf(PostgresQueryDialect);
    expect(dataSource.getQueryExecutor()).toBeInstanceOf(PostgresQueryExecutor);
  });

  test('both ports are memoized per class, not rebuilt per call', () => {
    const { PostgresDataSourceFixture } = require('../fixtures/postgres-datasource.fixture.js');
    const dataSource = new PostgresDataSourceFixture();
    expect(dataSource.getQueryDialect()).toBe(dataSource.getQueryDialect());
    expect(dataSource.getQueryExecutor()).toBe(dataSource.getQueryExecutor());
  });
});
