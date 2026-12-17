import type { TAuthMode, TAuthStrategy } from '@/auth/authenticate/common';
import type { IAuthorizationSpec } from '@/auth/authorize/common/types';
import type { ControllerTransports } from '@/controllers/common/constants';
import type { TGrpcMethod } from '@venizia/ignis-helpers/common';
import type { IArtifactRegistrationOptions } from './artifact';

interface IBaseControllerMetadata extends IArtifactRegistrationOptions {
  tags?: string[];
  description?: string;
}

/** Metadata of a REST controller; `transport` may be left out. */
export interface IRestControllerMetadata extends IBaseControllerMetadata {
  path: string;
  transport?: typeof ControllerTransports.REST;
}

/** Metadata of a gRPC controller; `service` is the gRPC service definition it implements. */
export interface IGrpcControllerMetadata<ServiceType = unknown> extends IBaseControllerMetadata {
  path: string;
  transport: typeof ControllerTransports.GRPC;
  service: ServiceType;
}

/**
 * Metadata of an IPC controller, served by ARDOR's `IPCComponent`; `contract` is the contract it implements. It has no `path`:
 * an IPC controller is not mounted on a router, and an IGNIS server ignores it.
 *
 * DRAFT: the type of `contract` may change when ARDOR's frame design lands.
 */
export interface IIPCControllerMetadata<ContractType = unknown> extends IBaseControllerMetadata {
  transport: typeof ControllerTransports.IPC;
  contract: ContractType;
}

/** Metadata accepted by `@controller`, discriminated on `transport`. */
export type TControllerMetadata =
  | IRestControllerMetadata
  | IGrpcControllerMetadata
  | IIPCControllerMetadata;

/** Metadata of one gRPC method on a controller. */
export interface IRpcMetadata {
  /** Proto method name. */
  name: string;

  /** RPC method type (unary, server_streaming, etc.). */
  method: TGrpcMethod;

  /** Authentication config for this RPC method. */
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };

  /** Authorization spec(s) for this RPC method. */
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}
