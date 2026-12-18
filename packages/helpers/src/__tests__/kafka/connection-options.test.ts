import { DurationUnits, type IDuration } from '#src/common/constants/duration';
import { SASLMechanisms } from '@platformatic/kafka';
import { describe, expect, test } from 'bun:test';
import { BaseKafkaHelper } from '#src/modules/queue/kafka/base';
import { KafkaDefaults } from '#src/modules/queue/kafka/common/constants';

describe('BaseKafkaHelper.buildConnectionOptions', () => {
  const required = { clientId: 'orders', bootstrapBrokers: ['127.0.0.1:9092'] };

  test('fills the retry defaults', () => {
    expect(BaseKafkaHelper['buildConnectionOptions'](required)).toMatchObject({
      ...required,
      retries: KafkaDefaults.RETRIES,
      retryDelay: 1_000,
    });
  });

  test('keeps the connection options given, and no other key', () => {
    const retryDelay: IDuration = { value: 0, unit: DurationUnits.MILLISECOND };
    const connection = {
      ...required,
      sasl: { mechanism: SASLMechanisms.PLAIN, username: 'user', password: 'password' },
      tls: { rejectUnauthorized: true },
      ssl: { rejectUnauthorized: true },
      connectTimeout: 1,
      requestTimeout: 2,
      retries: 0,
      retryDelay,
    };

    expect(
      BaseKafkaHelper['buildConnectionOptions'](Object.assign({ identifier: 'x' }, connection)),
    ).toStrictEqual({ ...connection, retryDelay: 0 });
  });
});
