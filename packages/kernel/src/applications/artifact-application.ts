import type { TBindingNamespace } from '@/common/bindings';
import { BindingNamespaces } from '@/common/bindings';
import type { BaseComponent } from '@/components/base';
import type { BaseConfiguration } from '@/configurations/base';
import type { IDataSource } from '@/datasources';
import { ArtifactBindingKeys } from '@/decorators/artifact-keys';
import { Container } from '@/helpers/inversion/container';
import { MetadataRegistry } from '@/helpers/inversion/registry';
import type { TMixinOpts, TOptionsOf } from '@/mixins/common/options';
import type { IBaseRepository } from '@/repositories/common/types/base-repository';
import type { IService } from '@/services/common/types';
import type { Binding, TBindingKey, TBindingScope } from '@venizia/ignis-inversion';
import { BindingScopes } from '@venizia/ignis-inversion';
import type { TClass, TValueOrPromise } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TArtifactIndexInput } from './common/types/artifacts';

/** What the registration flow reads: the generated indexes, discovery, the boot checks and the datasource close timeout. */
export interface IArtifactApplicationConfigs {
  /** Generated indexes to register before `preConfigure` - one, or an array composed from several packages. */
  artifacts?: TArtifactIndexInput;

  /**
   * Registers every class a stereotype decorated, so an application lists none of its own. An absent
   * `artifacts` keeps meaning "register nothing", never "register everything". Both together
   * register the union, de-duplicated - which is how an application discovers its own classes and
   * still composes a library index.
   *
   * @default false
   */
  discoverArtifacts?: boolean;

  /** Boot-time checks. Without `binding`, nothing is verified, and hand registration and same-key override stay allowed. */
  bootChecks?: {
    binding?: {
      doVerify: boolean;
      allowManual: boolean;

      /** @default true */
      allowOverride: boolean;
    };

    /**
     * Two different classes deriving one binding key from their class name fail registration: in a
     * minified build the second would silently replace the first. A development setup that
     * re-registers after a hot reload re-evaluates modules, which looks the same; `true` there turns
     * the failure into a warning.
     */
    allowDerivedKeyCollision?: boolean;
  };

  /**
   * How long `stop()` waits, in ms, for one datasource's `close()` before it logs and moves on; `0`
   * waits without limit.
   *
   * @default 10_000
   */
  dataSourceCloseTimeoutMs?: number;
}

/**
 * The registration flow of an application, with no router and no Hono: `component`, `configuration`,
 * `controller`, `service`, `repository` and `dataSource` bind a class under a derived or pinned key, and
 * the same-key guard runs on every one. `RestApplication` inherits it; a browser host extends it directly.
 */
export abstract class ArtifactApplication extends Container {
  protected configs: IArtifactApplicationConfigs;
  protected artifactOptions = new Map<string, object>();

  constructor(opts: { scope: string; config?: IArtifactApplicationConfigs }) {
    super({ scope: opts.scope });

    this.configs = Object.assign({}, opts.config);
  }

  /** The scope a registration takes when its class names none: a service and a repository are TRANSIENT, every other kind SINGLETON. Override it once to change a whole host (a React hook resolves on every render). */
  protected getDefaultScope(opts: { namespace: TBindingNamespace }): TBindingScope {
    const { namespace } = opts;

    return namespace === BindingNamespaces.SERVICE || namespace === BindingNamespaces.REPOSITORY
      ? BindingScopes.TRANSIENT
      : BindingScopes.SINGLETON;
  }

  /** The application hook currently running, so `registerArtifact` can tell a hand registration inside `preConfigure`/`postConfigure` from one the index step made. */
  protected runningApplicationHook: string | undefined;

  protected async runApplicationHook(opts: {
    name: string;
    hook: () => TValueOrPromise<void>;
  }): Promise<void> {
    this.runningApplicationHook = opts.name;

    try {
      await opts.hook();
    } finally {
      this.runningApplicationHook = undefined;
    }
  }

  /** The same-key guard behind every artifact registration (`component`/`controller`/`service`/`repository`/`dataSource`). `allowOverride` defaults true to match `bind()`'s overwrite behavior; `allowOverride: false` on one registration, or `bootChecks.binding.allowOverride: false` for the whole application, opts into strict mode. */
  protected assertNoBindingCollision(opts: {
    key: TBindingKey;
    allowOverride?: boolean;
    caller: string;
  }): void {
    const { key, caller } = opts;
    const allowOverride =
      opts.allowOverride ?? this.configs.bootChecks?.binding?.allowOverride ?? true;

    if (allowOverride || !this.isBound({ key })) {
      return;
    }

    const reason =
      opts.allowOverride === false
        ? `'allowOverride: false' was set and this key collides with an existing binding | Use a distinct 'opts.binding' key, or drop 'allowOverride: false' if overriding is intentional`
        : `'bootChecks.binding.allowOverride' is false and this key collides with an existing binding | Use a distinct 'opts.binding' key, or set 'allowOverride: true' on this registration if overriding is intentional`;

    throw getError({
      message: `[${caller}] Binding key already registered: '${key}' | ${reason}`,
    });
  }

  /** Resolution order for every registration: explicit `opts` > the class's `@injectable` defaults > the derived key and the kind's default scope. `order` and `when` are `registerArtifacts`' concern, not this one. */
  protected registerArtifact<Base>(opts: {
    target: TClass<Base>;
    namespace: TBindingNamespace;
    defaultScope: TBindingScope;
    caller: string;
    opts?: TMixinOpts;
  }): Binding<Base> {
    const { target, namespace, defaultScope, caller } = opts;
    const declared = MetadataRegistry.getInstance().artifacts.get({ target });

    if (
      this.runningApplicationHook &&
      this.configs.artifacts &&
      this.configs.bootChecks?.binding?.allowManual === false
    ) {
      throw getError({
        message: `[${caller}] '${target.name}' is registered by hand inside ${this.runningApplicationHook}() while 'configs.artifacts' is set and 'bootChecks.binding.allowManual' is false | Move the class into the generated index (or an explicit entry of 'configs.artifacts'), or allow manual registration`,
      });
    }

    const pinned = opts.opts?.binding ?? declared?.binding;
    BindingNamespaces.assertArtifactNamespace({
      namespace: pinned?.namespace ?? namespace,
      artifact: target.name,
      caller,
    });

    const { key } = ArtifactBindingKeys.resolve({ target, namespace, binding: pinned });

    // What `@inject({ target })` reads back. Only here knows the call site's `binding`, and a
    // class registered by hand has no stereotype metadata to derive one from.
    MetadataRegistry.getInstance().setBindingKey({ target, key });

    if (opts.opts?.options !== undefined) {
      this.artifactOptions.set(key, opts.opts.options);
    }

    this.assertNoBindingCollision({
      key,
      allowOverride: opts.opts?.allowOverride ?? declared?.allowOverride,
      caller,
    });

    return this.bind<Base>({ key })
      .toClass(target)
      .setScope(declared?.scope ?? defaultScope);
  }

  configuration<Base extends BaseConfiguration<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.CONFIGURATION,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.CONFIGURATION }),
      caller: this.configuration.name,
      opts,
    });
  }

  /** The options are checked against the ones the class declares. */
  component<Base extends BaseComponent>(
    target: TClass<Base>,
    opts?: TMixinOpts<TOptionsOf<Base>>,
  ): Binding<Base>;
  /** A generic class or an explicit options type: the options decide the type argument. */
  component<Base extends BaseComponent<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base>;
  component<Base extends BaseComponent<Options>, Options extends object = {}>(
    target: TClass<Base>,
    opts?: TMixinOpts<Options>,
  ): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.COMPONENT,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.COMPONENT }),
      caller: this.component.name,
      opts,
    });
  }

  /** SINGLETON like `component()`: `RestComponent` mounts the one instance it resolves, so a second resolution must be that instance, not an unmounted twin. */
  controller<Base>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.CONTROLLER,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.CONTROLLER }),
      caller: this.controller.name,
      opts,
    });
  }

  service<Base extends IService>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.SERVICE,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.SERVICE }),
      caller: this.service.name,
      opts,
    });
  }

  repository<Base extends IBaseRepository>(target: TClass<Base>, opts?: TMixinOpts): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.REPOSITORY,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.REPOSITORY }),
      caller: this.repository.name,
      opts,
    });
  }

  dataSource<Base extends IDataSource>(
    target: TClass<Base>,
    opts?: TMixinOpts<TOptionsOf<Base>>,
  ): Binding<Base> {
    return this.registerArtifact({
      target,
      namespace: BindingNamespaces.DATASOURCE,
      defaultScope: this.getDefaultScope({ namespace: BindingNamespaces.DATASOURCE }),
      caller: this.dataSource.name,
      opts,
    });
  }
}
