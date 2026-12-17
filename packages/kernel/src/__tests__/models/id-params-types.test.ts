// The id type `OpenApiSchemas.idParams` gives a typed route. The typecheck is the test of the types.
import type { IAuthRouteConfig, TContextOf } from '@/controllers';
import { OpenApiResponses, OpenApiSchemas, type TIdSchemaType } from '@/models';
import { z } from '@hono/zod-openapi';
import { describe, expect, test } from 'bun:test';
import { untyped } from '../support/untyped';

type TSame<Left, Right> =
  (<Probe>() => Probe extends Left ? 1 : 2) extends <Probe>() => Probe extends Right ? 1 : 2
    ? true
    : false;

const check = <Holds extends true>(): Holds | undefined => {
  return undefined;
};

declare const wideIdType: TIdSchemaType;

const responses = OpenApiResponses.jsonResponse({ schema: z.object({ name: z.string() }) });

const buildRoutes = () => {
  const byString = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchemas.idParams({ idType: 'string' }) },
    responses,
  } satisfies IAuthRouteConfig;

  const byNumber = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchemas.idParams({ idType: 'number' }) },
    responses,
  } satisfies IAuthRouteConfig;

  const byWide = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchemas.idParams({ idType: wideIdType }) },
    responses,
  } satisfies IAuthRouteConfig;

  return { byString, byNumber, byWide };
};

type TRoutes = ReturnType<typeof buildRoutes>;

const ids = (
  byString: TContextOf<TRoutes['byString']>,
  byNumber: TContextOf<TRoutes['byNumber']>,
  byWide: TContextOf<TRoutes['byWide']>,
) => {
  const text = byString.req.valid('param');
  const count = byNumber.req.valid('param');
  const either = byWide.req.valid('param');

  check<TSame<typeof text.id, string>>();
  check<TSame<typeof count.id, number>>();
  check<TSame<typeof either.id, string | number>>();

  // @ts-expect-error a number id is not a string
  const wrong: string = count.id;

  return wrong;
};

const refused = () => {
  // @ts-expect-error `idType` is required
  OpenApiSchemas.idParams();
  // @ts-expect-error `idType` is required
  OpenApiSchemas.idParams({});
  // @ts-expect-error a type argument does not stand in for the option
  OpenApiSchemas.idParams<'string'>();
  // @ts-expect-error the option and the type argument agree
  OpenApiSchemas.idParams<'string'>({ idType: 'number' });
  // @ts-expect-error not an id type
  OpenApiSchemas.idParams({ idType: 'uuid' });
};

describe('OpenApiSchemas.idParams types', () => {
  test('are checked by the typecheck', () => {
    expect([buildRoutes, ids, refused]).toHaveLength(3);
  });
});

describe('OpenApiSchemas.idParams from untyped code', () => {
  test('an id type it does not know is refused', () => {
    expect(() => {
      return OpenApiSchemas.idParams(untyped({ idType: 'uuid' }));
    }).toThrow('[OpenApiSchemas.idParams] Invalid input idType');
    expect(() => {
      return OpenApiSchemas.idParams(untyped({ idType: 'toString' }));
    }).toThrow('[OpenApiSchemas.idParams] Invalid input idType');
  });

  test('a call without options is refused', () => {
    expect(() => {
      return OpenApiSchemas.idParams(untyped(undefined));
    }).toThrow('[OpenApiSchemas.idParams] Invalid input idType');
  });
});
