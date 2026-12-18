import { SqliteDataSource } from '#src/datasources/sqlite.datasource';
import { Comment, type commentTable } from '#src/models/note.model';
import { repository } from '@venizia/ignis';
import { DefaultSqliteRepository } from '@venizia/ignis-connectors/sqlite';

@repository({ model: Comment, dataSource: SqliteDataSource })
export class CommentRepository extends DefaultSqliteRepository<typeof commentTable> {}
