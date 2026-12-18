import type { Interceptor } from '@connectrpc/connect';
import type { IConnectRPCModule, IGRPCLimits } from '#src/controllers/grpc/common/types';
import type { IGRPCNativeOptions } from '#src/controllers/grpc/native/common/types';
import type { GRPCListenerHelper } from '#src/controllers/grpc/native/listener.helper';
import { BindingKey } from '@venizia/ignis-inversion';
import type { TToggle } from '@venizia/ignis-helpers/core';

// Re-exported so an application can name the type without reaching into the base barrel.
export type { IConnectRPCModule };

export type { IGRPCLimits, IGRPCNativeOptions };

/** Options of `GRPCComponent`, bound at `GRPCBindingKeys.GRPC_COMPONENT_OPTIONS`. */
export interface IGRPCComponentConfig {
  /** ConnectRPC `Interceptor`s of every RPC. They run before `authenticate` and `authorize`. */
  interceptors?: Interceptor[];
  /** Limits of both ports. */
  limits?: IGRPCLimits;
  /** The ConnectRPC peer, for a compiled binary that has no `node_modules` to resolve it from. */
  module?: IConnectRPCModule;
  /** The native gRPC port. Absent or `{ use: false }`: no second socket, and `node:http2` is not loaded. */
  native?: TToggle<IGRPCNativeOptions>;
}

/** Container keys of the gRPC component. */
export class GRPCBindingKeys {
  static readonly GRPC_COMPONENT_OPTIONS = BindingKey.build<IGRPCComponentConfig>({
    key: '@app/grpc/options',
  });

  /** The listener of the native gRPC port, bound when it is on: `getAddress()` answers where it listens. */
  static readonly GRPC_NATIVE_LISTENER = BindingKey.build<GRPCListenerHelper>({
    key: '@app/grpc/native-listener',
  });
}
