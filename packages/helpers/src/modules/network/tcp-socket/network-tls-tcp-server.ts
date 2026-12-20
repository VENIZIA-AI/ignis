import {
  createServer,
  type Server,
  type TlsOptions,
  type TLSSocket as SocketClient,
} from 'node:tls';
import { BaseNetworkTCPServer, type ITCPSocketServerOptions } from './base-tcp-server.ts';

type TTLSTCPServerOptions = Omit<
  ITCPSocketServerOptions<TlsOptions, Server, SocketClient>,
  'createServerFn'
>;

/** TLS TCP server (`node:tls`) on top of the shared base server; `serverOptions` are `tls.TlsOptions`. */
export class NetworkTLSTCPServer extends BaseNetworkTCPServer<TlsOptions, Server, SocketClient> {
  constructor(opts: TTLSTCPServerOptions) {
    super({
      ...opts,
      scope: NetworkTLSTCPServer.name,
      createServerFn: createServer,
    });
  }

  static newInstance(opts: TTLSTCPServerOptions) {
    return new NetworkTLSTCPServer(opts);
  }
}
