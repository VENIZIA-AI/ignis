import { model } from '@venizia/ignis';
import {
  SqliteIdEnricher,
  SqliteTzEnricher,
  many,
  ModelFactory,
  one,
  type TEntityObject,
} from '@venizia/ignis-connectors/sqlite';
import { type AnySQLiteColumn, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// SQLite has no `jsonb` or `timestamptz` storage class, so both become text columns.
export const noteTable = sqliteTable('notes', {
  ...SqliteIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  title: text('title').notNull(),
  body: text('body'),
  metadata: text('metadata', { mode: 'json' }).$type<{ tags?: string[]; pinned?: boolean }>(),
  ...SqliteTzEnricher.generateColumnDefs({
    modified: { use: false },
    deleted: { use: false },
  }),
});

export const commentTable = sqliteTable('comments', {
  ...SqliteIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  noteId: text('note_id')
    .notNull()
    .references(
      (): AnySQLiteColumn => {
        return noteTable.id;
      },
      { onDelete: 'cascade' },
    ),
  text: text('text').notNull(),
});

@model()
export class Note extends ModelFactory.defineEntity({
  table: noteTable,
  relations: () => {
    return { comments: many(commentTable, { relationName: 'note' }) };
  },
}) {}

/** `one(noteTable)` reads its columns off the single foreign key `note_id`. */
@model()
export class Comment extends ModelFactory.defineEntity({
  table: commentTable,
  relations: () => {
    return { note: one(noteTable) };
  },
}) {}

export type TNote = TEntityObject<typeof Note>;

export type TComment = TEntityObject<typeof Comment>;
