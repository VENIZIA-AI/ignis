import { HTTPResponseReader } from '#src/modules/network/http-request/fetcher/common/response-reader';
import { describe, expect, test } from 'bun:test';

const marked = new Headers({ 'x-response-extra': 'counts' });

const rows = [{ id: 1 }];

describe('HTTPResponseReader.readExtra', () => {
  test('a marked body without count gives the rows and the extra', () => {
    expect(
      HTTPResponseReader.readExtra({ body: { data: rows, extra: { counts: 1 } }, headers: marked }),
    ).toEqual({ body: rows, extra: { counts: 1 } });
  });

  test('a marked body with count keeps the { count, data } envelope', () => {
    expect(
      HTTPResponseReader.readExtra({
        body: { count: 1, data: rows, extra: { counts: 1 } },
        headers: marked,
      }),
    ).toEqual({ body: { count: 1, data: rows }, extra: { counts: 1 } });
  });

  test('an unmarked body is returned as it stands', () => {
    const body = { count: 1, data: rows, extra: { counts: 1 } };
    expect(HTTPResponseReader.readExtra({ body, headers: new Headers() })).toEqual({ body });
  });
});
