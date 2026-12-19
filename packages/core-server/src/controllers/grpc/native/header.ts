import type { IncomingHttpHeaders } from 'node:http2';

/** The headers of a native gRPC call: from the node request to Hono, and from Hono into the answer. */
export class GRPCHeader {
  /** The headers that belong to one HTTP/1.1 connection: HTTP/2 refuses them, and a proxy must not pass them on. */
  private static readonly CONNECTION_HEADERS = [
    'connection',
    'http2-settings',
    'keep-alive',
    'proxy-connection',
    'te',
    'transfer-encoding',
    'upgrade',
  ];

  /** The headers that describe the body of an answer: the protocol sets them itself, so a header of another answer must not bring its own. */
  private static readonly BODY_HEADERS = ['content-encoding', 'content-length', 'content-type'];

  /** The headers of a node request, without the `:` pseudo headers of HTTP/2. */
  static fromNode(opts: { headers: IncomingHttpHeaders }): Headers {
    const headers = new Headers();

    const headerEntries = Object.entries(opts.headers);

    for (const [name, value] of headerEntries) {
      if (name.startsWith(':') || value === undefined) {
        continue;
      }

      const valueEntries = Array.isArray(value) ? value : [value];

      for (const entry of valueEntries) {
        headers.append(name, entry);
      }
    }

    return headers;
  }

  /**
   * The headers of an HTTP answer a trailers-only refusal keeps (a request id, `retry-after`): not the ones that
   * describe its body or its HTTP/1.1 connection, which HTTP/2 refuses.
   */
  static toRefusal(opts: { headers: Headers }) {
    const dropped = new Set([
      ...GRPCHeader.CONNECTION_HEADERS,
      ...GRPCHeader.BODY_HEADERS,
      'set-cookie',
    ]);
    const kept: Record<string, string | string[]> = {};

    for (const [name, value] of opts.headers) {
      if (!dropped.has(name)) {
        kept[name] = value;
      }
    }

    const cookies = opts.headers.getSetCookie();

    if (cookies.length > 0) {
      kept['set-cookie'] = cookies;
    }

    return kept;
  }

  /** Adds to an answer the headers it does not set itself. The body headers (content type, length, encoding) are the protocol's own; a connection header is not carried over. */
  static merge(opts: { from: Headers; into: Headers }) {
    const own = new Set(opts.into.keys());

    for (const [name, value] of opts.from) {
      if (
        !own.has(name) &&
        !GRPCHeader.BODY_HEADERS.includes(name) &&
        !GRPCHeader.CONNECTION_HEADERS.includes(name)
      ) {
        opts.into.append(name, value);
      }
    }
  }
}
