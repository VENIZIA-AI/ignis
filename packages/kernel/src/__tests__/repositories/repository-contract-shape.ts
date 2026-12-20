/**
 * Never run. `tsc` checks the body during the build, which is the point: this is the shape a
 * consumer on a NON-SQL transport has to write, and it compiles or the build fails.
 *
 * It exists because every line below was a compile error first - each one is friction a consumer
 * would hit and have to guess its way out of:
 *
 * - `AbstractRepository` demands TWELVE abstract members, so a read-only resource would have to stub
 *   `create`/`updateById`/`deleteById`. Implementing `IReadableRepository` is the lighter path.
 * - `find` is an OVERLOAD with a range variant. One signature does not satisfy it.
 * - The capability contracts need only `dataSource` (`IBaseRepository`): a remote resource has no
 *   local model, so it declares no `entity`.
 * - `AbstractDataSource` declares `name`/`settings`/`schema` as fields with no constructor to set
 *   them; a subclass assigns them itself.
 */
import { AbstractDataSource } from '#src/repository';
import type {
  IReadableRepository,
  TByIdFilter,
  TCount,
  TDataWithRange,
  TFilter,
  TWhere,
} from '#src/repository';

/** The transport. `configure()` is the only required METHOD; `name`/`settings`/`schema` are declared fields a subclass assigns. */
class HTTPDataSource extends AbstractDataSource<{ baseURL: string }> {
  override name = 'http';
  override settings: { baseURL: string };
  override schema = {} as never;

  constructor(opts: { baseURL: string }) {
    super({ scope: HTTPDataSource.name });
    this.settings = { baseURL: opts.baseURL };
  }

  async configure(): Promise<void> {}
}

type TTicket = { id: string; title: string };

/** The repository, on the READ contract rather than the 12-member abstract class. */
class TicketAPI implements IReadableRepository<TTicket, {}> {
  dataSource = new HTTPDataSource({ baseURL: 'https://api.example.com' });

  async count(_opts: { where: TWhere<TTicket>; options?: {} }): Promise<TCount> {
    return { count: 0 };
  }

  async existsWith(_opts: { where: TWhere<TTicket>; options?: {} }): Promise<boolean> {
    return false;
  }

  // Two signatures, because the contract declares `find` as an overload with a range variant.
  async find<R = TTicket>(opts: {
    filter: TFilter<TTicket>;
    options: { shouldQueryRange: true };
  }): Promise<TDataWithRange<R>>;
  async find<R = TTicket>(opts: { filter?: TFilter<TTicket>; options?: {} }): Promise<Array<R>>;
  async find<R = TTicket>(_opts: {
    filter?: TFilter<TTicket>;
    options?: object;
  }): Promise<Array<R> | TDataWithRange<R>> {
    return [];
  }

  async findOne<R = TTicket>(_opts: {
    filter?: TFilter<TTicket>;
    options?: {};
  }): Promise<R | null> {
    return null;
  }

  async findById<R = TTicket>(_opts: {
    id: string;
    filter?: TByIdFilter<TTicket, any>;
    options?: {};
  }): Promise<R | null> {
    return null;
  }
}

export { HTTPDataSource, TicketAPI };
