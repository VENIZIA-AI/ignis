import { SupabaseDataSource } from '#src/datasources/supabase.datasource';
import { Note, type noteTable } from '#src/models/note.model';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

/**
 * An ordinary repository. Nothing here knows about RLS - the rows it is allowed to see are decided by
 * the database, from the auth context the caller's transaction carries.
 */
@repository({ model: Note, dataSource: SupabaseDataSource })
export class NoteRepository extends DefaultCRUDRepository<typeof noteTable> {}
