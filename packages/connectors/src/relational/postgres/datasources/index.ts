export * from './abstract.ts';
export * from './base.ts';
export * from './common/index.ts';

// `AbstractRelationalDataSource` / `BaseRelationalDataSource` are deliberately NOT aliased here:
// the engine-neutral classes own those names, so re-exporting these would publish two different
// classes under one name across sibling sub-paths. The neutral ones live at
// `@venizia/ignis-connectors/relational`.
export { BasePostgresDataSource as BaseDataSource } from './base.ts';
