import { GRPCNativeCallStore } from '#src/controllers/grpc/native/call.store';
import { Environment, ErrorPrettier } from '@venizia/ignis-helpers';
import { BaseAppErrorMiddleware } from '@venizia/ignis-kernel';
import type { Context } from 'hono';

/** The longest host name DNS carries, and a port. */
const MAX_LOGGED_HOST = 261;

/** What no host and port is written with: names, IPv4 and IPv6 addresses need nothing else. */
const NOT_IN_A_HOST = /[^A-Za-z0-9._:[\]-]/g;

/**
 * The server-side error handler: it does what {@link BaseAppErrorMiddleware} does, which is browser-pure, and
 * supplies the two host reads as OPTIONS - the ambient `NODE_ENV` through `Environment.ambient` (a read `bun build`
 * cannot fold into a literal), and `ErrorPrettier`, which reaches `node:util` and so cannot sit in the kernel.
 *
 * For a call of the native gRPC port its log names the host the caller asked for, not the internal origin of the request.
 */
export class AppErrorMiddleware extends BaseAppErrorMiddleware {
  constructor(opts?: ConstructorParameters<typeof BaseAppErrorMiddleware>[0]) {
    super({
      ...opts,
      // Present, so an unresolved name here is a real misconfiguration and keeps its error line - a
      // node host always HAS an ambient environment, even when it is not set.
      environment:
        opts?.environment ??
        (() => {
          return Environment.ambient;
        }),
      formatError:
        opts?.formatError ??
        ((formatOpts) => {
          return ErrorPrettier.format(formatOpts);
        }),
      logURL:
        opts?.logURL ??
        ((urlOpts) => {
          return AppErrorMiddleware.readCallURL(urlOpts);
        }),
    });
  }

  /** The host is whatever the caller sent: it is bounded, cleaned, and used in the log line only. */
  private static readCallURL(opts: { context: Context }): string {
    const { context } = opts;

    if (!GRPCNativeCallStore.read({ env: context.env })) {
      return context.req.url;
    }

    const host = (context.req.header('host') ?? '')
      .slice(0, MAX_LOGGED_HOST)
      .replace(NOT_IN_A_HOST, '?');

    return `grpc://${host}${context.req.path}`;
  }
}
