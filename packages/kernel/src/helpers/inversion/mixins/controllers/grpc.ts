import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type { IRpcMetadata } from '../../common/types';
import type { ControllerRegistry } from '../../registries';

/** Deprecated flat delegates to `controllers.grpc`. */
export const GrpcControllerMetadataMixin = <
  BaseClass extends TMixinTarget<_MetadataRegistry & { controllers: ControllerRegistry }>,
>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    /** @deprecated Use `controllers.grpc.addRpc`. */
    addRpc<Target extends object = object>(opts: {
      target: Target;
      methodName: string | symbol;
      configs: IRpcMetadata;
    }): void {
      this.controllers.grpc.addRpc(opts);
    }

    /** @deprecated Use `controllers.grpc.rpcs`. */
    getRpcs<Target extends object = object>(opts: {
      target: Target;
    }): Map<string | symbol, IRpcMetadata> | undefined {
      return this.controllers.grpc.rpcs(opts);
    }

    /** @deprecated Use `controllers.grpc.rpc`. */
    getRpc<Target extends object = object>(opts: {
      target: Target;
      methodName: string | symbol;
    }): IRpcMetadata | undefined {
      return this.controllers.grpc.rpc(opts);
    }

    /** @deprecated Use `controllers.grpc.has`. */
    hasRpcs<Target extends object = object>(opts: { target: Target }): boolean {
      return this.controllers.grpc.has(opts);
    }
  };
};
