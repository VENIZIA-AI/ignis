---
title: Testing Strategies
description: Structure Bun test suites for IGNIS services, repositories, and controllers, and stub transactions with TransactionDouble.
difficulty: intermediate
---

# Testing Strategies

Running bare `bun test` in a package directory picks up stray test files, skips your preload, and inherits whatever `NODE_ENV` happens to sit in your shell. A reliable IGNIS test suite pins one script in `package.json`, keeps unit tests fast with narrow ports and `TransactionDouble`, and hits a real database only when testing SQL or HTTP wiring.

Think of the layers like airport security: unit tests with narrow ports are the fast-track lane for business rules, while repository and E2E tests against Postgres or PGlite are the full scan for constraints and routes.

## Pin one test command in package.json

Put every test file under `src/__tests__/<topic>/`, use `test()` from `bun:test`, and run the suite only through `bun run test`:

```json
{
  "scripts": {
    "test": "NODE_ENV=test bun test ./src/__tests__ --env-file=.env.test --preload ./src/__tests__/preload.ts"
  }
}
```

| Flag | Default | Why it matters |
|---|---|---|
| `NODE_ENV=test` | shell `NODE_ENV` | Error sanitization, logger colors, and env resolution key off it; `test` is treated as production (sanitized) |
| `./src/__tests__` | whole directory tree | Prevents Bun from collecting tests inside `dist/` or vendored folders |
| `--env-file=.env.test` | none | Loads isolated test variables instead of your local `.env` |
| `--preload ./src/__tests__/preload.ts` | none | Runs `reflect-metadata`, logger setup, or `ExecutionTestHarness.install()` before the first import |
| `--parallel` | off | Runs files across worker processes; use only when tests share no module-level state |

> [!WARNING] mock.module and duplicate model registration in Bun 1.5
> In Bun 1.5, a suite that calls `mock.module` needs `--isolate=modules --parallel` (or `--isolate`, which is slower). Otherwise Bun undoes the mock after a file and re-evaluates importing modules, re-registering `@model` classes and throwing `The name 'X' is held by X`. Under module isolation, set any env variable or timezone inside the test file or preload rather than relying on another file.

## Unit test services with narrow ports

Type a service dependency as the narrow port of methods it actually calls so tests pass a plain `bun:test` mock object with no type casts:

```typescript
// src/__tests__/users/user.service.test.ts
import { beforeEach, describe, expect, mock, test, type Mock } from 'bun:test';
import type { IUserRepository } from '#src/repositories';
import { UserService } from '#src/services';

export type TUserRepositoryPort = Pick<
  IUserRepository,
  'findById' | 'findOne' | 'create' | 'updateById'
>;

type TUserRepositoryDouble = {
  [K in keyof TUserRepositoryPort]: Mock<TUserRepositoryPort[K]>;
};

describe('UserService', () => {
  let service: UserService;
  let mockRepository: TUserRepositoryDouble;

  beforeEach(() => {
    mockRepository = {
      findById: mock(async () => {
        return null;
      }),
      findOne: mock(async () => {
        return null;
      }),
      create: mock(async (opts) => {
        return { count: 1, data: { id: 'user-1', ...opts.data } };
      }),
      updateById: mock(async (opts) => {
        return { count: 1, data: { id: opts.id, ...opts.data } };
      }),
    };

    service = new UserService(mockRepository);
  });

  test('creates a user when email is unused', async () => {
    const created = await service.createUser({
      email: 'alice@example.com',
      name: 'Alice',
    });

    expect(created).toMatchObject({ id: 'user-1', email: 'alice@example.com' });
    expect(mockRepository.create).toHaveBeenCalledTimes(1);
  });

  test('throws when email already exists', async () => {
    mockRepository.findOne = mock(async () => {
      return { id: 'existing', email: 'alice@example.com', name: 'Alice' };
    });

    await expect(
      service.createUser({ email: 'alice@example.com', name: 'Alice' }),
    ).rejects.toThrow();
  });
});
```

## Transaction doubles

Testing `runInTransaction` against a real datasource means starting Postgres or SQLite for every unit test. `@venizia/ignis/testing` provides `PostgresTransactionDouble` and `SqliteTransactionDouble` to stub the transaction handle and assert commits, rollbacks, and event ordering.

```typescript
// src/__tests__/orders/order.transaction.test.ts
import { describe, expect, spyOn, test } from 'bun:test';
import { getError } from '@venizia/ignis-helpers';
import {
  PostgresTransactionDouble,
  TransactionDoubleEvents,
  TransactionStates,
} from '@venizia/ignis/testing';

describe('orderRepository.runInTransaction', () => {
  test('commits when execute succeeds', async () => {
    const double = new PostgresTransactionDouble();
    spyOn(orderRepository, 'beginTransaction').mockResolvedValue(double);

    await orderRepository.runInTransaction({
      execute: async () => {
        return 'ok';
      },
    });

    expect(double.commitCount).toBe(1);
    expect(double.rollbackCount).toBe(0);
    expect(double.state).toBe(TransactionStates.COMMITTED);
  });

  test('rolls back when execute throws', async () => {
    const double = new PostgresTransactionDouble();
    spyOn(orderRepository, 'beginTransaction').mockResolvedValue(double);

    await expect(
      orderRepository.runInTransaction({
        execute: async () => {
          throw getError({ message: 'boom' });
        },
      }),
    ).rejects.toThrow('boom');

    expect(double.rollbackCount).toBe(1);
    expect(double.state).toBe(TransactionStates.ROLLED_BACK);
    expect(double.events).toContain(TransactionDoubleEvents.ROLLBACK);
  });
});
```

Key options and behaviors of `PostgresTransactionDouble` and `SqliteTransactionDouble`:

| Option | Default | Behavior |
|---|---|---|
| `connector` | unset (typed `never`) | Returned by `double.connector`; omitting it throws `[TransactionDouble] connector is not available - stub the repository method that reached the database` |
| `commitError` | unset | Thrown on the first `commit()`, transitioning the handle to `FAILED` |
| `rollbackError` | unset | Thrown on the first `rollback()`, transitioning the handle to `FAILED` |
| `onCommit` | unset | Awaited when `commit()` reaches the end statement (after `commitCount` increments, before `commitError`); throwing fails the end and replaces `commitError` |
| `onRollback` | unset | Awaited when `rollback()` reaches the end statement (same ordering as `onCommit`) |
| `isolationLevel` (Postgres) | `IsolationLevels.READ_COMMITTED` | Matches the real Postgres `BEGIN` default |
| `beginMode` (SQLite) | `SqliteBeginModes.IMMEDIATE` | Matches the real SQLite `BEGIN` default |

A hook reads `double.state` as settled (`COMMITTED` or `ROLLED_BACK`, then `FAILED` if it throws). A refused second end (such as `rollback()` after a failed commit) does not invoke hooks or push to `double.events`. PGlite uses the Postgres connector type, so `PostgresTransactionDouble` is the double for PGlite as well.

To supply a narrow connector stub without casting, type the double explicitly:

```typescript
import { mock } from 'bun:test';
import { PostgresTransactionDouble } from '@venizia/ignis/testing';

type TExecuteConnector = {
  execute(sql: string): Promise<{ rows: unknown[] }>;
};

const events: string[] = [];
const connector: TExecuteConnector = {
  execute: mock(async (_sql: string) => {
    return { rows: [] };
  }),
};

const double = new PostgresTransactionDouble<TExecuteConnector>({
  connector,
  onCommit: () => {
    events.push('committed');
  },
  onRollback: () => {
    events.push('rolled back');
  },
});
```

When a service calls `repository.runInTransaction` on a hand-made repository double, attach the real transaction lifecycle with `RepositoryDouble.withTransactions`:

```typescript
import { DefaultCRUDRepository } from '@venizia/ignis';
import { PostgresTransactionDouble, RepositoryDouble } from '@venizia/ignis/testing';

const transaction = new PostgresTransactionDouble();
const repoWithTx = RepositoryDouble.withTransactions({
  repository: mockRepository,
  transaction,
  source: DefaultCRUDRepository,
});
```

`RepositoryDouble.withTransactions` overwrites `runInTransaction`, `beginTransaction`, and `logger` on the passed object and records `TransactionDoubleEvents.BEGIN` when the double opens a transaction. Always create a fresh `TransactionDouble` per test - an ended handle stays ended.

> [!WARNING] A double proves control flow, not SQL atomicity
> `TransactionDouble` verifies which branch committed or rolled back, not whether two SQL statements actually ran inside one database transaction or whether a constraint fired at commit. Run those checks against a real engine - [PGlite](/guides/core-concepts/persistent/pglite) runs in-process for fast tests.

## Integration test repositories and E2E routes

Test repositories against a real test database (or in-process PGlite). Read connection settings through `AppEnvs.getRequired('APP_ENV_...')`, keep `limit` on every `find` call, and delete **only the rows your test created** rather than truncating whole tables:

```typescript
// src/__tests__/users/user.repository.test.ts
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { PostgresDataSource } from '#src/datasources';
import { User } from '#src/models';
import { UserRepository } from '#src/repositories';
import { ExecutionTestHarness } from '@venizia/ignis/testing';

describe('UserRepository', () => {
  let dataSource: PostgresDataSource;
  let repository: UserRepository;
  const createdIds: string[] = [];

  beforeAll(async () => {
    // Required when testing repositories or models with access rules outside BaseApplication.
    ExecutionTestHarness.install();
    dataSource = new PostgresDataSource();
    await dataSource.configure();
    repository = new UserRepository(dataSource, { entityClass: User });
  });

  afterEach(async () => {
    for (const id of createdIds.splice(0)) {
      await repository.deleteById({ id });
    }
  });

  afterAll(async () => {
    await dataSource.close();
  });

  test('creates and filters active users', async () => {
    const created = await repository.create({
      data: { email: `alice-${crypto.randomUUID()}@example.com`, name: 'Alice', status: 'ACTIVE' },
    });
    expect(created.data).toBeDefined();

    if (!created.data) {
      return;
    }

    createdIds.push(created.data.id);

    const found = await repository.find({
      filter: { where: { id: created.data.id, status: 'ACTIVE' }, limit: 10 },
    });

    expect(found).toHaveLength(1);
    expect(found[0]?.name).toBe('Alice');
  });
});
```

For full HTTP request/response tests, boot your `Application` with `init()` and `start()`, call routes through Hono's `testClient(app.getServer())`, and always call `await app.stop()` in `afterAll`:

```typescript
// src/__tests__/users/user.controller.test.ts
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Application, appConfigs } from '#src/application';
import { testClient } from 'hono/testing';

describe('UserController E2E', () => {
  let app: Application;

  beforeAll(async () => {
    app = new Application({ scope: 'UserControllerE2E', config: appConfigs });
    app.init();
    await app.start();
  });

  afterAll(async () => {
    await app.stop();
  });

  test('returns 422 with details.cause for invalid input', async () => {
    const client = testClient(app.getServer());
    const response = await client.api.users.$post({
      json: { email: 'not-an-email', name: 'Test' },
    });

    expect(response.status).toBe(422);
    const body = await response.json();
    expect(body.normalized.code).toBeDefined();
    expect(body.details.cause[0].path).toBe('email');
  });
});
```

To check that your DI graph and artifacts wire cleanly without opening external connections, use `ApplicationBootAssertion.assert` from `@venizia/ignis/testing` (by default it skips datasource `configure()`, so no database connection is opened unless listed in `keepDataSources`).

## See also

- [Transactions](/guides/core-concepts/persistent/transactions#runintransaction)
- [PGlite](/guides/core-concepts/persistent/pglite)
- [Error Handling](./error-handling)
