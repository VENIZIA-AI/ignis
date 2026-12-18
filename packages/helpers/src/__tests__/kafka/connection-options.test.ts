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

  test('leaves connectTimeout and requestTimeout unset without a default', () => {
    const built = BaseKafkaHelper['buildConnectionOptions'](required);

    expect(built.connectTimeout).toBeUndefined();
    expect(built.requestTimeout).toBeUndefined();
  });

  test('keeps the connection options given, and no other key', () => {
    const retryDelay: IDuration = { value: 0, unit: DurationUnits.MILLISECOND };
    const connection = {
      ...required,
      sasl: { mechanism: SASLMechanisms.PLAIN, username: 'user', password: 'password' },
      tls: { rejectUnauthorized: true },
      ssl: { rejectUnauthorized: true },
      connectTimeout: { value: 1, unit: DurationUnits.SECOND } satisfies IDuration,
      requestTimeout: { value: 2, unit: DurationUnits.SECOND } satisfies IDuration,
      retries: 0,
      retryDelay,
    };

    expect(
      BaseKafkaHelper['buildConnectionOptions'](Object.assign({ identifier: 'x' }, connection)),
    ).toStrictEqual({
      ...connection,
      connectTimeout: 1_000,
      requestTimeout: 2_000,
      retryDelay: 0,
    });
  });
});
