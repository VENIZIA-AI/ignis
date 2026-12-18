import type {
  IApplication,
  IApplicationConfigs as IKernelApplicationConfigs,
} from '@venizia/ignis-kernel';
import type { ISize } from '@venizia/ignis-helpers/common';
import type { Env, Schema } from 'hono';

/**
 * What a host with a real socket configures on top of the kernel's shape. `host` and `port` are
 * meaningless to a browser Worker, which is why they are not on the kernel's own interface - see
 * {@link IServerApplication}.
 */
export interface IServerApplicationConfigs extends IKernelApplicationConfigs {
  host?: string;
  port?: number;
  /**
   * Bound as `CoreBindings.APPLICATION_PROJECT_ROOT` at construction and handed to `Modular`. Must be the directory holding `node_modules` at run time - never `__dirname` inside a compiled binary.
   *
   * @default process.cwd()
   */
  projectRoot?: string;
  /** Bun-only socket options passed straight to `Bun.serve`. Unset keys keep Bun's own defaults. */
  server?: IServerRuntimeConfigs;
}

/** The settings of the listening server an application has a reason to change without re-implementing `startBunModule`. */
export interface IServerRuntimeConfigs {
  /** Seconds a connection may sit idle before Bun closes it; Bun caps it at 255. */
  idleTimeout?: number;
  /** Largest request body. */
  maxRequestBodySize?: ISize;
  /**
   * How long the requests in flight get once `stop()` starts, in milliseconds: REST, streams, gRPC on this port and
   * WebSockets. A second later their connections are closed. Set it below the grace period of your deployment. A
   * positive whole number, at most 2147482647.
   *
   * @default 15_000
   */
  shutdownTimeout?: number;
}

/**
 * The kernel's contract plus what only a listening server can answer. `RESTApplication` deliberately
 * implements none of these: a browser Worker has no host, no port, and nothing to `start()` - it
 * answers `postMessage` instead.
 */
/** Options of `ServerApplication.installShutdownSignals`. */
export interface IShutdownSignalsOptions {
  /**
   * The signals that stop the application.
   *
   * @default ['SIGTERM', 'SIGINT']
   */
  signals?: NodeJS.Signals[];

  /**
   * How long a shutdown may take before the process is force-exited with code 1, in milliseconds.
   *
   * @default the longer of server.shutdownTimeout and native.shutdownTimeout, plus 1_000 and dataSourceCloseTimeoutMs (26_000 unless you set them)
   */
  timeoutMs?: number;

  /**
   * What ends the process. A seam for tests and for hosts that exit differently.
   *
   * @default (code) => process.exit(code)
   */
  exit?: (code: number) => void;
}

/** Contract of an application that listens on a socket: host, port and address accessors plus `start` and `stop`. */
export interface IServerApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = Schema,
  BasePath extends string = '/',
> extends IApplication<AppEnv, AppSchema, BasePath> {
  getServerHost(): string;
  getServerPort(): number;
  getServerAddress(): string;

  start(): Promise<void> | void;
  stop(): Promise<void> | void;
}
