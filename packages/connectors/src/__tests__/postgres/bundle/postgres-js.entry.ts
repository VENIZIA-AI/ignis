import { FilterBuilder } from '../../../index.ts';
import { PostgresJsDriver } from '../../../relational/postgres/drivers/postgres-js.ts';

export const marker = `${FilterBuilder.name}:${PostgresJsDriver.name}`;
