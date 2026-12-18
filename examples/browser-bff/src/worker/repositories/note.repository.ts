import { PGliteDataSource } from '#src/datasources/pglite.datasource';
import { Note, type noteTable } from '#src/models/note.model';
import { repository } from '@venizia/ignis-kernel';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Note, dataSource: PGliteDataSource })
export class NoteRepository extends DefaultCRUDRepository<typeof noteTable> {}
