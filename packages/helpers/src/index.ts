import 'reflect-metadata';

export * from './common/index.ts';
export * from './common/jsx.ts';
export * from './modules/index.ts';
// By leaf: the registries barrel also holds `ProjectRootRegistry`, which the root does not export.
export * from './registries/build-info.registry.ts';
