import { ErrorSchema, OpenAPIResponse, OpenAPISchema } from '#src/models/common/schemas';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';

type TRouteResponses = Parameters<typeof createRoute>[0]['responses'];

const ERROR_REFERENCE = { $ref: '#/components/schemas/ErrorResponse' };

/** OpenAPI accepts only `default` and the range keys `1XX`-`5XX` beside explicit codes; any other key makes a client generator type the error as `never`. */
const toDocument = (opts: { routes: Record<string, TRouteResponses> }) => {
  const application = new OpenAPIHono();

  const routeEntries = Object.entries(opts.routes);

  for (const [path, responses] of routeEntries) {
    application.openapi(createRoute({ method: 'get', path, responses }), (context) => {
      return context.text('ok');
    });
  }

  return application.getOpenAPI31Document({
    openapi: '3.1.0',
    info: { title: 'error-responses-probe', version: '1' },
  });
};

const toResponses = (opts: { responses: TRouteResponses }) => {
  const document = toDocument({ routes: { '/probe': opts.responses } });

  return document.paths?.['/probe']?.get?.responses ?? {};
};

describe('error responses use the OpenAPI range keys', () => {
  test('OpenAPIResponse.errors declares ErrorSchema under exactly 4XX and 5XX', () => {
    const responses = OpenAPIResponse.errors();

    expect(Object.keys(responses).sort()).toEqual(['4XX', '5XX']);

    const responseList = Object.values(responses);

    for (const response of responseList) {
      expect(response.description).toBe('Error Response');
      expect(response.content['application/json'].schema).toBe(ErrorSchema);
    }
  });

  test('OpenAPIResponse.json declares the error body under 4XX and 5XX', () => {
    const responses = toResponses({
      responses: OpenAPIResponse.json({ schema: z.object({ id: z.string() }) }),
    });

    expect(Object.keys(responses).sort()).toEqual(['200', '4XX', '5XX']);

    for (const key of ['4XX', '5XX']) {
      expect(responses[key]).toMatchObject({
        description: 'Error Response',
        content: { 'application/json': { schema: ERROR_REFERENCE } },
      });
    }
  });

  test('OpenAPIResponse.html declares the json error body under 4XX and 5XX', () => {
    const responses = toResponses({
      responses: OpenAPIResponse.html({ description: 'A page' }),
    });

    expect(Object.keys(responses).sort()).toEqual(['200', '4XX', '5XX']);

    for (const key of ['4XX', '5XX']) {
      expect(responses[key]).toMatchObject({
        description: 'Error Response',
        content: { 'application/json': { schema: ERROR_REFERENCE } },
      });
    }
  });
});

describe('ErrorSchema is one named component', () => {
  test('every route references ErrorResponse, and the document declares it once', () => {
    const document = toDocument({
      routes: {
        '/json': OpenAPIResponse.json({ schema: z.object({ id: z.string() }) }),
        '/html': OpenAPIResponse.html({ description: 'A page' }),
      },
    });

    for (const path of ['/json', '/html']) {
      const responses = document.paths?.[path]?.get?.responses ?? {};
      expect(responses['4XX']).toMatchObject({
        content: { 'application/json': { schema: ERROR_REFERENCE } },
      });
      expect(responses['5XX']).toMatchObject({
        content: { 'application/json': { schema: ERROR_REFERENCE } },
      });
    }

    expect(Object.keys(document.components?.schemas ?? {})).toEqual(['ErrorResponse']);
    expect(document.components?.schemas?.ErrorResponse).toMatchObject({
      type: 'object',
      required: ['message'],
      description: 'Error Schema',
    });
  });
});

describe('OpenAPISchema.idParams', () => {
  test('a number id or a string id, as asked, both under the single key id', () => {
    expect(Object.keys(OpenAPISchema.idParams({ idType: 'string' }).shape)).toEqual(['id']);
    expect(OpenAPISchema.idParams({ idType: 'number' }).safeParse({ id: 7 }).success).toBe(true);
    expect(OpenAPISchema.idParams({ idType: 'string' }).safeParse({ id: 7 }).success).toBe(false);
    expect(OpenAPISchema.idParams({ idType: 'string' }).safeParse({ id: 'a' }).success).toBe(true);
  });

  test('a number id accepts the string a path param always is, and refuses text that is not a number', () => {
    const schema = OpenAPISchema.idParams({ idType: 'number' });

    expect(schema.safeParse({ id: '7' })).toMatchObject({ success: true, data: { id: 7 } });
    expect(schema.safeParse({ id: 'abc' }).success).toBe(false);
  });

  test('a blank id is read as 0, as the CRUD routes always did', () => {
    const schema = OpenAPISchema.idParams({ idType: 'number' });

    expect(schema.safeParse({ id: '' })).toMatchObject({ success: true, data: { id: 0 } });
    expect(schema.safeParse({ id: ' ' })).toMatchObject({ success: true, data: { id: 0 } });
  });
});
