import { BaseRelationalDataSource } from '#src/relational/core/datasources/index';
import type { TRelationalTransactionOptions } from '#src/relational/core/datasources/index';
import type { IRelationalConnection, IRelationalDriver } from '#src/relational/core/drivers/index';
import type {
  IRelationalQueryDialect,
  IRelationalQueryExecutor,
} from '#src/relational/core/query/common/index';
import { getError } from '@venizia/ignis-helpers/core';
import { datasource, type TAnyDataSourceSchema } from '@venizia/ignis-kernel';
import { describe, expect, test } from 'bun:test';

/**
 * PGlite and libsql both shut down with `close()` and
 * have NO `end()` - the verb a pg.Pool leads with.
 */
class CloseOnlyClient {
  closed = false;

  constructor(readonly config: Record<string, unknown>) {}

  close(): void {
    this.closed = true;
  }
}

class CloseOnlyDriver implements IRelationalDriver<unknown, CloseOnlyClient> {
  private readonly client: CloseOnlyClient;

  constructor(opts: { client: CloseOnlyClient }) {
    this.client = opts.client;
  }

  createConnector(): unknown {
    return {};
  }

  acquire(): Promise<IRelationalConnection<unknown>> {
    throw getError({ message: '[CloseOnlyDriver] acquire is not exercised by this fixture' });
  }

  getClient(): CloseOnlyClient {
    return this.client;
  }

  async end(): Promise<void> {
    // The datasource drains the raw client, not the
    // driver - leaving this inert keeps the two apart.
  }
}

/**
 * Fails where `onSecretRotated()` wires the rebuilt
 * driver, so the newly built client must be drained.
 */
class WiringFailureDriver extends CloseOnlyDriver {
  override createConnector(): unknown {
    throw getError({ message: 'driver wiring blew up' });
  }
}

abstract class CloseOnlyDataSourceFixture extends BaseRelationalDataSource<
  { user?: string; password?: string },
  TAnyDataSourceSchema,
  {},
  CloseOnlyClient,
  unknown
> {
  readonly builds: Array<CloseOnlyClient> = [];
  failNextConfigure = false;
  leaveClientNext = false;

  configure(): void {
    if (this.leaveClientNext) {
      return;
    }

    const client = new CloseOnlyClient({ ...this.getSettings() });
    this.builds.push(client);
    this.client = client;

    if (this.failNextConfigure) {
      throw getError({ message: 'bad rotated creds' });
    }
  }

  getConnectionString(): string {
    return 'file:fixture.db';
  }

  protected override buildBeginStatement(_opts?: TRelationalTransactionOptions): string {
    return 'BEGIN';
  }

  override getQueryDialect(): IRelationalQueryDialect {
    throw getError({ message: '[CloseOnlyDataSourceFixture] dialect is not exercised' });
  }

  override getQueryExecutor(): IRelationalQueryExecutor<unknown> {
    throw getError({ message: '[CloseOnlyDataSourceFixture] executor is not exercised' });
  }
}

@datasource({ driver: CloseOnlyDriver, autoDiscovery: false })
class RotatingCloseOnlyDataSource extends CloseOnlyDataSourceFixture {
  constructor() {
    super({
      name: 'rotating-close-only',
      config: { user: 'old', password: 'old-pass' },
      schema: {},
    });
  }
}

@datasource({ driver: WiringFailureDriver, autoDiscovery: false })
class WiringFailureDataSource extends CloseOnlyDataSourceFixture {
  constructor() {
    super({
      name: 'wiring-failure-close-only',
      config: { user: 'old', password: 'old-pass' },
      schema: {},
    });
  }
}

describe('Relational onSecretRotated - draining a client that has no end()', () => {
  test('drains the old client after a successful rotation', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    dataSource.configure();

    // Wires the driver, so the drain reads the client through it exactly as a live datasource does.
    dataSource.getConnector();
    const oldClient = dataSource.builds[0];

    await dataSource.onSecretRotated({
      key: 'datasources.sqlite',
      secret: { username: 'v-new', password: 'v-new-pass' },
    });

    const newClient = dataSource.builds[1];
    expect(newClient?.config).toMatchObject({ user: 'v-new', password: 'v-new-pass' });
    expect(oldClient.closed).toBe(true);
    expect(newClient.closed).toBe(false);
    expect(dataSource.getClient()).toBe(newClient);
  });

  test('repeated rotations leave no live client behind', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    dataSource.configure();
    dataSource.getConnector();

    const rounds = [1, 2, 3];

    for (const round of rounds) {
      await dataSource.onSecretRotated({
        key: 'datasources.sqlite',
        secret: { username: `v-${round}`, password: `pass-${round}` },
      });
    }

    const live = dataSource.builds.filter((client) => {
      return !client.closed;
    });
    expect(live).toEqual([dataSource.getClient()]);
  });

  /** The failure of a rotation whose `configure()` leaves `this.client` as it was. */
  const rotateWithoutNewClient = async (dataSource: RotatingCloseOnlyDataSource) => {
    dataSource.leaveClientNext = true;

    try {
      await dataSource.onSecretRotated({
        key: 'datasources.sqlite',
        secret: { username: 'v-new', password: 'v-new-pass' },
      });
    } catch (error) {
      return String(error);
    }

    return 'rotated';
  };

  test('refuses a rotation whose configure() keeps the old client, and keeps it open', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    dataSource.configure();
    dataSource.getConnector();
    const oldClient = dataSource.builds[0];

    const result = await rotateWithoutNewClient(dataSource);
    expect(result).toContain('assigned no new client');
    expect(oldClient?.closed).toBe(false);
    expect(dataSource.getClient()).toBe(oldClient);
  });

  test('refuses a rotation whose configure() assigns no client at all', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    const client = new CloseOnlyClient({});
    dataSource['useDriver']({ driver: new CloseOnlyDriver({ client }) });

    const result2 = await rotateWithoutNewClient(dataSource);
    expect(result2).toContain('assigned no new client');
    expect(client.closed).toBe(false);
  });

  test('closes a datasource whose connector was assigned by hand, draining the client', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    dataSource.configure();
    Reflect.set(dataSource, 'connector', {});

    await dataSource.close();

    expect(dataSource.builds[0]?.closed).toBe(true);
  });

  test('refuses to resolve a driver when the connector was assigned by hand', () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    Reflect.set(dataSource, 'connector', {});

    expect(() => {
      return dataSource['resolveDriver']();
    }).toThrow(/\[resolveDriver\] No driver/);
  });

  test('drains the half-built client when configure() throws mid-rotation', async () => {
    const dataSource = new RotatingCloseOnlyDataSource();
    dataSource.configure();
    dataSource.getConnector();
    const oldClient = dataSource.builds[0];

    dataSource.failNextConfigure = true;

    let failure: unknown;

    try {
      await dataSource.onSecretRotated({
        key: 'datasources.sqlite',
        secret: { username: 'v-new', password: 'v-new-pass' },
      });
    } catch (error) {
      failure = error;
    }

    expect(failure instanceof Error ? failure.message : '').toContain('bad rotated creds');
    expect(dataSource.builds[1]?.closed).toBe(true);
    expect(oldClient.closed).toBe(false);
    expect(dataSource.getClient()).toBe(oldClient);
  });

  test('drains the rebuilt client when the driver fails to wire', async () => {
    const dataSource = new WiringFailureDataSource();
    dataSource.configure();
    const oldClient = dataSource.builds[0];

    let failure: unknown;

    try {
      await dataSource.onSecretRotated({
        key: 'datasources.sqlite',
        secret: { username: 'v-new', password: 'v-new-pass' },
      });
    } catch (error) {
      failure = error;
    }

    expect(failure instanceof Error ? failure.message : '').toContain('driver wiring blew up');
    expect(dataSource.builds[1]?.closed).toBe(true);
    expect(oldClient.closed).toBe(false);
  });
});
