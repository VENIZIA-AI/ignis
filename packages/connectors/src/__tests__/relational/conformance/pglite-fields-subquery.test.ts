/** The shared subquery cases on a real Postgres engine (PGlite). */

import { BasePostgresDataSource } from '#src/relational/postgres/datasources/index';
import { PGliteDriver } from '#src/relational/postgres/drivers/pglite';
import { BasePostgresEntity } from '#src/relational/postgres/models/index';
import type { PGlite } from '@electric-sql/pglite';
import type { TNullable } from '@venizia/ignis-helpers/common';
import {
  datasource,
  MetadataRegistry,
  model,
  type TAnyDataSourceSchema,
} from '@venizia/ignis-kernel';
import { afterAll, beforeAll } from 'bun:test';
import { sql } from 'drizzle-orm';
import { alias, integer, pgSchema, pgTable, text } from 'drizzle-orm/pg-core';
import { EmptyPGlite } from '../fixtures/empty-pglite.ts';
import {
  defineFieldsSubqueryCases,
  FIELDS_SUBQUERY_SEED,
  subqueryWhere,
  type TSubqueryForm,
} from './fields-subquery-cases.ts';
import { PGliteDefaultRepository, PGliteSoftDeletableRepository } from './pglite-repositories.ts';

const columnsOf = () => {
  return {
    id: integer('id').primaryKey(),
    ref: integer('ref'),
    level: integer('level'),
    deletedAt: text('deleted_at'),
  };
};

const recordTableOf = () => {
  return pgTable('fields_sub_record', columnsOf());
};

const softTable = pgTable('fields_sub_soft', columnsOf());

const links = pgTable('fields_sub_link', {
  id: integer('id').primaryKey(),
  ref: integer('ref'),
  level: integer('level'),
});

const marks = pgTable('fields_sub_mark', {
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

const spacedTable = pgSchema('fields_sub_space').table('record', columnsOf());

@model({ name: 'ScopedRecord_pglite', type: 'entity', settings: { access: { resolve } } })
class ScopedRecord extends BasePostgresEntity<typeof scopedOther> {
  static override schema = scopedOther;
}

@model({ type: 'entity', settings: byDefault('inSql') })
class InRecord extends BasePostgresEntity<typeof inOther> {
  static override schema = inOther;
}

@model({ type: 'entity', settings: byDefault('or') })
class OrRecord extends BasePostgresEntity<typeof orOther> {
  static override schema = orOther;
}

@model({ type: 'entity' })
class OpenRecord extends BasePostgresEntity<typeof openOther> {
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
class CombinedRecord extends BasePostgresEntity<typeof combinedTable> {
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
class DefaultFieldsRecord extends BasePostgresEntity<typeof defaultFieldsTable> {
  static override schema = defaultFieldsTable;
}

@model({
  type: 'entity',
  settings: { access: { resolve }, query: { filter: { where: { deletedAt: null } } } },
})
class SoftRecord extends BasePostgresEntity<typeof softTable> {
  static override schema = softTable;
}

@model({ type: 'entity' })
class SpacedRecord extends BasePostgresEntity<typeof spacedTable> {
  static override schema = spacedTable;
}

/** One model per datasource whose schema key is the table name. */
const sameNamed = (schema: typeof scopedSame, settings: object) => {
  // Each case declares its own model under the same key, and a name is one model.
  MetadataRegistry.getInstance().models.remove({ name: sameKey });

  @model({ name: sameKey, type: 'entity', settings })
  class SameRecord extends BasePostgresEntity<typeof schema> {
    static override schema = schema;
  }

  return SameRecord;
};

@datasource({ driver: PGliteDriver })
class SubqueryDataSource extends BasePostgresDataSource<{}, TAnyDataSourceSchema, {}, PGlite> {
  constructor(opts: { client: PGlite; name: string; schema: TAnyDataSourceSchema }) {
    super({ name: opts.name, config: {}, schema: opts.schema });
    this.client = opts.client;
  }

  override configure(): void {}

  override getConnectionString(): string {
    return 'pglite://memory';
  }
}

const client = EmptyPGlite.create();

const sourceOf = (name: string, schema: TAnyDataSourceSchema) => {
  return new SubqueryDataSource({ client, name, schema });
};

const others = sourceOf('SubqueryOthers', {
  ['ScopedRecord_pglite']: scopedOther,
  InRecord: inOther,
  OrRecord: orOther,
  OpenRecord: openOther,
  CombinedRecord: combinedTable,
  DefaultFieldsRecord: defaultFieldsTable,
  SoftRecord: softTable,
  SpacedRecord: spacedTable,
});

const repositoryOf = (
  entityClass: ReturnType<typeof sameNamed>,
  schema: typeof scopedSame,
  name: string,
) => {
  return new PGliteDefaultRepository<typeof scopedSame>(sourceOf(name, { [sameKey]: schema }), {
    entityClass,
  });
};

// A subquery referring to the outer row, and one reading the outer table under another name.
const ownTableWheres = (table: typeof openOther | typeof spacedTable) => {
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
    new PGliteDefaultRepository<typeof scopedOther>(others, { entityClass: ScopedRecord }),
    repositoryOf(sameNamed(scopedSame, { access: { resolve } }), scopedSame, 'SubqueryScopedSame'),
  ],
  setCaller: (next: typeof caller) => {
    caller = next;
  },
  defaulted: [
    {
      form: 'inSql' as const,
      repository: new PGliteDefaultRepository<typeof inOther>(others, { entityClass: InRecord }),
    },
    {
      form: 'inSql' as const,
      repository: repositoryOf(sameNamed(inSame, byDefault('inSql')), inSame, 'SubqueryInSame'),
    },
    {
      form: 'or' as const,
      repository: new PGliteDefaultRepository<typeof orOther>(others, { entityClass: OrRecord }),
    },
    {
      form: 'or' as const,
      repository: repositoryOf(sameNamed(orSame, byDefault('or')), orSame, 'SubqueryOrSame'),
    },
  ],
  open: [
    {
      repository: new PGliteDefaultRepository<typeof openOther>(others, {
        entityClass: OpenRecord,
      }),
      ...ownTableWheres(openOther),
    },
    {
      repository: repositoryOf(sameNamed(openSame, {}), openSame, 'SubqueryOpenSame'),
      ...ownTableWheres(openSame),
    },
    {
      repository: new PGliteDefaultRepository<typeof spacedTable>(others, {
        entityClass: SpacedRecord,
      }),
      ...ownTableWheres(spacedTable),
    },
  ],
  combined: new PGliteDefaultRepository<typeof combinedTable>(others, {
    entityClass: CombinedRecord,
  }),
  defaultFields: new PGliteDefaultRepository<typeof defaultFieldsTable>(others, {
    entityClass: DefaultFieldsRecord,
  }),
  soft: new PGliteSoftDeletableRepository<typeof softTable>(others, { entityClass: SoftRecord }),
};

beforeAll(async () => {
  await client.exec(`
    create table fields_sub_record (id integer primary key, ref integer, level integer, deleted_at text);
    create table fields_sub_soft (id integer primary key, ref integer, level integer, deleted_at text);
    create table fields_sub_link (id integer primary key, ref integer, level integer);
    create table fields_sub_mark (id integer primary key, ref integer, level integer);
    insert into fields_sub_record (id, ref, level) values ${FIELDS_SUBQUERY_SEED.records};
    insert into fields_sub_soft values ${FIELDS_SUBQUERY_SEED.soft};
    insert into fields_sub_link values ${FIELDS_SUBQUERY_SEED.links};
    insert into fields_sub_mark values ${FIELDS_SUBQUERY_SEED.marks};
    create schema fields_sub_space;
    create table fields_sub_space.record (id integer primary key, ref integer, level integer, deleted_at text);
    insert into fields_sub_space.record (id, ref, level) values ${FIELDS_SUBQUERY_SEED.records};
  `);
}, 30_000);

afterAll(async () => {
  await client.close();
});

defineFieldsSubqueryCases(() => {
  return context;
});
