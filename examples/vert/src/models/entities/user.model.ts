import { AuthModelColumn, model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { pgTable, text } from 'drizzle-orm/pg-core';

export const userTable = pgTable('User', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  ...AuthModelColumn.buildUser({ idType: 'string' }),
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  password: text('password'),
  secret: text('secret'),
});

/** `properties.hidden` keeps `password` and `secret` out of every repository read and write response. */
@model({ settings: { properties: { hidden: ['password', 'secret'] } } })
export class User extends ModelFactory.defineEntity({ table: userTable }) {}

export type TUser = TEntityObject<typeof User>;
