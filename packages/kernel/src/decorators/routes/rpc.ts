import type { IRPCMetadata } from '#src/helpers/inversion/common/types/index';
import { MetadataRegistry } from '#src/helpers/inversion/registry';
import { GRPC } from '@venizia/ignis-helpers/common';
import { DroppedRouteDecorators } from './common.ts';

/** Generic RPC decorator. Registers RPC config in metadata registry. */
export const rpc = <RPCRouteConfigType extends IRPCMetadata>(opts: {
  configs: RPCRouteConfigType;
}) => {
  return function (
    target: object,
    propertyKey: string | symbol,
    _descriptor: PropertyDescriptor,
  ): void {
    if (!DroppedRouteDecorators.isLegacyCall({ decorator: 'rpc', propertyKey })) {
      return;
    }

    MetadataRegistry.getInstance().controllers.grpc.addRPC({
      target,
      methodName: propertyKey,
      configs: opts.configs,
    });
  };
};

/** Unary RPC decorator. Equivalent to @rpc but automatically sets method to 'unary'. */
export const unary = <RPCRouteConfigType extends Omit<IRPCMetadata, 'method'>>(opts: {
  configs: RPCRouteConfigType;
}) => {
  return rpc({
    configs: { ...opts.configs, method: GRPC.Methods.UNARY },
  });
};

/** Server streaming RPC decorator. Equivalent to @rpc but automatically sets method to 'server_streaming'. */
export const serverStream = <RPCRouteConfigType extends Omit<IRPCMetadata, 'method'>>(opts: {
  configs: RPCRouteConfigType;
}) => {
  return rpc({
    configs: { ...opts.configs, method: GRPC.Methods.SERVER_STREAMING },
  });
};

/** Client streaming RPC decorator. Equivalent to @rpc but automatically sets method to 'client_streaming'. */
export const clientStream = <RPCRouteConfigType extends Omit<IRPCMetadata, 'method'>>(opts: {
  configs: RPCRouteConfigType;
}) => {
  return rpc({
    configs: { ...opts.configs, method: GRPC.Methods.CLIENT_STREAMING },
  });
};

/** Bidirectional streaming RPC decorator. Equivalent to @rpc but automatically sets method to 'bidi_streaming'. */
export const bidiStream = <RPCRouteConfigType extends Omit<IRPCMetadata, 'method'>>(opts: {
  configs: RPCRouteConfigType;
}) => {
  return rpc({
    configs: { ...opts.configs, method: GRPC.Methods.BIDI_STREAMING },
  });
};
