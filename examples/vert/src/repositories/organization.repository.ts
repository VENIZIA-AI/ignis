import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { Organization, type organizationTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: Organization, dataSource: PostgresDataSource })
export class OrganizationRepository extends DefaultCRUDRepository<typeof organizationTable> {}
