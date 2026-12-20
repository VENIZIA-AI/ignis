import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Role, type roleTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Role, dataSource: PostgresDataSource })
export class RoleRepository extends DefaultCRUDRepository<typeof roleTable> {}
