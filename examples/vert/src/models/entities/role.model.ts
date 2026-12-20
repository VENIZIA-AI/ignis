import { AuthModelColumn, model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { pgTable } from 'drizzle-orm/pg-core';

export const roleTable = pgTable('Role', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumn.buildRole(),
});

@model()
export class Role extends ModelFactory.defineEntity({ table: roleTable }) {}

export type TRole = TEntityObject<typeof Role>;
