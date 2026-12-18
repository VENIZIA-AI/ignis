import { RedisConnection, type TRedisClient } from '#src/modules/redis/index';
import { DurationUnits } from '#src/common/constants/duration';
import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';

class FakeRedisClient extends EventEmitter {
  status = 'wait';
  connectCallCount = 0;

  connect(): Promise<void> {
    this.connectCallCount++;

    return Promise.resolve();
  }
}

const isRedisClient = (value: unknown): value is TRedisClient => {
  return value instanceof EventEmitter && 'status' in value && 'connect' in value;
};

const asRedisClient = (client: FakeRedisClient): TRedisClient => {
  if (!isRedisClient(client)) {
    throw new Error('[asRedisClient] The fake is not shaped like a redis client');
  }

  return client;
};

describe('waitForRedisReady', () => {
  test('rejects instead of hanging when the client never reaches ready', async () => {
    const client = new FakeRedisClient();

    let caught: unknown;

    try {
      await RedisConnection.waitForReady({
        client: asRedisClient(client),
        timeout: { value: 0.05, unit: DurationUnits.SECOND },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toContain('did not become ready within 50ms');
  });

  test('resolves as soon as the client emits ready', async () => {
    const client = new FakeRedisClient();

    const execution = RedisConnection.waitForReady({
      client: asRedisClient(client),
      timeout: { value: 1_000, unit: DurationUnits.MILLISECOND },
    });
    client.status = 'ready';
    client.emit('ready');

    await execution;
  });
});

describe('ensureRedisClientsConnecting', () => {
  test('connects only the clients parked in wait', () => {
    const waiting = new FakeRedisClient();
    const connected = new FakeRedisClient();
    connected.status = 'ready';

    RedisConnection.ensureConnecting({
      clients: [asRedisClient(waiting), asRedisClient(connected)],
      scope: 'configure',
    });

    expect(waiting.connectCallCount).toBe(1);
    expect(connected.connectCallCount).toBe(0);
  });
});
