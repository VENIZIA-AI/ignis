/** These surfaces are engine-neutral; re-exported so the postgres import paths keep resolving. */
export type {
  IRelationalQueryDialect,
  ITransformedUpdateData,
} from '@/relational/core/query/common';
export * from './dialect';
export * from './filter';
export * from './operators';
export * from './update';
// `getQueryExecutor()` is a required member of `IRelationalDataSource`, so an application with a
// hand-rolled datasource needs this class from the public barrel, not a deep internal path.
export * from './executor';
// The recursive-tree SQL speaks both dialects, so it lives in core and each engine entry re-exports it.
export * from '../../core/query/recursive-tree';
