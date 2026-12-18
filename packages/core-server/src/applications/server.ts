import { OpenAPIHono } from '@hono/zod-openapi';
import {
  CoreBindings,
  DataSourceCloseDefaults,
  type IBootSequenceStep,
  RESTApplication,
} from '@venizia/ignis-kernel';
import { Modular } from '@venizia/ignis-helpers';
import {
  Execution,
  ExecutionFrames,
  getError,
  ApplicationError,
  Toggle,
} from '@venizia/ignis-helpers/core';
import {
  DurationMultipliers,
  DurationUnits,
  HTTP,
  RuntimeModules,
  SizeMultipliers,
  type TValueOrPromise,
} from '@venizia/ignis-helpers/common';
import type { Env, Schema } from 'hono';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  IServerApplication,
  IServerApplicationConfigs,
  IShutdownSignalsOptions,
} from './common/index.ts';
import { ExecutionRunner } from '../execution/index.ts';
import { DEFAULT_SHUTDOWN_TIMEOUT as DEFAULT_NATIVE_SHUTDOWN_TIMEOUT } from '#src/controllers/grpc/native/constants';
import { GRPCBindingKeys } from '#src/components/controller/grpc/common/types';
import { ServerShutdown } from './common/shutdown.ts';

/** Lives here, not in the kernel: `Bun.serve` resolves only through `@types/bun`, and emitting `Bun` into the kernel's published `.d.ts` would force that dependency on every browser consumer of `@venizia/ignis-kernel`. This package legitimately has Bun types - it is the layer that calls `Bun.serve`. */
export type TBunServerInstance = ReturnType<typeof Bun.serve>;

const MINIMUM_BUN = { major: 1, minor: 4 };

/** What the process runs on. `Bun` is the one global that tells the runtimes apart, and it cannot be hidden in a test, so the guard reads this snapshot instead. */
export interface IRuntimeSnapshot {
  /** `Bun.version`, set only under Bun. */
  bunVersion?: string;
  /** `process.release.name` and `process.version` of a runtime that is not Bun (`node`, `v24.14.0`). */
  otherName?: string;
  otherVersion?: string;
}

/** The Bun-only guard: what the process runs on, and the refusal when it is not Bun 1.4 or later. */
export class BunRuntimeGuard {
  /** Reads the runtime the process is on. */
  static readSnapshot(): IRuntimeSnapshot {
    return {
      bunVersion: RuntimeModules.isBun() ? Bun.version : undefined,
      otherName: globalThis.process?.release?.name,
      otherVersion: globalThis.process?.version,
    };
  }

  private static describeRuntime(opts: { runtime: IRuntimeSnapshot }): string {
    const { bunVersion, otherName, otherVersion } = opts.runtime;

    if (bunVersion !== undefined) {
      return `bun ${bunVersion}`;
    }

    return otherName ? `${otherName} ${otherVersion ?? ''}`.trim() : 'an unknown runtime';
  }

  /**
   * IGNIS runs on Bun 1.4 or later, and nothing else. One refusal at the top of `start()`, before any
   * hook, datasource or socket is touched, replaces a failure that would otherwise surface halfway
   * through startup.
   */
  static assert(opts: { runtime?: IRuntimeSnapshot } = {}): void {
    const runtime = opts.runtime ?? BunRuntimeGuard.readSnapshot();

    if (runtime.bunVersion !== undefined) {
      const [major = 0, minor = 0] = runtime.bunVersion.split('.').map(Number);

      if (
        major > MINIMUM_BUN.major ||
        (major === MINIMUM_BUN.major && minor >= MINIMUM_BUN.minor)
      ) {
        return;
      }
    }

    throw getError({
      message: `IGNIS requires Bun >= ${MINIMUM_BUN.major}.${MINIMUM_BUN.minor} (running on ${BunRuntimeGuard.describeRuntime({ runtime })})`,
    });
  }
}

const DEFAULT_SHUTDOWN_SIGNALS: NodeJS.Signals[] = ['SIGTERM', 'SIGINT'];

const DEFAULT_SERVER_HOST = 'localhost';
const DEFAULT_SERVER_PORT = 3000;
const MAX_SERVER_PORT = 65535;

/**
 * The first candidate USABLE as a port. Rejection is on validity, never falsiness: `0` legitimately
 * asks the OS for an ephemeral port, and taking the first TRUTHY value instead let an unusable
 * `PORT` shadow a usable `APP_ENV_SERVER_PORT` - `PORT=abc APP_ENV_SERVER_PORT=8080` bound 3000, as
 * did Docker's legacy container-link form `PORT=tcp://172.17.0.5:8080`.
 */
const resolveServerPort = (opts: { candidates: Array<number | string | undefined> }): number => {
  for (const candidate of opts.candidates) {
    if (candidate === undefined || candidate === null) {
      continue;
    }

    const normalized = typeof candidate === 'string' ? candidate.trim() : candidate;

    if (normalized === '') {
      continue;
    }

    const parsed = Number(normalized);

    if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_SERVER_PORT) {
      continue;
    }

    return parsed;
  }

  return DEFAULT_SERVER_PORT;
};

/** Adds the listening server (`Bun.serve`) on top of `RESTApplication` - the only layer that touches a socket, so it is the layer that stays out of the browser-pure kernel. */
export abstract class ServerApplication<
  AppEnv extends Env = Env,
  AppSchema extends Schema = {},
  BasePath extends string = '/',
>
  extends RESTApplication<AppEnv, AppSchema, BasePath>
  implements IServerApplication<AppEnv, AppSchema, BasePath>
{
  /** Which runtime is underneath, and the socket once one is bound. Both live here, not on `RESTApplication`: a browser Worker has neither. `start()` refuses to run unless this is Bun. */
  protected runtime = RuntimeModules.detect();
  protected serverInstance?: TBunServerInstance;
  /** Aborted as the application starts to stop; bound as `CoreBindings.APPLICATION_SHUTDOWN_SIGNAL`. */
  private readonly stopping = new AbortController();
  /** The latest `start()`, and the `stop()` that runs or last ran. */
  private startRun?: Promise<void>;
  private stopRun?: Promise<void>;
  private isStartRunning = false;
  private isStopRunning = false;
  /** The server while it stops: since when (`performance.now()`), and what resolves once its requests are done. */
  private closing?: { startedAt: number; done: Promise<void> };

  /** Widened by this layer, which is the only one that binds a socket. Assigned by the base constructor - `declare` so no field initializer runs here and overwrites it with `undefined`. */
  declare protected configs: IServerApplicationConfigs;

  /**
   * The address resolution the kernel deliberately does not do: `host` and `port` mean nothing to a
   * host with no socket, and resolving them there silently configured every browser Worker with
   * `localhost:3000`. Env is the fallback, explicit config always wins.
   */
  constructor(opts: { scope: string; config: IServerApplicationConfigs }) {
    super(opts);
    // Before anything can run work: a listener or a timer started while booting must find the frames.
    ExecutionRunner.install();

    this.configs.host =
      [opts.config.host, process.env.HOST, process.env.APP_ENV_SERVER_HOST].find(Boolean) ??
      DEFAULT_SERVER_HOST;
    this.configs.port = resolveServerPort({
      candidates: [opts.config.port, process.env.PORT, process.env.APP_ENV_SERVER_PORT],
    });
    this.assertShutdownTimeout();
    this.bind({ key: CoreBindings.APPLICATION_SHUTDOWN_SIGNAL }).toValue(this.stopping.signal);
  }

  private assertShutdownTimeout() {
    const shutdownTimeout = this.configs.server?.shutdownTimeout;
    const largest = ServerShutdown.MAX_TIMER_MS - ServerShutdown.GRACE_MS;

    if (shutdownTimeout === undefined) {
      return;
    }

    const timeoutMs = DurationMultipliers.requireMilliseconds({
      duration: shutdownTimeout,
      name: 'server.shutdownTimeout',
    });

    if (timeoutMs <= 0 || timeoutMs > largest) {
      throw getError({
        message: `[ServerApplication] server.shutdownTimeout must be a positive duration of at most ${largest} milliseconds | value: ${JSON.stringify(shutdownTimeout)}`,
      });
    }
  }

  private readShutdownTimeout(): number {
    return DurationMultipliers.requireMilliseconds({
      duration: this.configs.server?.shutdownTimeout ?? ServerShutdown.DEFAULT_TIMEOUT,
      name: 'server.shutdownTimeout',
    });
  }

  /** The longest either port waits for its requests before it cuts them: the server's, or the native gRPC port's. */
  private readCutAfterMs(): number {
    const options = this.get({ key: GRPCBindingKeys.GRPC_COMPONENT_OPTIONS, isOptional: true });
    const native = Toggle.pick(options?.native);
    const nativeMs = native
      ? DurationMultipliers.requireMilliseconds({
          duration: native.shutdownTimeout ?? DEFAULT_NATIVE_SHUTDOWN_TIMEOUT,
          name: 'native.shutdownTimeout',
        })
      : 0;

    return Math.max(this.readShutdownTimeout(), nativeMs) + ServerShutdown.GRACE_MS;
  }

  /** Both routers are `OpenAPIHono` (see `createRouter`). */
  declare protected server: { hono: OpenAPIHono<AppEnv, AppSchema, BasePath> };
  declare protected rootRouter: OpenAPIHono<AppEnv, AppSchema, BasePath>;

  /** Always an `OpenAPIHono`, whatever else is loaded: the API reference reads `rootRouter.openAPIRegistry`. */
  protected override createRouter(opts: {
    strict: boolean;
  }): OpenAPIHono<AppEnv, AppSchema, BasePath> {
    return new OpenAPIHono<AppEnv, AppSchema, BasePath>({ strict: opts.strict });
  }

  override getServer(): OpenAPIHono<AppEnv, AppSchema, BasePath> {
    return this.server.hono;
  }

  override getRootRouter(): OpenAPIHono<AppEnv, AppSchema, BasePath> {
    return this.rootRouter;
  }

  /** `configs.projectRoot` wins, else the process cwd. The value is bound AND handed to `Modular`, so every peer lookup (optional modules, the gRPC adapter) resolves under it - a compiled binary sets it to where its `node_modules` really is. */
  override getProjectRoot(): string {
    const projectRoot = this.configs.projectRoot ?? process.cwd();

    if (this.configs.projectRoot && !existsSync(path.join(projectRoot, 'node_modules'))) {
      this.logger
        .for(this.getProjectRoot.name)
        .warn(
          'configs.projectRoot has no node_modules | root: %s | optional peers will not resolve from it',
          projectRoot,
        );
    }

    this.bind<string>({ key: CoreBindings.APPLICATION_PROJECT_ROOT }).toValue(projectRoot);
    Modular.setRoot({ projectRoot });

    return projectRoot;
  }

  override getProjectConfigs(): IServerApplicationConfigs {
    return this.configs;
  }

  getServerHost(): string {
    return this.configs.host!;
  }

  getServerPort(): number {
    return this.configs.port!;
  }

  getServerAddress() {
    return `${this.getServerHost()}:${this.getServerPort()}`;
  }

  /** `configs.server` with unset keys dropped, so a missing option keeps Bun's default instead of passing `undefined`. */
  // eslint-disable-next-line @venizia/no-unit-suffixed-quantity -- the base-unit number Bun reads (seconds), converted at the edge
  protected getServerRuntimeOptions(): { idleTimeout?: number; maxRequestBodySize?: number } {
    const { idleTimeout, maxRequestBodySize } = this.configs.server ?? {};

    return {
      ...(idleTimeout === undefined
        ? {}
        : {
            idleTimeout: DurationMultipliers.requireSeconds({
              duration: idleTimeout,
              name: 'configs.server.idleTimeout',
            }),
          }),
      ...(maxRequestBodySize === undefined
        ? {}
        : {
            maxRequestBodySize: SizeMultipliers.requireBytes({
              size: maxRequestBodySize,
              name: 'configs.server.maxRequestBodySize',
            }),
          }),
    };
  }

  /** What `start()` checks. A seam for the guard's test: the `Bun` global cannot be hidden from inside Bun. */
  protected getRuntimeSnapshot(): IRuntimeSnapshot {
    return BunRuntimeGuard.readSnapshot();
  }

  getServerInstance<T extends TBunServerInstance = TBunServerInstance>(): T | undefined {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Bun types a server by its socket data, which the component that upgrades the sockets knows and the application does not
    return this.serverInstance as T | undefined;
  }

  protected async startBunModule() {
    const port = this.getServerPort();
    const host = this.getServerHost();
    const server = this.getServer();

    const rs = Bun.serve({
      port,
      hostname: host,
      fetch: server.fetch,
      ...this.getServerRuntimeOptions(),
    });

    this.serverInstance = rs;
    this.configs.port = rs.port;
    this.inspectRoutes();

    this.logger.for(this.start.name).info('Server STARTED | Address: %s', this.getServerAddress());
    this.logger
      .for(this.start.name)
      .info(
        'Log folder: %s',
        path.resolve(process.env.APP_ENV_LOGGER_FOLDER_PATH ?? '').toString(),
      );

    return rs;
  }

  /** A post-start hook that has not begun when `stop()` is called does not run. */
  override registerPostStartHook(opts: { identifier: string; hook: () => TValueOrPromise<void> }) {
    super.registerPostStartHook({
      identifier: opts.identifier,
      hook: () => {
        return this.stopping.signal.aborted ? undefined : opts.hook();
      },
    });
  }

  /**
   * A post-stop hook runs once, at the first `stop()` after it is registered. It must not await `stop()`: that call
   * waits for the stop the hook is part of.
   */
  override registerPostStopHook(opts: { identifier: string; hook: () => TValueOrPromise<void> }) {
    let hasRun = false;

    super.registerPostStopHook({
      identifier: opts.identifier,
      hook: () => {
        if (hasRun) {
          return undefined;
        }

        hasRun = true;

        return opts.hook();
      },
    });
  }

  /**
   * An application that was stopped does not start again: its shutdown signal is aborted, so a new one is created.
   * The refusal comes before everything `start()` does; what an override does before `super.start()` still runs.
   *
   * A `stop()` called before this resolves makes it reject, after the post-stop hooks registered meanwhile ran and
   * the datasources closed. A start hook already running goes on: what it opens after an await is its own to close.
   */
  async start() {
    this.assertNotStopped();
    this.isStartRunning = true;
    this.startRun = this.runStart().finally(() => {
      this.isStartRunning = false;
    });

    return this.startRun;
  }

  /** A step that has not begun when `stop()` is called does not run: what it would open could outlive that stop. */
  protected override runBootSequence(opts: { steps: IBootSequenceStep[] }): Promise<void> {
    return super.runBootSequence({
      steps: opts.steps.map((step) => {
        return {
          name: step.name,
          run: () => {
            return this.stopping.signal.aborted ? undefined : step.run();
          },
        };
      }),
    });
  }

  private async runStart() {
    let failure: unknown;

    try {
      BunRuntimeGuard.assert({ runtime: this.getRuntimeSnapshot() });

      await this.initialize();

      if (!this.stopping.signal.aborted) {
        await this.setupMiddlewares();

        const server = this.getServer();
        server.route(this.configs.path.base, this.rootRouter);
      }

      if (!this.stopping.signal.aborted) {
        await this.startBunModule();
        await this.executePostStartHooks();
      }
    } catch (error) {
      if (!this.stopping.signal.aborted) {
        throw error;
      }

      failure = error;
    }

    if (this.stopping.signal.aborted) {
      await this.abandonStart({ failure });
    }
  }

  /**
   * Ends a start that `stop()` interrupted: waits for that stop, stops again for what was opened and registered since,
   * then rejects. The cause is what a stop failed with, else what the start failed with.
   */
  private async abandonStart(opts: { failure: unknown }): Promise<never> {
    const earlier = await Promise.allSettled([this.stopRun]);
    // Not `stop()`: an override of it has run for this stop already.
    // eslint-disable-next-line @venizia/prefer-promise-all -- the second stop must start after the first one settled
    const later = await Promise.allSettled([this.stopOnce()]);
    const failed = [...earlier, ...later].find((outcome) => {
      return outcome.status === 'rejected';
    });
    const error = getError({
      message: `[${this.constructor.name}] stopped before start() completed`,
    });
    error.cause = failed ? failed.reason : opts.failure;

    throw error;
  }

  private assertNotStopped() {
    if (this.stopping.signal.aborted) {
      throw getError({
        message: `[${this.constructor.name}] cannot start again after stop() | create a new application`,
      });
    }
  }

  /**
   * The shutdown signal aborts, the server stops taking requests, then the post-stop hooks run, then the requests in flight end or are cut, then
   * the datasources close - even when the server fails to, so a stopped application holds no connection. A call made
   * while a stop runs waits for that one.
   */
  stop(): Promise<void> {
    return this.stopOnce();
  }

  /** The stop that runs, else a new one. */
  private stopOnce(): Promise<void> {
    if (this.stopRun && this.isStopRunning) {
      return this.stopRun;
    }

    // Assigned before the body runs: a hook can call `stop()` before that body has returned its promise.
    const run = Promise.withResolvers<void>();
    this.stopRun = run.promise;
    this.isStopRunning = true;
    this.runStop()
      .finally(() => {
        this.isStopRunning = false;
      })
      .then(run.resolve, run.reject);

    return run.promise;
  }

  private async runStop() {
    if (this.isStartRunning && !this.stopping.signal.aborted) {
      this.logger
        .for(this.stop.name)
        .info('Stopped during start() | the remaining steps and hooks are skipped');
    }

    // First of all: what listens ends its work while its connection is still open.
    this.abortShutdownSignal();
    this.beginClosing();
    await this.executePostStopHooks();

    try {
      await this.stopServer();
    } finally {
      await this.closeDataSources();
    }
  }

  /** Set once `installShutdownSignals` ran; holds the way back, so a second call is a no-op. */
  protected shutdownSignals?: { uninstall: () => void };

  /**
   * Stops the application on a signal (SIGTERM and SIGINT by default), then exits the process.
   * Opt-in: nothing is installed until you call it, usually right after `start()`.
   *
   * - Calls `stop()` once. A second signal while it runs is ignored.
   * - Exits 0 when `stop()` finishes, 1 when it throws or does not finish within `timeout`. A `start()` still
   *   running is waited for first, so it closes what it opened.
   * - Idempotent: calling it again returns the same uninstall function and adds no listener.
   * - Returns an uninstall function that removes the listeners and the pending timeout.
   */
  installShutdownSignals(opts: IShutdownSignalsOptions = {}): () => void {
    if (this.shutdownSignals) {
      return this.shutdownSignals.uninstall;
    }

    const {
      signals = DEFAULT_SHUTDOWN_SIGNALS,
      exit = (code: number) => {
        return process.exit(code);
      },
    } = opts;
    const asked =
      opts.timeout === undefined
        ? undefined
        : DurationMultipliers.requireMilliseconds({
            duration: opts.timeout,
            name: 'installShutdownSignals timeout',
          });

    if (asked !== undefined && asked <= 0) {
      throw getError({
        message: `[installShutdownSignals] timeout must be a positive duration | value: ${JSON.stringify(opts.timeout)}`,
      });
    }

    const log = this.logger.for(this.installShutdownSignals.name);

    let isShuttingDown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (code: number) => {
      clearTimeout(timer);
      exit(code);
    };

    const onSignal = (signal: NodeJS.Signals) => {
      if (isShuttingDown) {
        log.warn('Signal %s ignored | shutdown already in progress', signal);

        return;
      }

      isShuttingDown = true;
      // Read now: this can be installed before the boot binds what bounds a stop.
      const timeoutMs = asked ?? this.readForcedExitMs();
      const cutAfterMs = this.readCutAfterMs();

      if (timeoutMs <= cutAfterMs) {
        log.warn(
          'timeout %s ms is not above the %s ms at which stop() cuts the connections still open | the process can exit before they close',
          timeoutMs,
          cutAfterMs,
        );
      }

      log.info('Signal %s received | stopping the application | timeout: %s ms', signal, timeoutMs);

      timer = setTimeout(() => {
        log.error('Shutdown did not finish within %s ms | forcing exit', timeoutMs);
        exit(1);
      }, timeoutMs);

      const stopThenSettleStart = async () => {
        try {
          await this.stop();
        } finally {
          // A start this signal interrupted closes what it opened late; its rejection is its caller's.
          await Promise.allSettled([this.startRun]);
        }
      };

      stopThenSettleStart().then(
        () => {
          log.info('Application stopped | exiting');
          finish(0);
        },
        (error: unknown) => {
          log.error(
            'Shutdown failed | error: %s',
            error instanceof Error ? error.message : String(error),
          );
          finish(1);
        },
      );
    };

    const listeners = signals.map((signal) => {
      const listener = () => {
        return onSignal(signal);
      };

      process.on(signal, listener);

      return { signal, listener };
    });

    const uninstall = () => {
      clearTimeout(timer);

      for (const { signal, listener } of listeners) {
        process.off(signal, listener);
      }

      this.shutdownSignals = undefined;
    };

    this.shutdownSignals = { uninstall };

    return uninstall;
  }

  protected async stopServer(): Promise<void> {
    const instance = this.serverInstance;

    if (!instance) {
      this.logger.for(this.stop.name).info('Server was not started | Nothing to stop');

      return;
    }

    await this.closeServer();

    this.serverInstance = undefined;
    this.logger.for(this.stop.name).info('Server STOPPED');
  }

  /** Stops taking requests. The ones in flight go on, and the time they get counts from here. */
  private beginClosing() {
    const instance = this.serverInstance;

    if (!instance || this.closing) {
      return;
    }

    // A subclass can reach `stopServer()` without `stop()`.
    this.abortShutdownSignal();
    this.closing = { startedAt: performance.now(), done: instance.stop() };
  }

  /**
   * When a signal forces the exit without a `timeout`: after the connections are cut, with the time one datasource
   * gets to close. Post-stop hooks are not counted.
   */
  private readForcedExitMs(): number {
    // `0` waits for a datasource without limit, which no default can count.
    const { dataSourceCloseTimeout } = this.configs;
    const configuredMs = dataSourceCloseTimeout
      ? DurationMultipliers.requireMilliseconds({
          duration: dataSourceCloseTimeout,
          name: 'configs.dataSourceCloseTimeout',
        })
      : 0;
    const closeMs =
      configuredMs > 0
        ? configuredMs
        : DurationMultipliers.requireMilliseconds({
            duration: DataSourceCloseDefaults.TIMEOUT,
            name: 'DataSourceCloseDefaults.TIMEOUT',
          });

    return Math.min(this.readCutAfterMs() + closeMs, ServerShutdown.MAX_TIMER_MS);
  }

  /** Aborts the shutdown signal, once, in a root frame: its listeners run inside this call. */
  private abortShutdownSignal() {
    ExecutionFrames.root({
      task: () => {
        return this.stopping.abort();
      },
    });
  }

  /**
   * Waits for the requests in flight until the shutdown timeout plus a grace has passed since the server began to
   * stop, or until the post-stop hooks end if that is later, then closes their connections: a handler that never ends
   * would hold `stop()` for ever.
   */
  private async closeServer() {
    this.beginClosing();
    const { serverInstance: instance, closing } = this;

    if (!instance || !closing) {
      return;
    }

    const limitMs = this.readShutdownTimeout() + ServerShutdown.GRACE_MS;
    const left = closing.startedAt + limitMs - performance.now();

    try {
      await Execution.withTimeout({
        call: () => {
          return closing.done;
        },
        timeout: { value: Math.max(left, 1), unit: DurationUnits.MILLISECOND },
      });
    } catch (error) {
      if (
        !ApplicationError.isApplicationError(error) ||
        error.statusCode !== HTTP.ResultCodes.RS_5.GatewayTimeout
      ) {
        throw error;
      }

      this.logger
        .for(this.stop.name)
        .warn(
          'Requests still running %s ms after shutdown started | closing their connections',
          Math.round(performance.now() - closing.startedAt),
        );
      // A root frame: the `abort` listeners of a request run inside this call.
      await ExecutionFrames.root({
        task: () => {
          return instance.stop(true);
        },
      });
    } finally {
      // A server that failed to stop is asked again by the next call.
      this.closing = undefined;
    }
  }
}
