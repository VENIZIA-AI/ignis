/** The fixes of the BANA migration batch: body cap code, refused axios fields at run time, filenames, header layers, FormData. */

import { afterAll, describe, expect, test } from 'bun:test';
import { RejectionUtility } from '@venizia/dev-configs/testing';
import { z } from 'zod';
import { BodyLimit } from '@/modules/network/http-request/fetcher/common/body-limit';
import { HttpBodies, HttpHeaders } from '@/modules/network/http-request/fetcher/common/utilities';
import { HttpResponseReader } from '@/modules/network/http-request/fetcher/common/response-reader';
import {
  AxiosFetcher,
  AxiosNetworkRequest,
} from '@/modules/network/http-request/fetcher/axios-fetcher';
import {
  type INativeFetchRequestOptions,
  NativeFetcher,
  NativeFetchNetworkRequest,
} from '@/modules/network/http-request/fetcher/native-fetcher';
import {
  UrlSafetyErrors,
  UrlSafetyRefusals,
} from '@/modules/network/utilities/url-safety/common/errors';
import { getError } from '@/modules/error';
import { UrlBuilder } from '@/modules/network/utilities/url-builder';

const server = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/big') {
      return new Response('x'.repeat(5000));
    }

    return request.text().then((text) => {
      return Response.json({ contentType: request.headers.get('content-type'), size: text.length });
    });
  },
});

afterAll(async () => {
  await server.stop(true);
});

const origin = `http://127.0.0.1:${server.port}`;
const Echo = z.object({ contentType: z.string().nullable(), size: z.number() });

describe('a body over the cap has a code of its own', () => {
  test('BodyLimit.refuse answers body_too_large, which is not the refused-address code', () => {
    const error = BodyLimit.refuse({ detail: 'received: 9 | max: 5' });

    expect(UrlSafetyRefusals.isBodyTooLarge({ error })).toBe(true);
    expect(UrlSafetyRefusals.is({ error })).toBe(true);
    expect(error.normalized.code).toBe(UrlSafetyErrors.BODY_TOO_LARGE.message.code);
    expect(error.normalized.code).not.toBe(UrlSafetyErrors.URL_REFUSED.message.code);
  });

  test('a refused address is not a body over the cap', () => {
    const error = getError({ error: UrlSafetyErrors.URL_REFUSED, message: '[fetch] refused' });

    expect(UrlSafetyRefusals.isBodyTooLarge({ error })).toBe(false);
    expect(UrlSafetyRefusals.is({ error })).toBe(true);
  });

  test('both fetchers refuse an oversized answer with it', async () => {
    const axios = new AxiosFetcher({ name: 'a', defaultConfigs: {} });
    const native = new NativeFetcher({ name: 'n' });

    const fromAxios = await RejectionUtility.rejectionOf({
      task: axios.get({ url: `${origin}/big`, maxBytes: 100 }),
    });
    const fromNative = await RejectionUtility.rejectionOf({
      task: native.get({ url: `${origin}/big`, maxBytes: 100 }),
    });

    expect(UrlSafetyRefusals.isBodyTooLarge({ error: fromAxios })).toBe(true);
    expect(UrlSafetyRefusals.isBodyTooLarge({ error: fromNative })).toBe(true);
  });
});

describe('an axios field the pipeline drops is refused at run time too', () => {
  test('data, validateStatus, paramsSerializer, baseURL and allowAbsoluteUrls on an untyped call', async () => {
    const fetcher = new AxiosFetcher({ name: 'a', defaultConfigs: {} });
    const refused: Array<[string, string]> = [
      ['data', "pass the body as 'body'"],
      ['validateStatus', "use 'acceptStatus'"],
      ['paramsSerializer', "custom query string into 'url'"],
      ['baseURL', "'baseUrl'"],
      ['allowAbsoluteUrls', 'one absolute url'],
    ];

    for (const [field, instead] of refused) {
      const extra: Record<string, unknown> = {
        [field]:
          field === 'data'
            ? { a: 1 }
            : () => {
                return true;
              },
      };

      await RejectionUtility.expectRejection({
        task: fetcher.post({ url: `${origin}/echo`, ...extra }),
        message: `'${field}' is not an option of a call`,
      });
      await RejectionUtility.expectRejection({
        task: fetcher.post({ url: `${origin}/echo`, ...extra }),
        message: instead.includes("'") ? (instead.split("'")[1] ?? instead) : instead,
      });
    }
  });
});

describe('a native call with data is refused, as an axios one is', () => {
  test('an untyped data throws on NativeFetcher and on NativeFetchNetworkRequest', async () => {
    const extra: Record<string, unknown> = { data: { a: 1 } };
    const fetcher = new NativeFetcher({ name: 'n' });
    const request = new NativeFetchNetworkRequest({
      name: 'n',
      networkOptions: { baseUrl: origin },
    }).getNetworkService();

    await RejectionUtility.expectRejection({
      task: fetcher.post({ url: `${origin}/echo`, ...extra }),
      message: "'data' is not an option of a call | pass the body as 'body'",
    });
    await RejectionUtility.expectRejection({
      task: request.post({ url: '/echo', ...extra }),
      message: "'data' is not an option of a call | pass the body as 'body'",
    });
  });

  test('a typed data is a type error', () => {
    const call: INativeFetchRequestOptions = {
      url: `${origin}/echo`,
      // @ts-expect-error - pass body: data would be dropped
      data: { a: 1 },
    };

    expect(call.url).toBe(`${origin}/echo`);
  });

  test('body still works', async () => {
    const fetcher = new NativeFetcher({ name: 'n' });
    const { data } = await fetcher.post({ url: `${origin}/echo`, body: { a: 1 }, schema: Echo });

    expect(data.size).toBeGreaterThan(0);
  });
});

describe('HttpResponseReader.parseContentDisposition', () => {
  test('an empty name is no name, in every form', () => {
    for (const header of [
      "attachment; filename*=UTF-8''",
      'attachment; filename=""',
      'attachment; filename=',
      'attachment; filename=;',
    ]) {
      expect(HttpResponseReader.parseContentDisposition({ header }).filename).toBeUndefined();
    }
  });

  test('an empty filename* reads as absent: the plain filename is the answer', () => {
    const { filename } = HttpResponseReader.parseContentDisposition({
      header: 'attachment; filename="plain.txt"; filename*=UTF-8\'\'',
    });

    expect(filename).toBe('plain.txt');
  });

  test('ISO-8859-1 is decoded as latin1', () => {
    const { filename } = HttpResponseReader.parseContentDisposition({
      header: "attachment; filename*=ISO-8859-1''caf%E9.txt",
    });

    expect(filename).toBe('café.txt');
  });

  test('UTF-8 still decodes, and another charset falls through to the plain filename', () => {
    const utf8 = HttpResponseReader.parseContentDisposition({
      header: "attachment; filename*=UTF-8''Ki%E1%BB%83m.txt",
    });
    const other = HttpResponseReader.parseContentDisposition({
      header: 'attachment; filename="plain.txt"; filename*=windows-1252\'\'caf%E9.txt',
    });

    expect(utf8.filename).toBe('Kiểm.txt');
    expect(other.filename).toBe('plain.txt');
  });
});

describe('HttpBodies.isAnyOf', () => {
  test('a body of another realm or a polyfill is found by its tag', () => {
    const foreign = { [Symbol.toStringTag]: 'FormData' };

    expect(HttpBodies.isAnyOf({ body: foreign, names: ['FormData'] })).toBe(true);
    expect(HttpBodies.isAnyOf({ body: foreign, names: ['Blob'] })).toBe(false);
    expect(HttpBodies.isAnyOf({ body: 'text', names: ['Blob'] })).toBe(false);
    expect(HttpBodies.isAnyOf({ body: new FormData(), names: ['FormData'] })).toBe(true);
  });
});

describe('HttpHeaders.merge', () => {
  test('a null or undefined layer is skipped, as it was before', () => {
    const merged = HttpHeaders.merge({ layers: [null, { a: '1' }, undefined, null, { b: '2' }] });

    expect(Object.fromEntries(merged)).toEqual({ a: '1', b: '2' });
  });
});

type TUploadCall = {
  body: FormData | URLSearchParams | Blob | Record<string, unknown>;
  headers?: Record<string, string>;
};

/** One poster per fetcher, each sending `call` to the echo route through a client built with a baseUrl (so with the JSON default content type). */
const posters: Array<(call: TUploadCall) => Promise<{ data: z.infer<typeof Echo> }>> = [
  (call) => {
    return new AxiosNetworkRequest({ name: 'a', networkOptions: { baseUrl: origin } })
      .getNetworkService()
      .post({ url: '/echo', ...call, schema: Echo });
  },
  (call) => {
    return new NativeFetchNetworkRequest({ name: 'n', networkOptions: { baseUrl: origin } })
      .getNetworkService()
      .post({ url: '/echo', ...call, schema: Echo });
  },
];

describe('a FormData, URLSearchParams or Blob body under the JSON default content type', () => {
  test('the JSON default is dropped, so the runtime writes the multipart boundary', async () => {
    const form = new FormData();
    form.append('field', 'value');

    for (const post of posters) {
      const { data } = await post({ body: form });

      expect(data.contentType).toStartWith('multipart/form-data; boundary=');
    }
  });

  test('a URLSearchParams body is sent as a form, not as JSON text', async () => {
    for (const post of posters) {
      const { data } = await post({ body: new URLSearchParams({ a: '1' }) });

      expect(data.contentType).toStartWith('application/x-www-form-urlencoded');
    }
  });

  test('a content type the call names wins', async () => {
    for (const post of posters) {
      const { data } = await post({
        body: new URLSearchParams({ a: '1' }),
        headers: { 'content-type': 'text/x-custom' },
      });

      expect(data.contentType).toBe('text/x-custom');
    }
  });

  test('a plain object body keeps the JSON default', async () => {
    for (const post of posters) {
      const { data } = await post({ body: { a: 1 } });

      expect(data.contentType).toBe('application/json; charset=utf-8');
    }
  });
});

describe('LOW fixes: a bare % in a path, a quoted-pair in a filename', () => {
  test('a % that is not an escape becomes %25 in the path part, a valid escape is left alone', () => {
    expect(UrlBuilder.toText({ baseUrl: 'http://x.test/api', paths: ['100%'] })).toBe(
      'http://x.test/api/100%25',
    );
    expect(UrlBuilder.toText({ baseUrl: 'http://x.test/api', paths: ['a%20b', 'c%3Fd'] })).toBe(
      'http://x.test/api/a%20b/c%3Fd',
    );
    expect(UrlBuilder.toText({ baseUrl: 'http://x.test/api', paths: ['50%/off?x=100%'] })).toBe(
      'http://x.test/api/50%25/off?x=100%',
    );
    // A path after one that opened the query is already in the query.
    expect(UrlBuilder.toText({ baseUrl: 'http://x.test/api', paths: ['a?x', '100%'] })).toBe(
      'http://x.test/api/a?x/100%',
    );
  });

  test('a ? and a # in a segment still start the query and the fragment', () => {
    const url = UrlBuilder.join({ baseUrl: 'http://x.test/api', paths: ['a?b#c'], scope: 'test' });

    expect(url.search).toBe('?b');
    expect(url.hash).toBe('#c');
  });

  test('a quoted-pair is unescaped: \\" is a quote and \\\\ is a backslash', () => {
    const quote = HttpResponseReader.parseContentDisposition({
      header: 'attachment; filename="a\\"b.pdf"',
    });
    const backslash = HttpResponseReader.parseContentDisposition({
      header: 'attachment; filename="a\\\\b.pdf"',
    });

    expect(quote.filename).toBe('a"b.pdf');
    expect(backslash.filename).toBe('a\\b.pdf');
  });
});
