import 'reflect-metadata';

export * from './common';
export * from './common/jsx';
export * from './modules';
// By leaf: the registries barrel also holds `ProjectRootRegistry`, which the root does not export.
export * from './registries/build-info.registry';
export * from './utilities';
