/** The shared subquery cases on libsql. */

import { BaseSqliteDataSource } from '#src/relational/sqlite/datasources/index';
import { LibSQLDriver } from '#src/relational/sqlite/drivers/libsql';
import { BaseSqliteEntity } from '#src/relational/sqlite/models/index';
import {
  DefaultSqliteRepository,
  SoftDeletableSqliteRepository,
} from '#src/relational/sqlite/repositories/index';
import { type Client, createClient } from '@libsql/client';
import type { TNullable } from '@venizia/ignis-helpers/common';
import {
  datasource,
  MetadataRegistry,
  model,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { sql } from 'drizzle-orm';
import { alias, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import {
  defineFieldsSubqueryCases,
  FIELDS_SUBQUERY_SEED,
  subqueryWhere,
  type TSubqueryForm,
} from './fields-subquery-cases.ts';

const columnsOf = () => {
  return {
    id: integer('id').primaryKey(),
    ref: integer('ref'),
    level: integer('level'),
    deletedAt: text('deleted_at'),
  };
};

const recordTableOf = () => {
  return sqliteTable('fields_sub_record', columnsOf());
};

const softTable = sqliteTable('fields_sub_soft', columnsOf());

const links = sqliteTable('fields_sub_link', {
  id: integer('id').primaryKey(),
  ref: integer('ref'),
  level: integer('level'),
});

const marks = sqliteTable('fields_sub_mark', {
  id: integer('id').primaryKey(),
  ref: integer('ref'),
  level: integer('level'),
});

const tables = { links, marks };

let caller: { form: TSubqueryForm; level: TNullable<number> } = { form: 'inSql', level: 1 };

const resolve = () => {
  if (caller.level === null || caller.level === undefined) {
    return caller.level;
  }

  return subqueryWhere({ tables, form: caller.form, level: caller.level });
};

const byDefault = (form: TSubqueryForm) => {
  return {
    query: { filter: { where: subqueryWhere({ tables, form, level: 1 }) } },
  };
};

const unmarked = (level: number) => {
  return {
    id: { ninSql: sql`select ${marks.ref} from ${marks} where ${marks.level} = ${level}` },
  };
};

// A schema key equal to the table name, then one that differs from it.
const sameKey = 'fields_sub_record';

const scopedSame = recordTableOf();

const scopedOther = recordTableOf();

const inSame = recordTableOf();

const inOther = recordTableOf();

const orSame = recordTableOf();

const orOther = recordTableOf();

const openSame = recordTableOf();

const openOther = recordTableOf();

const combinedTable = recordTableOf();

const defaultFieldsTable = recordTableOf();

@model({ name: 'ScopedRecord_libsql', type: 'entity', settings: { access: { resolve } } })
class ScopedRecord extends BaseSqliteEntity<typeof scopedOther> {
  static override schema = scopedOther;
}

@model({ type: 'entity', settings: byDefault('inSql') })
class InRecord extends BaseSqliteEntity<typeof inOther> {
  static override schema = inOther;
}

@model({ type: 'entity', settings: byDefault('or') })
class OrRecord extends BaseSqliteEntity<typeof orOther> {
  static override schema = orOther;
}

@model({ type: 'entity' })
class OpenRecord extends BaseSqliteEntity<typeof openOther> {
  static override schema = openOther;
}

@model({
  type: 'entity',
  settings: {
    access: {
      resolve: () => {
        return unmarked(1);
      },
    },
    query: { filter: { where: unmarked(5) } },
  },
})
class CombinedRecord extends BaseSqliteEntity<typeof combinedTable> {
  static override schema = combinedTable;
}

@model({
  type: 'entity',
  settings: {
    query: {
      filter: { where: subqueryWhere({ tables, form: 'inSql', level: 1 }), fields: ['id'] },
    },
  },
})
class DefaultFieldsRecord extends BaseSqliteEntity<typeof defaultFieldsTable> {
  static override schema = defaultFieldsTable;
}

@model({
  type: 'entity',
  settings: { access: { resolve }, query: { filter: { where: { deletedAt: null } } } },
})
class SoftRecord extends BaseSqliteEntity<typeof softTable> {
  static override schema = softTable;
}

/** One model per datasource whose schema key is the table name. */
const sameNamed = (schema: typeof scopedSame, settings: object) => {
  // Each case declares its own model under the same key, and a name is one model.
  MetadataRegistry.getInstance().models.remove({ name: sameKey });

  @model({ name: sameKey, type: 'entity', settings })
  class SameRecord extends BaseSqliteEntity<typeof schema> {
    static override schema = schema;
  }

  return SameRecord;
};

@datasource({ driver: LibSQLDriver })
class SubqueryDataSource extends BaseSqliteDataSource<
  { url: string },
  TAnyDataSourceSchema,
  {},
  Client
> {
  constructor(opts: { client: Client; name: string; schema: TAnyDataSourceSchema }) {
    super({ name: opts.name, config: { url: ':memory:' }, schema: opts.schema });
    this.client = opts.client;
  }

  override configure(): void {}
}

const client = createClient({ url: ':memory:' });

const sourceOf = (name: string, schema: TAnyDataSourceSchema) => {
  return new SubqueryDataSource({ client, name, schema });
};

const others = sourceOf('SubqueryOthers', {
  ['ScopedRecord_libsql']: scopedOther,
  InRecord: inOther,
  OrRecord: orOther,
  OpenRecord: openOther,
  CombinedRecord: combinedTable,
  DefaultFieldsRecord: defaultFieldsTable,
  SoftRecord: softTable,
});

const repositoryOf = (
  entityClass: ReturnType<typeof sameNamed>,
  schema: typeof scopedSame,
  name: string,
) => {
  return new DefaultSqliteRepository<typeof scopedSame>(sourceOf(name, { [sameKey]: schema }), {
    entityClass,
  });
};

// A subquery referring to the outer row, and one reading the outer table under another name.
const ownTableWheres = (table: typeof openOther) => {
  const peer = alias(table, 'peer');

  return {
    correlated: {
      id: {
        inSql: sql`select ${links.ref} from ${links} where ${links.ref} = ${table.id} and ${links.level} = ${1}`,
      },
    },
    sameTable: {
      id: {
        inSql: sql`select ${peer.id} from ${table} as ${sql.identifier('peer')} where ${peer.level} = ${1}`,
      },
    },
  };
};

const context = {
  tables,
  scoped: [
    new DefaultSqliteRepository<typeof scopedOther>(others, { entityClass: ScopedRecord }),
    repositoryOf(sameNamed(scopedSame, { access: { resolve } }), scopedSame, 'SubqueryScopedSame'),
  ],
  setCaller: (next: typeof caller) => {
    caller = next;
  },
  defaulted: [
    {
      form: 'inSql' as const,
      repository: new DefaultSqliteRepository<typeof inOther>(others, { entityClass: InRecord }),
    },
    {
      form: 'inSql' as const,
      repository: repositoryOf(sameNamed(inSame, byDefault('inSql')), inSame, 'SubqueryInSame'),
    },
    {
      form: 'or' as const,
      repository: new DefaultSqliteRepository<typeof orOther>(others, { entityClass: OrRecord }),
    },
    {
      form: 'or' as const,
      repository: repositoryOf(sameNamed(orSame, byDefault('or')), orSame, 'SubqueryOrSame'),
    },
  ],
  open: [
    {
      repository: new DefaultSqliteRepository<typeof openOther>(others, {
        entityClass: OpenRecord,
      }),
      ...ownTableWheres(openOther),
    },
    {
      repository: repositoryOf(sameNamed(openSame, {}), openSame, 'SubqueryOpenSame'),
      ...ownTableWheres(openSame),
    },
  ],
  combined: new DefaultSqliteRepository<typeof combinedTable>(others, {
    entityClass: CombinedRecord,
  }),
  defaultFields: new DefaultSqliteRepository<typeof defaultFieldsTable>(others, {
    entityClass: DefaultFieldsRecord,
  }),
  soft: new SoftDeletableSqliteRepository<typeof softTable>(others, { entityClass: SoftRecord }),
};

beforeAll(async () => {
  await client.executeMultiple(`
    create table fields_sub_record (id integer primary key, ref integer, level integer, deleted_at text);
    create table fields_sub_soft (id integer primary key, ref integer, level integer, deleted_at text);
    create table fields_sub_link (id integer primary key, ref integer, level integer);
    create table fields_sub_mark (id integer primary key, ref integer, level integer);
    insert into fields_sub_record (id, ref, level) values ${FIELDS_SUBQUERY_SEED.records};
    insert into fields_sub_soft values ${FIELDS_SUBQUERY_SEED.soft};
    insert into fields_sub_link values ${FIELDS_SUBQUERY_SEED.links};
    insert into fields_sub_mark values ${FIELDS_SUBQUERY_SEED.marks};
  `);
}, 30_000);

afterAll(() => {
  client.close();
});

defineFieldsSubqueryCases(() => {
  return context;
});
