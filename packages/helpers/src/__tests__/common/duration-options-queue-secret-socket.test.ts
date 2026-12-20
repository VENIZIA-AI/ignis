import { DurationMultipliers, DurationUnits } from '#src/common/constants/duration';
import { BullMQDefaults } from '#src/modules/queue/common/constants';
import { BaseKafkaHelper } from '#src/modules/queue/kafka/base';
import { KafkaDefaults } from '#src/modules/queue/kafka/common/constants';
import type {
  IKafkaConsumerOptions,
  IKafkaConsumeStartOptions,
} from '#src/modules/queue/kafka/common/types/consumer';
import { KafkaConsumerHelper } from '#src/modules/queue/kafka/index';
import type { ISecretHelperOptions } from '#src/modules/secret/common/index';
import {
  DotenvVaultHelper,
  type IDotenvVaultHelperOptions,
} from '#src/modules/secret/dotenv/dotenv.helper';
import { WebSocketDefaults } from '#src/modules/socket/websocket/common/constants';
import { describe, expect, test } from 'bun:test';

const required = { clientId: 'orders', bootstrapBrokers: ['127.0.0.1:9092'] };

describe('a duration option reaches its consumer in the consumer base unit', () => {
  test('Kafka: retryDelay is milliseconds on the client options', () => {
    expect(
      BaseKafkaHelper['buildConnectionOptions']({
        ...required,
        retryDelay: { value: 2, unit: DurationUnits.SECOND },
      }).retryDelay,
    ).toBe(2_000);
  });

  test('Kafka: a consumer builds with durations and refuses a negative one by option name', () => {
    expect(
      KafkaConsumerHelper.newInstance({
        ...required,
        groupId: 'g',
        sessionTimeout: { value: 1, unit: DurationUnits.MINUTE },
        rebalanceTimeout: { value: 90, unit: DurationUnits.SECOND },
        autocommit: { value: 5, unit: DurationUnits.SECOND },
        shutdownTimeout: { value: 1500, unit: DurationUnits.MILLISECOND },
      })['shutdownTimeout'],
    ).toEqual({ value: 1500, unit: DurationUnits.MILLISECOND });

    expect(() => {
      return KafkaConsumerHelper.newInstance({
        ...required,
        groupId: 'g',
        sessionTimeout: { value: -1, unit: DurationUnits.SECOND },
      });
    }).toThrow('sessionTimeout');
  });

  test('secret: cacheTTL is milliseconds in the helper', () => {
    const helper = new DotenvVaultHelper({
      cacheTTL: { value: 2, unit: DurationUnits.MINUTE },
      decode: () => {
        return {};
      },
    });

    expect(helper['cacheTTL']).toBe(120_000);
  });
});

describe('the defaults keep their old real durations', () => {
  const msOf = (duration: Parameters<typeof DurationMultipliers.toMilliseconds>[0]) => {
    return DurationMultipliers.toMilliseconds(duration);
  };

  test('Kafka', () => {
    expect(msOf(KafkaDefaults.RETRY_DELAY)).toBe(1_000);
    expect(msOf(KafkaDefaults.SESSION_TIMEOUT)).toBe(60_000);
    expect(msOf(KafkaDefaults.HEARTBEAT_INTERVAL)).toBe(10_000);
    expect(msOf(KafkaDefaults.MAX_WAIT_TIME)).toBe(5_000);
    expect(msOf(KafkaDefaults.METADATA_MAX_AGE)).toBe(300_000);
    expect(msOf(KafkaDefaults.RECONNECT_DELAY)).toBe(2_000);
    expect(msOf(KafkaDefaults.SHUTDOWN_TIMEOUT)).toBe(30_000);
    expect(msOf(KafkaDefaults.LAG_MONITOR_INTERVAL)).toBe(30_000);
  });

  test('BullMQ lock duration is 90 minutes', () => {
    expect(msOf(BullMQDefaults.LOCK_DURATION)).toBe(5_400_000);
  });

  test('WebSocket', () => {
    expect(msOf(WebSocketDefaults.IDLE_TIMEOUT)).toBe(60_000);
    expect(msOf(WebSocketDefaults.AUTH_TIMEOUT)).toBe(5_000);
    expect(msOf(WebSocketDefaults.HEARTBEAT_INTERVAL)).toBe(30_000);
    expect(msOf(WebSocketDefaults.HEARTBEAT_TIMEOUT)).toBe(90_000);
  });
});

describe('the old keys are refused by the types', () => {
  test('Kafka reconnectDelayMs and secret cacheTTLSeconds / cacheTtlSeconds', () => {
    // @ts-expect-error reconnectDelayMs was renamed reconnectDelay
    const start: IKafkaConsumeStartOptions = { topics: ['t'], reconnectDelayMs: 1 };
    // @ts-expect-error cacheTTLSeconds was renamed cacheTTL
    const seconds: ISecretHelperOptions = { scope: 's', cacheTTLSeconds: 1 };
    // @ts-expect-error cacheTtlSeconds was renamed cacheTTL
    const camel: IDotenvVaultHelperOptions = { cacheTtlSeconds: 1 };
    // @ts-expect-error a bare number is not a duration
    const bare: Partial<IKafkaConsumerOptions> = { sessionTimeout: 1 };

    expect([start, seconds, camel, bare]).toHaveLength(4);
  });
});
