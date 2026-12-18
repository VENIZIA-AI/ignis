// The id type `OpenApiSchema.idParams` gives a typed route. The typecheck is the test of the types.
import type { IAuthRouteConfig, TContextOf } from '@/controllers';
import { OpenApiResponse, OpenApiSchema, type TIdSchemaType } from '@/models';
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

const responses = OpenApiResponse.json({ schema: z.object({ name: z.string() }) });

const buildRoutes = () => {
  const byString = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchema.idParams({ idType: 'string' }) },
    responses,
  } satisfies IAuthRouteConfig;

  const byNumber = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchema.idParams({ idType: 'number' }) },
    responses,
  } satisfies IAuthRouteConfig;

  const byWide = {
    method: 'get',
    path: '/{id}',
    request: { params: OpenApiSchema.idParams({ idType: wideIdType }) },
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
  OpenApiSchema.idParams();
  // @ts-expect-error `idType` is required
  OpenApiSchema.idParams({});
  // @ts-expect-error a type argument does not stand in for the option
  OpenApiSchema.idParams<'string'>();
  // @ts-expect-error the option and the type argument agree
  OpenApiSchema.idParams<'string'>({ idType: 'number' });
  // @ts-expect-error not an id type
  OpenApiSchema.idParams({ idType: 'uuid' });
};

describe('OpenApiSchema.idParams types', () => {
  test('are checked by the typecheck', () => {
    expect([buildRoutes, ids, refused]).toHaveLength(3);
  });
});

describe('OpenApiSchema.idParams from untyped code', () => {
  test('an id type it does not know is refused', () => {
    expect(() => {
      return OpenApiSchema.idParams(untyped({ idType: 'uuid' }));
    }).toThrow('[OpenApiSchema.idParams] Invalid input idType');
    expect(() => {
      return OpenApiSchema.idParams(untyped({ idType: 'toString' }));
    }).toThrow('[OpenApiSchema.idParams] Invalid input idType');
  });

  test('a call without options is refused', () => {
    expect(() => {
      return OpenApiSchema.idParams(untyped(undefined));
    }).toThrow('[OpenApiSchema.idParams] Invalid input idType');
  });
});
