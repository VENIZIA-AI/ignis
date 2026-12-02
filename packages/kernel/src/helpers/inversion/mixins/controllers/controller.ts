import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type {
  IGrpcControllerMetadata,
  IRestControllerMetadata,
  TControllerMetadata,
} from '../../common/types';
import { ControllerRegistry } from '../../registries';

/** Owns the `controllers` registry; every other member is a deprecated flat delegate to it. */
export const ControllerMetadataMixin = <BaseClass extends TMixinTarget<_MetadataRegistry>>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    readonly controllers = new ControllerRegistry();

    /** @deprecated Use `controllers.setMetadata`. */
    setControllerMetadata<Target extends object = object>(opts: {
      target: Target;
      metadata: TControllerMetadata;
    }): void {
      this.controllers.setMetadata(opts);
    }

    /** @deprecated Use `controllers.metadata`. */
    getControllerMetadata<Target extends object = object>(opts: {
      target: Target;
    }): TControllerMetadata | undefined {
      return this.controllers.metadata(opts);
    }

    /** @deprecated Use `controllers.rest.metadata`. */
    getRestControllerMetadata<Target extends object = object>(opts: {
      target: Target;
    }): IRestControllerMetadata | undefined {
      return this.controllers.rest.metadata(opts);
    }

    /** @deprecated Use `controllers.grpc.metadata`. */
    getGrpcControllerMetadata<Target extends object = object>(opts: {
      target: Target;
    }): IGrpcControllerMetadata | undefined {
      return this.controllers.grpc.metadata(opts);
    }
  };
};
