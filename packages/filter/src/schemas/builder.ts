import { z } from 'zod';
import type { TFilter, TWhere } from '../common/types.ts';
import type { TSchemaDecorator } from './common/index.ts';
import { DEFAULT_MAX_WHERE_DEPTH, WhereDepthGuard } from './where-depth.ts';

/**
 * The schemas are built by a factory rather than declared at module scope because documentation metadata has to be injected. `.openapi()` returns a NEW schema instead of mutating, and three of these decorations sit on inner nodes of a nested tree, so a consumer cannot annotate them after the tree is composed - the outer node would still hold the undecorated children.
 *
 * Built with plain `zod`, never `@hono/zod-openapi`: the OpenAPI layer pulls in Hono, and these schemas must stay usable in a browser. `@hono/zod-openapi` declares `zod` as a peer, so it patches the same prototype - a server that imports it can decorate these schemas even though they were built without it.
 */
export class QuerySchemaFactory {
  private static readonly identityDecorator: TSchemaDecorator = (schema) => {
    return schema;
  };

  /** `limits.whereDepth` is the deepest `and` / `or` nesting a `where` may have (default 20); a deeper one is a validation issue. */
  static build(opts?: { decorate?: TSchemaDecorator; limits?: { whereDepth?: number } }) {
    const decorate = opts?.decorate ?? QuerySchemaFactory.identityDecorator;
    const maxWhereDepth = opts?.limits?.whereDepth ?? DEFAULT_MAX_WHERE_DEPTH;

    /**
     * `int().nonnegative()`, not a bare `number()`. A NEGATIVE limit is not a smaller page - Drizzle
     * renders the LIMIT clause only when the value is `>= 0`, so `filter={"limit":-1}` emitted a
     * `select` with no LIMIT at all and returned the whole table. A fractional limit reaches the
     * driver as `LIMIT 1.5` and errors there instead of here.
     */
    const LimitSchema = decorate(z.number().int().nonnegative().optional(), {
      description: 'Maximum number of items to return. Defaults to 10 for top-level list queries.',
      examples: [1, 2, 3],
    });

    const OffsetSchema = decorate(z.number().int().nonnegative().optional(), {
      description: 'Number of items to offset for pagination.',
      examples: [1, 2, 3],
    });

    const SkipSchema = decorate(z.number().int().nonnegative().optional(), {
      description: 'Number of items to skip for pagination.',
      examples: [1, 2, 3],
    });

    const OrderBySchema = decorate(z.array(z.string()).optional(), {
      description:
        "Sorting order for results. Supports regular columns ('fieldName ASC') and JSON/JSONB paths ('metadata.field DESC', 'data.nested[0].value ASC').",
      examples: [
        'id DESC',
        'createdAt ASC',
        'metadata.priority DESC',
        'data.nested.value ASC',
        'items[0].score DESC',
      ],
    });

    const FieldsRecordSchema = z.record(z.string(), z.boolean());
    const FieldNamesSchema = z.array(z.string());
    const fieldsMetadata = {
      description:
        'Fields selection - either an array of field names to include, or an object with field names as keys and boolean values (true to include; a key set to false is ignored, so it does not exclude a field)',
      examples: [
        JSON.stringify(['id', 'name', 'email']),
        JSON.stringify({ id: true, name: true }),
        JSON.stringify({ id: true, name: true, email: true }),
      ],
    };

    const FieldsSchema = decorate(
      FieldsRecordSchema.or(FieldNamesSchema).optional(),
      fieldsMetadata,
    );

    /** @internal `fields` of a filter: the brand is what lets parsed names fit `TFields<Model>`. */
    const FilterFieldsSchema = decorate(
      FieldsRecordSchema.or(FieldNamesSchema.brand<'ParsedFieldNames'>()).optional(),
      fieldsMetadata,
    );

    /** @internal Recursive schema for where clause validation with nested AND/OR. */
    const RecursiveWhereSchema: z.ZodType<TWhere> = z.lazy(() => {
      return z.record(z.string(), z.any()).and(
        z.object({
          and: z.array(RecursiveWhereSchema).optional(),
          or: z.array(RecursiveWhereSchema).optional(),
        }),
      );
    });

    /** The depth is checked on the raw value first: the recursive schema below costs the square of it. */
    const BoundedWhereSchema = z
      .any()
      .transform((value, ctx) => {
        if (WhereDepthGuard.exceeds({ value, max: maxWhereDepth })) {
          ctx.addIssue({
            code: 'custom',
            message: `where is nested deeper than ${maxWhereDepth} levels`,
          });

          return z.NEVER;
        }

        return value;
      })
      .pipe(RecursiveWhereSchema);

    const WhereSchema = decorate(
      z.union([
        BoundedWhereSchema,
        z
          .string()
          // A caught parse, never a bare `JSON.parse`. zod lets a thrown SyntaxError escape
          // `safeParse`, so the controller's validation hook never ran and `?where=not-json` surfaced
          // as a 500 with a stack - for what is simply a malformed query string.
          .transform((val, ctx) => {
            if (!val) {
              return undefined;
            }

            try {
              return JSON.parse(val);
            } catch {
              ctx.addIssue({ code: 'custom', message: 'where must be valid JSON' });

              return z.NEVER;
            }
          })
          .pipe(BoundedWhereSchema),
      ]),
      { type: 'object', description: 'Query conditions for selecting data.' },
    );

    /** Zod schema for including related entities in queries with optional nested filtering. */
    const InclusionSchema = decorate(
      z
        .array(
          z.strictObject({
            relation: decorate(z.string(), { description: 'Model relation name' }),
            scope: decorate(
              z
                .lazy((): z.ZodType<TFilter | undefined> => {
                  return FilterSchema; // eslint-disable-line @typescript-eslint/no-use-before-define -- include scope and FilterSchema refer to each other
                })
                .optional(),
              { description: 'Model relation filter' },
            ),
            // `shouldSkipDefaultFilter` is deliberately NOT on the wire schema. It stays on the
            // internal `TInclusion` type, so server-side callers keep it, but a client could
            // otherwise send `include[].shouldSkipDefaultFilter` and the relation would be emitted
            // with no where clause at all - erasing the `@model` `settings.query.filter` that implements
            // soft-delete and the static visibility scopes.
          }),
        )
        .optional(),
      {
        description: 'Define related models to include in the response.',
        examples: [
          JSON.stringify({ include: [{ relation: 'posts' }] }),
          JSON.stringify({ include: [{ relation: 'posts', scope: { limit: 5 } }] }),
        ],
      },
    );

    /** @internal Filter schema object definition. */
    const InternalFilterSchema = z.strictObject({
      where: WhereSchema.optional(),
      fields: FilterFieldsSchema,
      include: InclusionSchema,
      order: OrderBySchema,
      limit: LimitSchema,
      offset: OffsetSchema,
      skip: SkipSchema,
    });

    /** Comprehensive Zod schema for repository query filtering. Supports object and JSON string formats. */
    const FilterSchema = decorate(
      z
        .union([
          InternalFilterSchema,
          z
            .string()
            // Same reason as `where` above: a malformed filter is the caller's mistake, so it has to
            // become a validation issue rather than an uncaught throw.
            .transform((val, ctx) => {
              if (!val) {
                return {};
              }

              try {
                return JSON.parse(val);
              } catch {
                ctx.addIssue({ code: 'custom', message: 'filter must be valid JSON' });

                return z.NEVER;
              }
            })
            .pipe(InternalFilterSchema),
        ])
        .optional(),
      {
        type: 'object',
        description:
          'A comprehensive filter object for querying data, including conditions, field selection, relations, pagination, and sorting.',
        examples: [
          JSON.stringify({ where: { name: 'John Doe' }, limit: 10 }),
          JSON.stringify({
            fields: { id: true, name: true, email: true },
            order: ['createdAt DESC'],
          }),
          JSON.stringify({ include: [{ relation: 'posts', scope: { limit: 5 } }] }),
          JSON.stringify({
            where: { or: [{ status: 'active' }, { isPublished: true }] },
            skip: 20,
            limit: 10,
          }),
          JSON.stringify({
            where: { and: [{ role: 'admin' }, { createdAt: { gte: 'YYYY-MM-DD' } }] },
          }),
        ],
      },
    );

    return {
      FieldsSchema,
      FilterSchema,
      InclusionSchema,
      LimitSchema,
      OffsetSchema,
      OrderBySchema,
      SkipSchema,
      WhereSchema,
    };
  }
}
