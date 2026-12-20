import { connect, type ConnectionOptions, type TLSSocket } from 'node:tls';
import { BaseNetworkTCPClient, type INetworkTCPClientProps } from './base-tcp-client.ts';

/** TLS TCP client (`node:tls` `connect`) on top of the shared base client; `options` are `tls.ConnectionOptions`. */
export class NetworkTLSTCPClient extends BaseNetworkTCPClient<ConnectionOptions, TLSSocket> {
  constructor(opts: Omit<INetworkTCPClientProps<ConnectionOptions, TLSSocket>, 'createClientFn'>) {
    super({
      ...opts,
      scope: NetworkTLSTCPClient.name,
      createClientFn: connect,
    });
    this.options = opts.options;
  }

  static newInstance(
    opts: Omit<INetworkTCPClientProps<ConnectionOptions, TLSSocket>, 'createClientFn'>,
  ) {
    return new NetworkTLSTCPClient(opts);
  }
}
