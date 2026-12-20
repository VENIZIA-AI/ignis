import { PGliteDataSource } from '#src/datasources/pglite.datasource';
import { Comment, type commentTable } from '#src/models/note.model';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { repository } from '@venizia/ignis-kernel';

@repository({ model: Comment, dataSource: PGliteDataSource })
export class CommentRepository extends DefaultCRUDRepository<typeof commentTable> {}
