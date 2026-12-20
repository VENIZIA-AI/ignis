import { FilterBuilder } from '../../../index.ts';
import { NodePostgresDriver } from '../../../relational/postgres/drivers/node-postgres.ts';

export const marker = `${FilterBuilder.name}:${NodePostgresDriver.name}`;
