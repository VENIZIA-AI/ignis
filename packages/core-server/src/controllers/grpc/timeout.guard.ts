import { DurationMultipliers, DurationUnits, type IDuration } from '@venizia/ignis-helpers/common';
import type { Context, Env } from 'hono';
import { GRPCNativeCallStore } from './native/call.store.ts';

/** The idle timeout of the server for one call: `Bun.serve` closes a request that stays quiet for `idleTimeout`. */
export class GRPCTimeoutGuard {
  /** `Bun.serve`'s own default `idleTimeout`. */
  static readonly DEFAULT_IDLE_TIMEOUT: IDuration = { value: 10, unit: DurationUnits.SECOND };

  /** The seconds of each `timeout` object already checked: a server's `idleTimeout` is one fixed object, so a call end reads it from here instead of converting it again. */
  private static readonly SECONDS = new WeakMap<IDuration, number>();

  /**
   * Lifts the idle timeout of this request, so a call may stay quiet for as long as its handler needs: the stream's on
   * the native gRPC port, the request's on the HTTP server. A request with no server behind it (`router.request` in a
   * test) has no timeout to lift. Call `restore` when the call ends.
   */
  static lift<RouteEnv extends Env>(opts: { context: Context<RouteEnv> }) {
    const call = GRPCNativeCallStore.read({ env: opts.context.env });

    if (call) {
      call.request.stream.setTimeout(0);

      return;
    }

    GRPCTimeoutGuard.set({ context: opts.context, seconds: 0 });
  }

  /**
   * Gives the connection its idle timeout back. The value stays on the socket, which a keep-alive client uses again, and
   * Bun applies it only when set before the response ends.
   */
  static restore<RouteEnv extends Env>(opts: {
    context: Context<RouteEnv>;
    timeout: IDuration;
    /** Renamed `timeout`: the old key is refused at compile time only. */
    seconds?: never;
  }) {
    let seconds = GRPCTimeoutGuard.SECONDS.get(opts.timeout);

    if (seconds === undefined) {
      seconds = DurationMultipliers.requireSeconds({
        duration: opts.timeout,
        name: 'server.idleTimeout',
      });
      GRPCTimeoutGuard.SECONDS.set(opts.timeout, seconds);
    }

    GRPCTimeoutGuard.set({ context: opts.context, seconds });
  }

  private static set<RouteEnv extends Env>(opts: { context: Context<RouteEnv>; seconds: number }) {
    // Hono hands the server as the env of `server.fetch`.
    const server: unknown = opts.context.env;

    if (typeof server !== 'object' || server === null) {
      return;
    }

    const timeout: unknown = Reflect.get(server, 'timeout');

    if (typeof timeout === 'function') {
      Reflect.apply(timeout, server, [opts.context.req.raw, opts.seconds]);
    }
  }
}
