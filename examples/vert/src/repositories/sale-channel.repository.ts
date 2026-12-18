import { PostgresDataSource } from '#src/datasources/postgres.datasource';
import { SaleChannel, type saleChannelTable } from '#src/models/entities/index';
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';

@repository({ model: SaleChannel, dataSource: PostgresDataSource })
export class SaleChannelRepository extends DefaultCRUDRepository<typeof saleChannelTable> {
  findByCode(opts: { code: string }) {
    return this.findOne({ filter: { where: { code: opts.code } } });
  }

  findActiveChannels() {
    return this.find({ filter: { where: { isActive: true } } });
  }

  /** A nested include: the channel, its junction rows, and the product behind each. */
  findWithProducts(opts: { saleChannelId: string }) {
    return this.findOne({
      filter: {
        where: { id: opts.saleChannelId },
        include: [
          { relation: 'saleChannelProducts', scope: { include: [{ relation: 'product' }] } },
        ],
      },
    });
  }
}
