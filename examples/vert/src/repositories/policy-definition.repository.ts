import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { PolicyDefinition, type policyDefinitionTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: PolicyDefinition, dataSource: PostgresDataSource })
export class PolicyDefinitionRepository extends DefaultCRUDRepository<
  typeof policyDefinitionTable
> {}
