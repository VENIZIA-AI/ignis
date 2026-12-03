import type { BaseApplication } from '@/base/applications/base';
import { BaseComponent } from '@venizia/ignis-kernel';
import { inject } from '@venizia/ignis-kernel';
import { CoreBindings } from '@venizia/ignis-kernel';
import { getError, Toggle } from '@venizia/ignis-helpers/core';
import { type TValueOrPromise } from '@venizia/ignis-helpers/common';
import { AuthorizeReadChecker } from './read-permission.checker';
import {
  AuthorizationEnforcerRegistry,
  AuthorizeBindingKeys,
  type IAuthorizeOptions,
  ReadPermissionRegistry,
} from '@venizia/ignis-kernel';

/** Registers authorization from the options bound under `AuthorizeBindingKeys.OPTIONS`, and the include read check unless `includeCheck` is `{ use: false }`. Throws at binding time when no options are bound. */
export class AuthorizeComponent extends BaseComponent {
  constructor(
    @inject({ key: CoreBindings.APPLICATION_INSTANCE }) private application: BaseApplication,
  ) {
    super({
      scope: AuthorizeComponent.name,
      initDefault: { enable: true, container: application },
    });
  }

  override binding(): TValueOrPromise<void> {
    const options = this.application.get({
      key: AuthorizeBindingKeys.OPTIONS,
      isOptional: true,
    });

    if (!options) {
      throw getError({
        message:
          '[AuthorizeComponent] No authorize options found. Bind options to AuthorizeBindingKeys.OPTIONS before registering the component.',
      });
    }

    const isIncludeChecked =
      options.includeCheck === undefined ||
      Toggle.isUsed(options.includeCheck, { name: '[AuthorizeComponent] includeCheck' });

    this.bindAlwaysAllowRoles({ options });

    // The registry otherwise finds options only through a registered enforcer's container, so
    // `defaultDecision` would be unreadable in the one case it decides: no enforcer registered.
    AuthorizationEnforcerRegistry.getInstance().setOptions({ options });

    if (isIncludeChecked) {
      AuthorizeReadChecker.install();
    } else {
      // Cleared, not left alone: a checker an earlier binding installed would otherwise keep checking.
      ReadPermissionRegistry.clear();
    }

    this.logger.for(this.binding.name).info('Authorization configured');
  }

  private bindAlwaysAllowRoles(opts: { options: IAuthorizeOptions }): void {
    if (!opts.options.alwaysAllowRoles?.length) {
      return;
    }

    this.application
      .bind({ key: AuthorizeBindingKeys.ALWAYS_ALLOW_ROLES })
      .toValue(opts.options.alwaysAllowRoles);
  }
}
