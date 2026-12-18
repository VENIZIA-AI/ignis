import { connect, type Socket, type TcpSocketConnectOpts } from 'node:net';
import { BaseNetworkTCPClient, type INetworkTCPClientProps } from './base-tcp-client.ts';

/** `BaseNetworkTCPClient` over a plain `node:net` socket. */
export class NetworkTCPClient extends BaseNetworkTCPClient<TcpSocketConnectOpts, Socket> {
  constructor(opts: Omit<INetworkTCPClientProps<TcpSocketConnectOpts, Socket>, 'createClientFn'>) {
    super({
      ...opts,
      scope: NetworkTCPClient.name,
      createClientFn: connect,
    });
    this.options = opts.options;
  }

  static newInstance(
    opts: Omit<INetworkTCPClientProps<TcpSocketConnectOpts, Socket>, 'createClientFn'>,
  ) {
    return new NetworkTCPClient(opts);
  }
}
