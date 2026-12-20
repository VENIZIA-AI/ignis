import { model } from '@venizia/ignis';
import {
  many,
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { boolean, index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { saleChannelProductTable } from './sale-channel-product.model';

export const saleChannelTable = pgTable(
  'SaleChannel',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (table) => {
    return [
      unique('UQ_SaleChannel_code').on(table.code),
      index('IDX_SaleChannel_name').on(table.name),
      index('IDX_SaleChannel_isActive').on(table.isActive),
    ];
  },
);

/** Many-to-many with Product through SaleChannelProduct. */
@model()
export class SaleChannel extends ModelFactory.defineEntity({
  table: saleChannelTable,
  relations: () => {
    return {
      saleChannelProducts: many(saleChannelProductTable, { relationName: 'saleChannel' }),
    };
  },
}) {}

export type TSaleChannel = TEntityObject<typeof SaleChannel>;
