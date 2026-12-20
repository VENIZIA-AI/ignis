import { model } from '@venizia/ignis';
import {
  ModelFactory,
  one,
  PostgresIdEnricher,
  PostgresTzEnricher,
  type TEntityObject,
} from '@venizia/ignis-connectors/postgres';
import { foreignKey, index, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { productTable } from './product.model';
import { saleChannelTable } from './sale-channel.model';

/** The junction table between Product and SaleChannel. */
export const saleChannelProductTable = pgTable(
  'SaleChannelProduct',
  {
    ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
    ...PostgresTzEnricher.generateColumnDefs(),
    productId: text('product_id').notNull(),
    saleChannelId: text('sale_channel_id').notNull(),
  },
  (table) => {
    return [
      unique('UQ_SaleChannelProduct_productId_saleChannelId').on(
        table.productId,
        table.saleChannelId,
      ),
      index('IDX_SaleChannelProduct_productId').on(table.productId),
      index('IDX_SaleChannelProduct_saleChannelId').on(table.saleChannelId),
      foreignKey({
        columns: [table.productId],
        foreignColumns: [productTable.id],
        name: 'FK_SaleChannelProduct_productId_Product_id',
      }),
      foreignKey({
        columns: [table.saleChannelId],
        foreignColumns: [saleChannelTable.id],
        name: 'FK_SaleChannelProduct_saleChannelId_SaleChannel_id',
      }),
    ];
  },
);

/** Each `one()` reads its columns off the matching foreign key. */
@model()
export class SaleChannelProduct extends ModelFactory.defineEntity({
  table: saleChannelProductTable,
  relations: () => {
    return { product: one(productTable), saleChannel: one(saleChannelTable) };
  },
}) {}

export type TSaleChannelProduct = TEntityObject<typeof SaleChannelProduct>;
