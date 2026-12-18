import type { TAuthMode, TAuthStrategy } from '#src/auth/authenticate/common/index';
import type { IAuthorizationSpec } from '#src/auth/authorize/common/types/index';
import type { ControllerTransports } from '#src/controllers/common/constants';
import type { TGRPCMethod } from '@venizia/ignis-helpers/common';
import type { IArtifactRegistrationOptions } from './artifact.ts';

interface IBaseControllerMetadata extends IArtifactRegistrationOptions {
  tags?: string[];
  description?: string;
}

/** Metadata of a REST controller; `transport` may be left out. */
export interface IRESTControllerMetadata extends IBaseControllerMetadata {
  path: string;
  transport?: typeof ControllerTransports.REST;
}

/** Metadata of a gRPC controller; `service` is the gRPC service definition it implements. */
export interface IGRPCControllerMetadata<ServiceType = unknown> extends IBaseControllerMetadata {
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
  | IRESTControllerMetadata
  | IGRPCControllerMetadata
  | IIPCControllerMetadata;

/** Metadata of one gRPC method on a controller. */
export interface IRPCMetadata {
  /** Proto method name. */
  name: string;

  /** RPC method type (unary, server_streaming, etc.). */
  method: TGRPCMethod;

  /** Authentication config for this RPC method. */
  authenticate?: { strategies?: TAuthStrategy[]; mode?: TAuthMode };

  /** Authorization spec(s) for this RPC method. */
  authorize?: IAuthorizationSpec | IAuthorizationSpec[];
}
