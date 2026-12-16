// Must precede the scope import below: avoids a circular-import TDZ error.
import '@venizia/ignis-kernel';

import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { MetadataRegistry, model } from '@venizia/ignis-kernel';
import { ExecutionFrames } from '@venizia/ignis-helpers/core';
import { integer, pgTable, text } from 'drizzle-orm/pg-core';
import { ScopeFilterUtility } from '@/common/scope-filter';
import { BasePostgresEntity } from '@/relational/postgres/models';

const table = pgTable('columns_list_things', {
  id: integer('id').primaryKey(),
  tenant: text('tenant'),
});

@model({
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return { tenant: 'a' };
      },
      // @ts-expect-error: `columns` is typed as a list; an untyped model can give a string
      columns: 'tenant',
    },
  },
})
class Thing extends BasePostgresEntity<typeof table> {
  static override schema = table;
}

// The class registers itself when this file loads; the registry is shared with every later file, so the bad entry leaves with this one.
afterAll(() => {
  MetadataRegistry.getInstance().models.remove({ name: Thing.name });
});

describe('a wrong access column list', () => {
  test('is refused at boot with the setting in the message', () => {
    expect(Thing.name).toBe('Thing');
    const spy = spyOn(ExecutionFrames, 'isInstalled').mockReturnValue(true);

    try {
      expect(() => {
        return ScopeFilterUtility.assertScopeFilterSupported({});
      }).toThrow('columns must be a non-empty list');
    } finally {
      spy.mockRestore();
    }
  });
});
