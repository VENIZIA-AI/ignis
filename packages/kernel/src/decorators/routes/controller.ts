import type { TControllerMetadata } from '#src/helpers/inversion/index';
import { ArtifactTypes, MetadataRegistry } from '#src/helpers/inversion/index';
import { injectable, InjectableConfig } from '../injectable.ts';

/**
 * Class decorator that registers the class as a controller artifact and stores its tags, transport and, for REST and gRPC, its `path`.
 * The transport is REST by default, gRPC with a `service`, or IPC with a `contract` (no `path`; a server ignores it).
 *
 * @example
 * ```typescript
 * import { BaseRESTController, controller } from '@venizia/ignis';
 *
 * export @controller({ path: '/orders', tags: ['Order'] })
 * class OrderController extends BaseRESTController {
 *   constructor() {
 *     super({ scope: OrderController.name, path: '/orders' });
 *   }
 *
 *   override binding(): void {}
 * }
 * ```
 */
export const controller = (metadata: TControllerMetadata): ClassDecorator => {
  return (target) => {
    injectable({
      type: ArtifactTypes.CONTROLLER,
      ...InjectableConfig.pickRegistrationOptions({ metadata }),
    })(target);
    MetadataRegistry.getInstance().controllers.setMetadata({ target, metadata });
  };
};
