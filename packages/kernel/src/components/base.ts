import type { Container } from '#src/helpers/inversion/container';
import type { IConfigurable, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import type { Binding } from '@venizia/ignis-inversion';

type TInitDefault = { enable: false } | { enable: true; container: Container };

/** Base of every component: `configure()` stores the options once, then runs `binding()` to register the component bindings. A second `configure()` call is a no-op. */
export abstract class BaseComponent<ConfigurableOptions extends object = {}>
  extends BaseHelper
  implements IConfigurable<ConfigurableOptions>
{
  protected bindings: Record<string, Binding>;

  protected initDefault: TInitDefault;
  protected isConfigured = false;

  /** What `application.component(Ctor, { options })` handed this instance, set before `binding()` runs. Optional, not defaulted to `{}`: a component registered through `configs.artifacts` gets no options and uses `??` to fall back to its binding, which an empty object would silently defeat. */
  options?: ConfigurableOptions;

  constructor(opts: {
    scope: string;
    initDefault?: TInitDefault;
    bindings?: Record<string, Binding>;
  }) {
    super(opts);

    this.initDefault = opts.initDefault ?? { enable: false };
    this.bindings = opts.bindings ?? {};
  }

  abstract binding(): TValueOrPromise<void>;

  /** Override this, not the field, to resolve options lazily. */
  getOptions(): ConfigurableOptions | undefined {
    return this.options;
  }

  protected initDefaultBindings(opts: { container: Container }) {
    const { container } = opts;

    if (!container) {
      throw getError({
        message: '[initBindings] Invalid DI Container to init bindings!',
      });
    }

    const declaredBindings = Object.values(this.bindings);

    for (const binding of declaredBindings) {
      if (container.isBound({ key: binding.key })) {
        continue;
      }

      container.set({ binding });
    }
  }

  async configure(opts?: ConfigurableOptions): Promise<void> {
    if (this.isConfigured) {
      return;
    }

    const t = performance.now();

    this.options = opts;

    this.logger.for(this.binding.name).debug('START | Binding component | Options: %j', opts ?? {});

    if (this.initDefault?.enable) {
      this.initDefaultBindings({ container: this.initDefault.container });
    }

    await this.binding();

    this.isConfigured = true;
    this.logger
      .for(this.binding.name)
      .debug('DONE | Binding component | Took: %s (ms)', performance.now() - t);
  }
}
