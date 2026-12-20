// What `IAuthRouteConfig` accepts and refuses: every member of Hono's `RouteConfig`, plus `authenticate` and `authorize`. The typecheck is the test of the types; the run checks the CRUD routes.

import { RouteConfigResolver } from '#src/controllers/factory/definition';
import type { IAuthRouteConfig } from '#src/controllers/index';
import { OpenAPIResponse } from '#src/models/index';
import { z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';

const Body = z.object({ name: z.string() });

const responses = OpenAPIResponse.json({ schema: Body });

const everything = {
  method: 'trace',
  path: '/orders/{id}',
  summary: 's',
  description: 'd',
  authenticate: { strategies: ['jwt'], mode: 'any' },
  authorize: { action: 'read', resource: 'order' },
  tags: ['orders'],
  operationId: 'o',
  deprecated: true,
  security: [{ jwt: [] }],
  hide: true,
  externalDocs: { url: 'https://example.test' },
  servers: [{ url: 'https://example.test' }],
  parameters: [{ name: 'q', in: 'query' }],
  callbacks: {},
  'x-owner': 'sales',
  request: {
    params: Body,
    query: Body,
    cookies: Body,
    headers: [Body],
    body: {
      description: 'b',
      required: true,
      content: {
        'application/json': { schema: Body, example: 1, examples: {}, encoding: {} },
        'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
      },
    },
  },
  responses: {
    200: { description: 'ok', summary: 's', headers: {}, links: {} },
    204: {},
    404: { $ref: '#/components/responses/Missing' },
    default: { content: { 'application/json': { schema: Body } } },
  },
} satisfies IAuthRouteConfig;

const withUnknownMember = {
  method: 'get',
  path: '/a',
  // @ts-expect-error a member the type does not name
  produces: 'json',
  responses,
} satisfies IAuthRouteConfig;

describe('IAuthRouteConfig', () => {
  test('takes every member of the Hono route config, and refuses the others (checked by the typecheck)', () => {
    expect([everything, withUnknownMember]).toHaveLength(2);
  });

  test('a CRUD create route declares 201, with the error ranges', () => {
    const select = z.object({ id: z.string() });
    const routes = RouteConfigResolver.defineControllerRouteConfigs({
      isStrict: true,
      idType: 'string',
      routes: { create: true },
      authorize: { action: 'create', resource: 'order' },
      schema: { select, create: select, update: select },
    });

    expect(Object.keys(routes.CREATE?.responses ?? {})).toEqual(['201', '4XX', '5XX']);
  });
});
