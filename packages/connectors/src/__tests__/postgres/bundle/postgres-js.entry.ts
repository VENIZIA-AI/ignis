import { PostgresJsDriver } from '../../../relational/postgres/drivers/postgres-js.ts';
import { FilterBuilder } from '../../../index.ts';

export const marker = `${FilterBuilder.name}:${PostgresJsDriver.name}`;
