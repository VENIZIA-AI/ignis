import { SizeMultipliers } from '#src/common/constants/size';
import type { IRequestOptions } from '#src/modules/network/http-request/fetcher/base-fetcher';
import { HTTPResponseReader } from '#src/modules/network/http-request/fetcher/common/response-reader';
import type { IFetcherDefaults } from '#src/modules/network/http-request/fetcher/common/types';
import { URLSafetyDefaults } from '#src/modules/network/url/safety/common/constants';
import type { IURLSafetyPolicy } from '#src/modules/network/url/safety/common/types';
import type { IKafkaConsumerOptions } from '#src/modules/queue/kafka/common/types/consumer';
import { describe, expect, test } from 'bun:test';

/**
 * A renamed option keeps its old key as `?: never`. Each `@ts-expect-error` below fails the typecheck the day its
 * `never` line is deleted, so a typed call can never drop a cap silently.
 */
describe('the old byte keys are refused by the types', () => {
  test('fetcher defaults, a request, the URL guard policy and the response reader', () => {
    // @ts-expect-error maxBytes was renamed maxSize
    const defaults: IFetcherDefaults = { maxBytes: 1 };
    // @ts-expect-error maxBytes was renamed maxSize
    const request: Partial<IRequestOptions> = { maxBytes: 1 };
    // @ts-expect-error maxBytes was renamed maxSize
    const policy: IURLSafetyPolicy = { maxBytes: 1 };
    // @ts-expect-error maxBytes was renamed maxSize
    const read = HTTPResponseReader.readText({ response: new Response('x'), maxBytes: 1 });

    expect([defaults, request, policy]).toHaveLength(3);
    expect(read).toBeInstanceOf(Promise);
  });

  test('the Kafka consumer', () => {
    // @ts-expect-error minBytes was renamed minSize
    const min: Partial<IKafkaConsumerOptions> = { minBytes: 1 };
    // @ts-expect-error maxBytes was renamed maxSize
    const max: Partial<IKafkaConsumerOptions> = { maxBytes: 1 };

    expect([min, max]).toHaveLength(2);
  });
});

describe('the defaults keep their old byte values', () => {
  test('the URL guard cap is 10 MiB', () => {
    expect(SizeMultipliers.toBytes(URLSafetyDefaults.MAX_SIZE)).toBe(10 * 1024 * 1024);
  });
});
