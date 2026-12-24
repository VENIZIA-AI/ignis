/**
 * The persistence contract, and nothing about how a row is served or validated.
 *
 * A repository talks to a datasource. `AbstractDataSource` is engine-neutral - its only required
 * member is `configure()` - so "an HTTP request to another server" is a datasource in the same sense
 * Drizzle-over-Postgres is one: same role, different transport. This entry exists so a consumer can
 * implement that without taking the OpenAPI layer, which `base/repositories` reaches through
 * `query-schemas` and `result-schemas`.
 *
 * Both halves already speak `@venizia/ignis-filter`, so a consumer on another transport shares the
 * query vocabulary rather than translating into one.
 *
 * Weight is a contract, checked by `src/__tests__/bundle/browser-weight.test.ts`.
 */

export { AbstractRepository } from '#src/repositories/core/abstract';
export { AbstractDataSource } from '#src/datasources/abstract';
export { DataSourceRoot } from '#src/datasources/root';

export type {
  ICreatableRepository,
  ICRUDRepository,
  IDeletableRepository,
  IPersistableRepository,
  IReadableRepository,
  IRepository,
  IUpdatableRepository,
} from '#src/repositories/common/types/contracts';

export type { IBaseRepository } from '#src/repositories/common/types/base-repository';
export { DataRange } from '#src/repositories/common/types/results';

// How a client reads what an IGNIS server answers - shared by the http connector and any client
// that reads the same server without it.
export { HTTPExtraRequest } from '#src/repositories/common/extra-request';
export type { TExtraRequest, TExtraResult } from '#src/repositories/common/extra-request';

// What a repository on any transport raises and bounds itself by - the constants and the search error codes.
export {
  DEFAULT_LIMIT,
  DEFAULT_MAX_LIMIT,
  RepositoryOperationScopes,
  RepositoryTypes,
} from '#src/repositories/common/constants';
export type { TRepositoryType } from '#src/repositories/common/constants';
export { SearchErrorCodes } from '#src/common/error-codes';
export type { TCount, TDataRange, TDataWithRange } from '#src/repositories/common/types/results';

export type { IDataSource } from '#src/datasources/common/types';

// `IRepository` names an entity, so a consumer implementing the contract needs the base to extend.
// Engine-neutral like the datasource: a name, `getSchema({ type })`, and an id type.
export { AbstractEntity } from '#src/models/base';
export { AuditFields, SchemaTypes } from '#src/models/common/constants';
export type { TIdSchemaType, TSchemaType } from '#src/models/common/index';
export { EntityId } from '#src/models/common/entity-id';

// The query vocabulary both transports share.
export type {
  TByIdFilter,
  TFields,
  TFilter,
  TInclusion,
  TRow,
  TSelectedRow,
  TWhere,
} from '@venizia/ignis-filter';

// What a repository on any transport needs to refuse a request filter that names a hidden property.
export { RequestFilterParts } from '#src/repositories/common/request-filter-guard';
export type {
  IRequestFilterJudge,
  IRequestFilterShape,
  TRequestFilterClause,
  TRequestFilterPart,
  TRequestFilterPiece,
} from '#src/repositories/common/request-filter-guard';
