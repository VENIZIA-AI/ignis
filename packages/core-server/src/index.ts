import 'reflect-metadata';

export * from '@venizia/ignis-kernel';

export * from './applications/index.ts';
export * from './controllers/index.ts';
export * from './execution/index.ts';
export * from './metadata/index.ts';
export * from './common/index.ts';
export * from './components/index.ts';
export * from './connectors/index.ts';
export * from './helpers/index.ts';
export * from './components/auth/authorize/adapters/drizzle-result.ts';

/**
 * `IApplicationConfigs` from THIS package is the server flavour - the kernel's shape plus `host` and
 * `port`. An application built on `@venizia/ignis` always has a socket, so it should see both.
 *
 * Explicit, and here in the entry module rather than in a barrel: a name exported by two different
 * `export *` lines is ambiguous and TypeScript then exports NEITHER, silently. An explicit export
 * beats every star export, so this line is what makes the widened shape win.
 */
export type { IServerApplicationConfigs as IApplicationConfigs } from './applications/common/types.ts';
