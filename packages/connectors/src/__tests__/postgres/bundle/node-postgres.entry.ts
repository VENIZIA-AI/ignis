import { NodePostgresDriver } from '../../../relational/postgres/drivers/node-postgres.ts';
import { FilterBuilder } from '../../../index.ts';

export const marker = `${FilterBuilder.name}:${NodePostgresDriver.name}`;
