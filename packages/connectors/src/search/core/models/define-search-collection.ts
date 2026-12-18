import { Value } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TSchemaType } from '@venizia/ignis-kernel';
import { SchemaTypes } from '@venizia/ignis-kernel/repository';
import { z } from 'zod';

import type {
  ISearchCollectionDefinition,
  ISearchEmbedConfig,
  ISearchFieldDefinition,
  ISynonym,
  TFieldFlags,
  TSearchFieldType,
  TVectorDistance,
} from './common/index.ts';
import { SearchFieldTypes } from './common/index.ts';
import { buildShape } from './zod-derivation.ts';

/** `<const N, const O>` preserve the field's name/flag literals - a widened `ISearchFieldDefinition` return would break `TSearchDocument`, which needs literal types. */
const buildField = <
  const N extends string,
  Ty extends TSearchFieldType,
  const O extends TFieldFlags = {},
>(opts: {
  name: N;
  type: Ty;
  flags?: O;
}): { name: N; type: Ty } & O => {
  const { name, type, flags } = opts;

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- spreading an optional generic is not proven to yield `O`
  return { name, type, ...flags } as { name: N; type: Ty } & O;
};

/** Curries `buildField` over a fixed field type - the shared shape behind `field.string/strings/number/numbers/boolean/booleans/geopoint`. */
const makeFieldBuilder = <Ty extends TSearchFieldType>(type: Ty) => {
  return <const N extends string, const O extends TFieldFlags = {}>(
    name: N,
    opts?: O,
  ): { name: N; type: Ty } & O => {
    return buildField({ name, type, flags: opts });
  };
};

/** Builders for `ISearchFieldDefinition` entries: `id()` is the reserved `id` string field, the rest set the field type and accept `TFieldFlags`; `vector` takes `dimensions`, `distance` and `embed` instead. */
export const field = {
  id: (): { name: 'id'; type: 'string' } => {
    return { name: 'id', type: SearchFieldTypes.STRING };
  },
  string: makeFieldBuilder(SearchFieldTypes.STRING),
  strings: makeFieldBuilder(SearchFieldTypes.STRING_ARRAY),
  number: makeFieldBuilder(SearchFieldTypes.NUMBER),
  numbers: makeFieldBuilder(SearchFieldTypes.NUMBER_ARRAY),
  boolean: makeFieldBuilder(SearchFieldTypes.BOOLEAN),
  booleans: makeFieldBuilder(SearchFieldTypes.BOOLEAN_ARRAY),
  geopoint: makeFieldBuilder(SearchFieldTypes.GEOPOINT),
  /** `vector` carries its own `O` shape (dimensions/distance/embed) instead of routing through `buildField`; the `O extends { optional: true }` conditional makes `optional` appear, in type and at runtime, only when set - keeping `TSearchDocument`'s optional split working. */
  vector: <
    const N extends string,
    const O extends {
      dimensions?: number;
      distance?: TVectorDistance;
      embed?: ISearchEmbedConfig;
      optional?: boolean;
    },
  >(
    name: N,
    opts: O,
  ): { name: N; type: typeof SearchFieldTypes.VECTOR; vector: Omit<O, 'optional'> } & (O extends {
    optional: true;
  }
    ? { optional: true }
    : object) => {
    const { optional: isOptional, ...vector } = opts;
    const base = { name, type: SearchFieldTypes.VECTOR, vector };

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the optional branch of the conditional type cannot be proven from the run-time shape without widening `O`
    return (isOptional ? { ...base, optional: isOptional } : base) as {
      name: N;
      type: typeof SearchFieldTypes.VECTOR;
      vector: Omit<O, 'optional'>;
    } & (O extends { optional: true } ? { optional: true } : object);
  },
};

/** `define()` validates a collection definition and returns it with its field literals preserved. It throws on an empty name or two synonyms with one id. */
export class SearchCollectionFactory {
  /** @throws when two synonym sets in the same collection share an id. */
  private static assertUniqueSynonymIds(opts: {
    name: string;
    synonyms: readonly ISynonym[];
  }): void {
    const { name, synonyms } = opts;
    const seenSynonymIds = new Set<string>();

    for (const synonym of synonyms) {
      if (seenSynonymIds.has(synonym.id)) {
        throw getError({
          message: `[defineSearchCollection] Duplicate synonym id | name: ${name} | id: ${synonym.id}`,
        });
      }

      seenSynonymIds.add(synonym.id);
    }
  }

  /** `<const T>` preserves field literals so `TSearchDocument<typeof X>` can map over them - a plain `T extends ISearchCollectionDefinition` would widen `fields` and lose every literal. */
  static define<const T extends ISearchCollectionDefinition>(opts: T): T {
    const { name, fields, defaultSort, defaultQueryBy, synonyms, engineOverrides } = opts;

    if (!name || name.trim().length === 0) {
      throw getError({
        message: `[defineSearchCollection] Invalid name | name must be non-empty | name: ${String(name)}`,
      });
    }

    if (!fields || fields.length === 0) {
      throw getError({
        message: `[defineSearchCollection] Invalid fields | at least one field is required | name: ${name}`,
      });
    }

    const seenNames = new Set<string>();

    for (const definitionField of fields) {
      if (seenNames.has(definitionField.name)) {
        throw getError({
          message: `[defineSearchCollection] Duplicate field name | name: ${name} | field: ${definitionField.name}`,
        });
      }

      seenNames.add(definitionField.name);

      if (definitionField.nullable && !definitionField.optional) {
        throw getError({
          message: `[defineSearchCollection] Invalid nullable field | nullable needs optional: true | name: ${name} | field: ${definitionField.name}`,
        });
      }
    }

    const idField = fields.find((item) => {
      return item.name === 'id';
    });
    let resolvedFields: readonly ISearchFieldDefinition[] = fields;

    if (!idField) {
      resolvedFields = [field.id(), ...fields];
    } else if (idField.type !== SearchFieldTypes.STRING) {
      throw getError({
        message: `[defineSearchCollection] Invalid id field | id field must be of type string | name: ${name} | type: ${idField.type}`,
      });
    }

    // Engine-neutral rule only: defaultSort must reference an existing field; per-engine constraints (Typesense's numeric-scalar requirement) belong to that engine's compiler.
    if (defaultSort) {
      const sortField = resolvedFields.find((item) => {
        return item.name === defaultSort;
      });

      if (!sortField) {
        throw getError({
          message: `[defineSearchCollection] Invalid defaultSort | field not found | name: ${name} | defaultSort: ${defaultSort}`,
        });
      }
    }

    if (defaultQueryBy) {
      for (const queryByFieldName of defaultQueryBy) {
        const queryByField = resolvedFields.find((item) => {
          return item.name === queryByFieldName;
        });

        if (!queryByField) {
          throw getError({
            message: `[defineSearchCollection] Invalid defaultQueryBy | field not found | name: ${name} | field: ${queryByFieldName}`,
          });
        }

        if (!SearchFieldTypes.isText(queryByField.type)) {
          throw getError({
            message: `[defineSearchCollection] Invalid defaultQueryBy | full-text search matches text fields only (string, string[]) | name: ${name} | field: ${queryByFieldName} | type: ${queryByField.type}`,
          });
        }
      }
    }

    if (synonyms) {
      SearchCollectionFactory.assertUniqueSynonymIds({ name, synonyms });
    }

    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the object is structurally a definition; the caller's literal type, whose `id` field its own type requires, is given back
    return {
      name,
      fields: resolvedFields,
      defaultSort,
      defaultQueryBy,
      synonyms,
      engineOverrides,
    } as T;
  }

  static deriveDocumentSchema(opts: {
    definition: ISearchCollectionDefinition;
    type: TSchemaType;
  }): z.ZodType {
    const { definition, type } = opts;
    // A read fills a nullable field the engine dropped; a write leaves it absent.
    const shape = buildShape(definition.fields, {
      shouldFillNullable: type === SchemaTypes.SELECT,
    });

    switch (type) {
      case SchemaTypes.SELECT: {
        return z.object(shape);
      }
      case SchemaTypes.CREATE: {
        return z.object({ ...shape, id: z.string() });
      }
      case SchemaTypes.UPDATE: {
        return z.object(Value.omit({ source: shape, keys: ['id'] })).partial();
      }
      default: {
        throw getError({
          message: `[deriveSearchDocumentSchema] Invalid schema type | valid: [select | create | update] | name: ${definition.name} | type: ${type}`,
        });
      }
    }
  }
}
