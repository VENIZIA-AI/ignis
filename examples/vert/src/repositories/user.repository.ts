import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { User, type userTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { PersistableRepository } from '@venizia/ignis-connectors/postgres';

/** `password` and `secret` are hidden properties, so no read or write here returns them. */
@repository({ model: User, dataSource: PostgresDataSource })
export class UserRepository extends PersistableRepository<typeof userTable> {
  findByUsername(opts: { username: string }) {
    return this.findOne({ filter: { where: { username: opts.username } } });
  }

  findByEmail(opts: { email: string }) {
    return this.findOne({ filter: { where: { email: opts.email } } });
  }
}
