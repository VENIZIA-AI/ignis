import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import { PostgresQueryDialect } from '#src/relational/postgres/query/dialect';
import { PersistableRepository } from '#src/relational/postgres/repositories/index';
import type { TRepositoryLogOptions } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';
import { pgTable, serial, varchar } from 'drizzle-orm/pg-core';
import { buildFakeConnector } from './fake-connector.ts';
import { StubDataSource } from './stub-data-source.ts';

const table = pgTable('log_toggle_fixture', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }),
});

class LogToggleFixtureEntity extends BasePostgresEntity {
  static override schema = table;
}

const buildRepository = () => {
  const connector = buildFakeConnector({ result: { rows: [], rowCount: 1 } });
  const dataSource = new StubDataSource({
    connector: () => {
      return connector;
    },
    dialect: new PostgresQueryDialect(),
  });

  return new PersistableRepository(dataSource, { entityClass: LogToggleFixtureEntity });
};

const where = { id: 1 };

const writes = (log: TRepositoryLogOptions | undefined) => {
  const repository = buildRepository();
  const options = { shouldReturn: false, log } as const;

  return [
    [
      'create',
      () => {
        return repository.create({ data: { name: 'x' }, options });
      },
    ],
    [
      'upsert',
      () => {
        return repository.upsert({ data: { id: 1, name: 'x' }, options });
      },
    ],
    [
      'updateBy',
      () => {
        return repository.updateBy({ data: { name: 'x' }, where, options });
      },
    ],
    [
      'deleteBy',
      () => {
        return repository.deleteBy({ where, options });
      },
    ],
  ] as const;
};

describe('PersistableRepository - the log toggle', () => {
  test('every write refuses a use that is not a boolean', async () => {
    const refusedWrites = writes(JSON.parse('{"use":"false"}'));

    for (const [verb, write] of refusedWrites) {
      const [outcome] = await Promise.allSettled([write()]);

      expect({ verb, outcome }).toMatchObject({
        verb,
        outcome: {
          status: 'rejected',
          reason: {
            statusCode: 500,
            message: expect.stringMatching(
              /option: \[PersistableRepository\]\[_(create|upsert|update|delete)\] options\.log \|/,
            ),
          },
        },
      });
    }
  });

  test('an absent log, and one that is off, write as before', async () => {
    for (const log of [undefined, { use: false }]) {
      const repository = buildRepository();
      const result = await repository.updateBy({
        data: { name: 'x' },
        where,
        options: { shouldReturn: false, log },
      });

      expect(result).toEqual({ count: 1, data: null });
    }
  });
});
