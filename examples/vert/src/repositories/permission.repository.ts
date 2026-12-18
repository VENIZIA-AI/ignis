import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Permission, type permissionTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Permission, dataSource: PostgresDataSource })
export class PermissionRepository extends DefaultCRUDRepository<typeof permissionTable> {}
