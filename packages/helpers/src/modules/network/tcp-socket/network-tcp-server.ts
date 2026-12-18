import {
  createServer,
  type ServerOpts,
  type Socket as SocketClient,
  type Server as SocketServer,
} from 'node:net';
import { BaseNetworkTCPServer, type ITCPSocketServerOptions } from './base-tcp-server.ts';

/** Plain TCP server (`node:net`) on top of the shared base server; adds no behavior of its own. */
export class NetworkTCPServer extends BaseNetworkTCPServer<ServerOpts, SocketServer, SocketClient> {
  constructor(opts: Omit<ITCPSocketServerOptions, 'createServerFn'>) {
    super({
      ...opts,
      scope: NetworkTCPServer.name,
      createServerFn: createServer,
    });
  }

  static newInstance(opts: Omit<ITCPSocketServerOptions, 'createServerFn'>) {
    return new NetworkTCPServer(opts);
  }
}
