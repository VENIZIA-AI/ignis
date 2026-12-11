import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { OpenAPIHono } from '@hono/zod-openapi';
import { RequestSpyMiddleware } from '@/base/middlewares/request-spy/request-spy.middleware';

const BODY = JSON.stringify({ marker: 'json-once-probe' });

/** Hono 5 parses the cached text again on every `req.json()`; the spy's malformed-body check must not make each JSON request parse twice or more. */
describe('RequestSpyMiddleware - a JSON body is parsed once', () => {
  const parse = spyOn(JSON, 'parse');

  afterEach(() => {
    parse.mockClear();
  });

  test('the handler and a second read get the body the spy parsed', async () => {
    const server = new OpenAPIHono();

    server.use('*', new RequestSpyMiddleware().value());
    server.post('/echo', async (context) => {
      const first = await context.req.json();
      const second = await context.req.json();

      return context.json({ isSame: first === second, first });
    });

    const response = await server.request('/echo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: BODY,
    });
    const answer = await response.json();
    const parsesOfTheBody = parse.mock.calls.filter(([text]) => text === BODY);

    expect(response.status).toBe(200);
    expect(answer).toEqual({ isSame: true, first: { marker: 'json-once-probe' } });
    expect(parsesOfTheBody).toHaveLength(1);
  });
});
