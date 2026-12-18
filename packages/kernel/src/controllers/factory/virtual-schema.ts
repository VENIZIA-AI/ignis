import { z } from '@hono/zod-openapi';
import type { IVirtualColumn } from '#src/helpers/inversion/common/types/model';
import { VirtualColumnTypes } from '#src/models/common/constants';
import type { TAnyObjectSchema } from '#src/controllers/common/schema-builders';

/** The documented shape of a virtual column's value, by its declared type; a client reads one only by naming it in `fields`. */
const valueOf = (opts: { type: IVirtualColumn['type'] }) => {
  switch (opts.type) {
    case VirtualColumnTypes.TEXT: {
      return z.string();
    }
    case VirtualColumnTypes.INTEGER: {
      return z.number().int();
    }
    case VirtualColumnTypes.REAL: {
      return z.number();
    }
    case VirtualColumnTypes.BOOLEAN: {
      return z.boolean();
    }
    default: {
      return z.unknown();
    }
  }
};

/** The response schema of a model: its columns, and each virtual column that is not hidden as an optional, nullable property. */
export class VirtualSchema {
  static extend(opts: {
    schema: TAnyObjectSchema;
    virtual?: Record<string, IVirtualColumn>;
    hidden?: ReadonlyArray<string>;
  }): TAnyObjectSchema {
    const { schema, virtual = {}, hidden = [] } = opts;
    const shown = Object.entries(virtual).filter(([name]) => {
      return !hidden.includes(name);
    });

    if (shown.length === 0) {
      return schema;
    }

    return schema.extend(
      Object.fromEntries(
        shown.map(([name, { type }]) => {
          return [name, valueOf({ type }).nullable().optional()];
        }),
      ),
    );
  }
}
