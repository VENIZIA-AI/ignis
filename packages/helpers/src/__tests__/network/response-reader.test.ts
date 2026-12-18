import { SizeUnits } from '#src/common/constants/size';
import { describe, expect, test } from 'bun:test';
import { Rejection } from '@venizia/dev-configs/testing';
import { z } from 'zod';
import { HTTP } from '#src/common/constants/http';
import { getError } from '#src/modules/error/index';
import { BodyLimit } from '#src/modules/network/http-request/fetcher/common/body-limit';
import { FetchSchemaError } from '#src/modules/network/http-request/fetcher/common/errors';
import { HTTPResponseReader } from '#src/modules/network/http-request/fetcher/common/response-reader';
import { HTTPHeader } from '#src/modules/network/http-request/fetcher/common/utilities';
import { NativeFetcher } from '#src/modules/network/http-request/fetcher/native-fetcher';
import { URLSafetyErrors, URLSafetyRefusal } from '#src/modules/network/url/safety/common/errors';
import { URLPolicy } from '#src/modules/network/url/safety/policy';

describe('HTTPResponseReader.readText', () => {
  test('a 204, an empty body and no body are the empty string, capped or not', async () => {
    const noContent = new Response(null, { status: HTTP.ResultCodes.RS_2.NoContent });

    const result = await HTTPResponseReader.readText({ response: noContent });
    expect(result).toBe('');
    const result2 = await HTTPResponseReader.readText({
      response: new Response(''),
      maxSize: { value: 10, unit: SizeUnits.BYTE },
    });
    expect(result2).toBe('');
    const result3 = await HTTPResponseReader.readText({
      response: new Response(null),
      maxSize: { value: 10, unit: SizeUnits.BYTE },
    });
    expect(result3).toBe('');
  });

  test('the text is read whole, or up to the cap', async () => {
    const result4 = await HTTPResponseReader.readText({ response: new Response('héllo') });
    expect(result4).toBe('héllo');
    const result5 = await HTTPResponseReader.readText({
      response: new Response('hello'),
      maxSize: { value: 5, unit: SizeUnits.BYTE },
    });
    expect(result5).toBe('hello');
  });

  test('a body over the cap fails, as BodyLimit does', async () => {
    const error = await Rejection.of({
      task: HTTPResponseReader.readText({
        response: new Response('x'.repeat(50)),
        maxSize: { value: 10, unit: SizeUnits.BYTE },
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain(
      'Body exceeds the cap',
    );
  });

  test('maxSize in kilobytes caps at whole bytes', async () => {
    const result = await HTTPResponseReader.readText({
      response: new Response('x'.repeat(1024)),
      maxSize: { value: 1, unit: SizeUnits.KILOBYTE },
    });

    expect(result.length).toBe(1024);
  });

  test('a malformed maxSize is refused, never read as no cap', async () => {
    const error = await Rejection.of({
      task: HTTPResponseReader.readText({
        response: new Response('hello'),
        maxSize: { value: Number.NaN, unit: SizeUnits.BYTE },
      }),
    });

    expect(error instanceof Error ? error.message : String(error)).toContain('maxSize must be');
  });
});

describe('an empty body with a schema is still a FetchSchemaError, capped or not', () => {
  test('uncapped and capped', async () => {
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => {
        return new Response(null);
      },
    });
    const url = `http://127.0.0.1:${server.port}/`;
    const fetcher = new NativeFetcher({ name: 'n' });

    try {
      const uncapped = await Rejection.of({
        task: fetcher.get({ url, schema: z.object({}) }),
      });
      const capped = await Rejection.of({
        task: fetcher.get({
          url,
          schema: z.object({}),
          maxSize: { value: 1000, unit: SizeUnits.BYTE },
        }),
      });

      expect(FetchSchemaError.is(uncapped)).toBe(true);
      expect(FetchSchemaError.is(capped)).toBe(true);
    } finally {
      await server.stop(true);
    }
  });
});

describe('HTTPHeader.withJSONDefault', () => {
  test('is the JSON content type under the layers: replaced in any case, or removed with null', () => {
    expect(HTTPHeader.withJSONDefault({ layers: [] }).get(HTTP.Headers.CONTENT_TYPE)).toBe(
      HTTP.HeaderValues.APPLICATION_JSON_UTF8,
    );
    expect(
      HTTPHeader.withJSONDefault({ layers: [{ 'Content-Type': 'text/plain' }] }).get(
        'content-type',
      ),
    ).toBe('text/plain');
    expect(
      HTTPHeader.withJSONDefault({ layers: [{ 'content-type': null }] }).has('content-type'),
    ).toBe(false);
  });
});

describe('one refusal test', () => {
  test('URLSafetyRefusal.is and URLPolicy.isRefusedError agree: the guard error, and nothing else', () => {
    const refusal = getError({ error: URLSafetyErrors.URL_REFUSED, message: 'no' });

    expect(URLSafetyRefusal.is({ error: refusal })).toBe(true);
    expect(URLPolicy.isRefusedError({ error: refusal })).toBe(true);

    const otherErrors = [new Error('x'), getError({ message: 'other' }), undefined, 'text'];

    for (const other of otherErrors) {
      expect(URLSafetyRefusal.is({ error: other })).toBe(false);
      expect(URLPolicy.isRefusedError({ error: other })).toBe(false);
    }
  });
});

describe('one refusal for a body over the cap', () => {
  test('a stream, a read and the guard error share one message form and the guard code', async () => {
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(50));
        controller.close();
      },
    });
    const streamed = new Response(
      BodyLimit.capStream({ source, maxSize: { value: 10, unit: SizeUnits.BYTE } }),
    );
    const streamError = await Rejection.of({ task: streamed.text() });
    const readError = await Rejection.of({
      task: BodyLimit.readBytes({
        response: new Response('x'.repeat(50)),
        maxSize: { value: 10, unit: SizeUnits.BYTE },
      }),
    });

    const bodyLimitRefusals = [
      streamError,
      readError,
      BodyLimit.refuse({ detail: 'declared: 50 | max: 10' }),
    ];

    for (const error of bodyLimitRefusals) {
      expect(error instanceof Error ? error.message : String(error)).toContain(
        '[fetch] Body exceeds the cap |',
      );
      expect(URLSafetyRefusal.is({ error })).toBe(true);
    }
  });
});
