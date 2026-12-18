import { KafkaProducerHelper } from '#src/modules/queue/kafka/index';
import { describe, expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';

/** Structural stand-in for a `@platformatic/kafka` Producer. */
class FakeProducerClient extends EventEmitter {
  readonly closeCalls: Array<{ isForce: boolean }> = [];

  close(isForce?: boolean): Promise<void> {
    this.closeCalls.push({ isForce: isForce ?? false });

    return Promise.resolve();
  }
}

describe('KafkaProducerHelper — close', () => {
  for (const isForce of [false, true]) {
    test(`close({ isForce: ${isForce} }) force-closes the driver client`, async () => {
      const helper = KafkaProducerHelper.newInstance({
        bootstrapBrokers: ['127.0.0.1:9092'],
        clientId: 'ignis-producer-test',
      });
      const client = new FakeProducerClient();
      Reflect.apply(helper['swapClient'], helper, [client]);

      await helper.close({ isForce });

      expect(client.closeCalls).toEqual([{ isForce: true }]);
    });
  }
});
