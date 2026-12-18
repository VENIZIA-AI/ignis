import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { integer, sqliteTable, SQLiteSyncDialect, text } from 'drizzle-orm/sqlite-core';
import {
  RecursiveTreeDirections,
  RecursiveTreeSQL,
} from '#src/relational/core/query/recursive-tree';

const nodes = sqliteTable('comment_nodes', {
  id: text('id').primaryKey(),
  parentId: text('parent_id'),
  weight: integer('weight'),
});

const dialect = new SQLiteSyncDialect();

/**
 * A line comment ends a fragment the app wrote; it must not swallow the bracket and the terms after it. */
describe('RecursiveTreeSQL.walk - a line comment in an app fragment', () => {
  const idsOf = ({ fragment }: { fragment: 'filter' | 'anchorFilter' | 'recursiveFilter' }) => {
    const db = new Database(':memory:');
    db.run(
      "create table comment_nodes (id text primary key, parent_id text, weight integer); insert into comment_nodes values ('a', null, 1), ('b', 'a', 2), ('c', 'b', 3)",
    );
    const walked = RecursiveTreeSQL.walk({
      name: 'walked',
      table: nodes,
      rootId: 'a',
      direction: RecursiveTreeDirections.DOWN,
      maxDepth: 5,
      [fragment]: sql.raw(
        fragment === 'filter' ? 't.weight < 3 -- a note' : 'weight < 3 -- a note',
      ),
    });
    const { sql: statement, params } = dialect.sqlToQuery(
      sql`${walked} select id from walked order by id`,
    );

    return db
      .query(statement)
      .all(...params.map(String))
      .map((row) => {
        return Reflect.get(Object(row), 'id');
      });
  };

  for (const fragment of ['filter', 'anchorFilter', 'recursiveFilter'] as const) {
    test(`${fragment}`, () => {
      // The anchor filter keeps only the anchor row's own test: the recursive term is not filtered by it.
      expect(idsOf({ fragment })).toEqual(
        fragment === 'anchorFilter' ? ['a', 'b', 'c'] : ['a', 'b'],
      );
    });
  }
});
