export { BaseHelper } from './modules/base';
// By name, never `export *` from `./modules/env`: that barrel also carries `Environment` and
// `AppEnvs`, both of which read `process.env`.
export { EnvironmentNames } from './modules/env/names';
export * from './modules/error';
export { LogLevels } from './modules/logger/common/types';
export type { ILogger, ILoggerProvider, TLogLevel } from './modules/logger/common/types';
// The one way to get a logger, the same in the browser and on the server: `LoggerFactory` imports nothing from node, and its
// default provider is the console. An application chooses another with `LoggerFactory.use({ provider, level })`.
export { ConsoleLogger } from './modules/logger/base/console';
export { LoggerFactory } from './modules/logger/factory';
export * from './modules/network/http-request/fetcher/base-fetcher';
export * from './modules/network/http-request/fetcher/common';
// The node fetcher carries no node builtin - its one `querystring.stringify` is written out - so the
// framework HTTP layer is reachable from a browser bundle, and a connector on HTTP need not
// re-implement one.
export * from './modules/network/http-request/fetcher/native-fetcher';
export * from './modules/network/http-request/base-network-request';
export { Parser } from './modules/parser';
export * from './modules/pool';
export * from './modules/queue/internal/hf';
export * from './modules/temporal';
export * from './modules/uid';
// The url guard, pure half only: `UrlPolicy` decides a url and a literal address with string and
// number work. Its sibling `UrlGuard` reaches `node:dns` and stays out of this subpath.
export * from './modules/network/utilities/url-safety/common/constants';
export type {
  IUrlSafetyPolicy,
  IUrlTrustedHosts,
  TTrustedOrigin,
} from './modules/network/utilities/url-safety/common/types';
export {
  UrlFetchError,
  UrlSafetyErrors,
} from './modules/network/utilities/url-safety/common/errors';
export * from './modules/network/utilities/url-safety/policy';
export * from './modules/network/utilities/query-string';
export * from './modules/network/utilities/query-string.constant';
export * from './modules/network/utilities/url-builder';
export { RetryBackoffStrategies, RetryJitterModes } from './modules/retry/common/constants';
export type { TRetryBackoffStrategy, TRetryJitterMode } from './modules/retry/common/constants';
export type { IRetryBackoffOptions, IRetryContext } from './modules/retry/common/types';
export { RetryUtility } from './utilities/retry.utility';
export { AbortSignals } from './utilities/abort-signals';
export type { TToggle } from './common/types/toggle';
export { Toggle } from './utilities/toggle';
export { SlugHelper } from './modules/slug/helper';
export { TreeBuilder } from './modules/tree/builder';
export type {
  IBuildOptions,
  IHeightWhereOptions,
  ILeavesOptions,
  INodeWithPath,
  IPrintOptions,
  ITreeNode,
  IWalkAsyncOptions,
  IWalkOptions,
  TNodePredicate,
  TOnVisit,
  TOnVisitAsync,
} from './modules/tree/common/types';
export { TreeWalker } from './modules/tree/walk';

// Pure value/type utilities that already live under the root barrel's `./utilities` re-export -
// that barrel also carries node-only siblings (module.utility.ts, request.utility.ts), so it
// cannot itself become a subpath. Named one at a time here instead of widening the barrel: every
// symbol below is verified free of node builtins/globals.
export { BuildInfoRegistry } from './registries/build-info.registry';
export type { IBuildInfo, TBuildInfoRecord } from './registries/build-info.registry';
export { EchoUtility } from './utilities/echo.utility';
export { PerformanceUtility } from './utilities/performance.utility';
export { Execution, ExecutionFrames, ExecutionModes } from './modules/execution';
export type {
  IExecutionFrame,
  IExecutionRunner,
  IExecutionValues,
  TExecutionMode,
  TExecutionRunOptions,
  TExecutionRunSyncOptions,
} from './modules/execution';
export { FormBodyUtility, RequestBodyErrors } from './utilities/form-body.utility';
export { ProjectRootRegistry } from './registries/project-root.registry';

// `ECDH` is the one crypto algorithm that is browser-pure: it runs over `crypto.subtle`, `btoa` and `atob`. It and its
// base class come by leaf path, never the algorithms barrel, which also carries `AES` and `RSA`
// (server code: they use `Buffer`, and `AES` reads files with `node:fs`).
export { AbstractCryptoAlgorithm } from './modules/crypto/algorithms/abstract.algorithm';
export { ECDH } from './modules/crypto/algorithms/ecdh.algorithm';
export type {
  ECDHAlgorithmType,
  IECDHEncryptedPayload,
  IECDHExtraOptions,
} from './modules/crypto/algorithms/ecdh.algorithm';

// Type-only: erased at compile time, so re-exporting these carries no runtime/bundle cost even
// though the concrete classes they describe (the other crypto algorithms, the ioredis-backed helper) are not
// themselves part of this pure surface.
export { AESAlgorithms } from './modules/crypto/algorithms/aes.constant';
export type { AESAlgorithmType } from './modules/crypto/algorithms/aes.constant';
export type { IRedisHelper } from './modules/redis/common/interfaces';
