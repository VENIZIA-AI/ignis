import type { IAuthRouteConfig } from '@/base/controllers/common/types';
import type { TMixinTarget } from '@venizia/ignis-helpers/common';
import type { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import type { ControllerRegistry } from '../../registries';

/** Deprecated flat delegates to `controllers.rest`. */
export const RestControllerMetadataMixin = <
  BaseClass extends TMixinTarget<_MetadataRegistry & { controllers: ControllerRegistry }>,
>(
  baseClass: BaseClass,
) => {
  return class extends baseClass {
    /** @deprecated Use `controllers.rest.routes`. */
    getRoutes<Target extends object = object>(opts: {
      target: Target;
    }): Map<string | symbol, IAuthRouteConfig> | undefined {
      return this.controllers.rest.routes(opts);
    }

    /** @deprecated Use `controllers.rest.route`. */
    getRoute<Target extends object = object>(opts: {
      target: Target;
      methodName: string | symbol;
    }): IAuthRouteConfig | undefined {
      return this.controllers.rest.route(opts);
    }

    /** @deprecated Use `controllers.rest.has`. */
    hasRoutes<Target extends object = object>(opts: { target: Target }): boolean {
      return this.controllers.rest.has(opts);
    }

    /** @deprecated Use `controllers.rest.addRoute`. */
    addRoute<Target extends object = object>(opts: {
      target: Target;
      methodName: string | symbol;
      configs: IAuthRouteConfig;
    }): void {
      this.controllers.rest.addRoute(opts);
    }
  };
};
