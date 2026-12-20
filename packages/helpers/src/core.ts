export { BaseHelper } from './modules/base.ts';
// By name, never `export *` from `./modules/env`: that barrel also carries `Environment` and
// `AppEnvs`, both of which read `process.env`.
export { EnvironmentNames } from './modules/env/names.ts';
export * from './modules/error/index.ts';
export { LogLevels } from './modules/logger/common/types.ts';
export type { ILogger, ILoggerProvider, TLogLevel } from './modules/logger/common/types.ts';
// The one way to get a logger, the same in the browser and on the server: `LoggerFactory` imports nothing from node, and its
// default provider is the console. An application chooses another with `LoggerFactory.use({ provider, level })`.
export { ConsoleLogger } from './modules/logger/console.ts';
export { LoggerFactory } from './modules/logger/factory/index.ts';
export * from './modules/network/http-request/fetcher/base-fetcher.ts';
export * from './modules/network/http-request/fetcher/common/index.ts';
// The node fetcher carries no node builtin - its one `querystring.stringify` is written out - so the
// framework HTTP layer is reachable from a browser bundle, and a connector on HTTP need not
// re-implement one.
export * from './modules/network/http-request/fetcher/native-fetcher.ts';
export * from './modules/network/http-request/base-network-request.ts';
export { Parser } from './modules/parser/index.ts';
export * from './modules/pool/index.ts';
export * from './modules/queue/internal/hf/index.ts';
export * from './modules/temporal/index.ts';
export * from './modules/uid/index.ts';
// The url guard, pure half only: `URLPolicy` decides a url and a literal address with string and
// number work. Its sibling `URLGuard` reaches `node:dns` and stays out of this subpath.
export * from './modules/network/url/safety/common/constants.ts';
export type {
  IURLSafetyPolicy,
  IURLTrustedHosts,
  TTrustedOrigin,
} from './modules/network/url/safety/common/types.ts';
export { URLFetchError, URLSafetyErrors } from './modules/network/url/safety/common/errors.ts';
export * from './modules/network/url/safety/policy.ts';
export * from './modules/network/url/query-string.ts';
export * from './modules/network/url/query-string.constant.ts';
export * from './modules/network/url/url-builder.ts';
export { RetryBackoffStrategies, RetryJitterModes } from './modules/retry/common/constants.ts';
export type { TRetryBackoffStrategy, TRetryJitterMode } from './modules/retry/common/constants.ts';
export type { IRetryBackoffOptions, IRetryContext } from './modules/retry/common/types.ts';
export { Retry } from './modules/retry/retry.ts';
export { Cancellation } from './modules/execution/cancellation.ts';
export type { TToggle } from './common/types/toggle.ts';
export { Toggle } from './modules/parser/toggle.ts';
export { SlugHelper } from './modules/slug/helper.ts';
export { TreeBuilder } from './modules/tree/builder.ts';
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
} from './modules/tree/common/types.ts';
export { TreeWalker } from './modules/tree/walk.ts';

// Named one at a time, never as a barrel: the barrels of `modular` and `request` carry node-only siblings. Every symbol
// below is verified free of node builtins/globals.
export { BuildInfoRegistry } from './registries/build-info.registry.ts';
export type { IBuildInfo, TBuildInfoRecord } from './registries/build-info.registry.ts';
export { Echo } from './modules/parser/echo.ts';
export { Timing } from './modules/timing/index.ts';
export { Execution, ExecutionFrames, ExecutionModes } from './modules/execution/index.ts';
export type {
  IExecutionFrame,
  IExecutionRunner,
  IExecutionValues,
  TExecutionMode,
  TExecutionRunOptions,
} from './modules/execution/index.ts';
export { RequestReader, RequestBodyErrors } from './modules/request/request-reader.ts';
export { ProjectRootRegistry } from './registries/project-root.registry.ts';

// `ECDH` is the one crypto algorithm that is browser-pure: it runs over `crypto.subtle`, `btoa` and `atob`. It and its
// base class come by leaf path, never the algorithms barrel, which also carries `AES` and `RSA`
// (server code: they use `Buffer`, and `AES` reads files with `node:fs`).
export { AbstractCryptoAlgorithm } from './modules/crypto/algorithms/abstract.algorithm.ts';
export { ECDH } from './modules/crypto/algorithms/ecdh.algorithm.ts';
export type {
  ECDHAlgorithmType,
  IECDHEncryptedPayload,
  IECDHExtraOptions,
} from './modules/crypto/algorithms/ecdh.algorithm.ts';

// Type-only: erased at compile time, so re-exporting these carries no runtime/bundle cost even
// though the concrete classes they describe (the other crypto algorithms, the ioredis-backed helper) are not
// themselves part of this pure surface.
export { AESAlgorithms } from './modules/crypto/algorithms/aes.constant.ts';
export type { AESAlgorithmType } from './modules/crypto/algorithms/aes.constant.ts';
export type { IRedisHelper } from './modules/redis/common/interfaces.ts';
