import type { INamespaceMapping } from '../mapping';

const CHECKS = ['@venizia/dev-configs/checks'];

const LINTERS = ['@venizia/dev-configs', '@venizia/dev-configs/linters'];

const TESTING = ['@venizia/dev-configs/testing'];

/**
 * The functions of `@venizia/dev-configs` that moved into a class. An entry with `keepsOptions` is a
 * function that already took ONE options object: its class method takes the same one.
 */
export const DEV_CONFIGS_MAPPINGS: ReadonlyArray<INamespaceMapping> = [
  {
    modules: CHECKS,
    oldName: 'findCatalogProblems',
    className: 'CatalogCheck',
    method: 'find',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'runModuleCycles',
    className: 'ModuleCyclesCheck',
    method: 'run',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'assertNoWorkspaceExternal',
    className: 'PurityManifest',
    method: 'assertNoWorkspaceExternal',
    params: [{ key: 'manifest' }, { key: 'workspaceScope', optional: true }],
  },
  {
    modules: CHECKS,
    oldName: 'deriveEntries',
    className: 'PurityManifest',
    method: 'deriveEntries',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'assertBrowserEsmEntry',
    className: 'PurityManifest',
    method: 'assertBrowserEsmEntry',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'buildManifest',
    className: 'PurityManifest',
    method: 'build',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'stripBundlerPathComments',
    className: 'PurityProbe',
    method: 'stripBundlerPathComments',
    params: [{ key: 'text' }],
  },
  {
    modules: CHECKS,
    oldName: 'probeEntry',
    className: 'PurityProbe',
    method: 'probeEntry',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'checkPurity',
    className: 'PurityCheck',
    method: 'run',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'listTestTitles',
    className: 'TestControlsCheck',
    method: 'listTitles',
    params: [],
    keepsOptions: true,
  },
  {
    modules: CHECKS,
    oldName: 'checkControls',
    className: 'TestControlsCheck',
    method: 'run',
    params: [],
    keepsOptions: true,
  },
  {
    modules: TESTING,
    oldName: 'rejectionOf',
    className: 'Rejection',
    method: 'of',
    params: [{ key: 'task' }],
  },
  {
    modules: TESTING,
    oldName: 'expectRejection',
    className: 'Rejection',
    method: 'expect',
    params: [],
    keepsOptions: true,
  },
  {
    modules: TESTING,
    oldName: 'findRepositoryRoot',
    className: 'RepoTmp',
    method: 'findRoot',
    params: [{ key: 'start', optional: true }],
  },
  {
    modules: TESTING,
    oldName: 'useRepoTmp',
    className: 'RepoTmp',
    method: 'apply',
    params: [],
    keepsOptions: true,
  },
  {
    modules: TESTING,
    oldName: 'spawnSyncBounded',
    className: 'Spawn',
    method: 'syncBounded',
    params: [],
    keepsOptions: true,
  },
  {
    modules: LINTERS,
    oldName: 'readField',
    className: 'AstNode',
    method: 'readField',
    params: [],
    keepsOptions: true,
  },
  {
    modules: LINTERS,
    oldName: 'nodeType',
    className: 'AstNode',
    method: 'getType',
    params: [],
    keepsOptions: true,
  },
];
