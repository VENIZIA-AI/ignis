import 'reflect-metadata';

import { ArtifactNamespaces } from '@/common/bindings';
import { MetadataKeys } from '../common/keys';
import { ArtifactTypes } from '../common/constants';
import type { IArtifactMetadata, IProvideMetadata } from '../common/types';

/**
 * The one place that knows what an artifact is: the classes a stereotype decorated, the registration options each
 * carries and the `@provide` methods. Built-in and custom (`ArtifactTypes.define`) types are queried the same way.
 */
export class ArtifactRegistry {
  /** Every class a stereotype decorated, in decoration order - which is import order, and is identical in a bundle. Registration order still comes from `order` and the configuration sort. */
  private discovered: object[] = [];

  /** Records the options of a class and adds it to the discovery list, once. */
  register<Target extends object = object, ApplicationType = unknown>(opts: {
    target: Target;
    metadata: IArtifactMetadata<ApplicationType>;
  }): void {
    const { target, metadata } = opts;
    Reflect.defineMetadata(MetadataKeys.ARTIFACT, metadata, target);
    this.discover({ target });
  }

  /** @internal For the deprecated flat `addDiscoveredArtifact`, which discovers a class without recording options; goes with it. */
  discover<Target extends object = object>(opts: { target: Target }): void {
    if (!this.discovered.includes(opts.target)) {
      this.discovered.push(opts.target);
    }
  }

  /** Own metadata only: a subclass of a decorated class is not itself an artifact. */
  get<Target extends object = object>(opts: { target: Target }): IArtifactMetadata | undefined {
    return Reflect.getOwnMetadata(MetadataKeys.ARTIFACT, opts.target);
  }

  has<Target extends object = object>(opts: { target: Target }): boolean {
    return this.get(opts) !== undefined;
  }

  /**
   * The discovered classes in decoration order, narrowed by `type` and/or `namespace` (the namespace a class binds
   * under: its own `binding.namespace`, else the one its type maps to). A type or namespace nothing uses gives `[]`.
   */
  list(opts: { type?: string; namespace?: string } = {}): ReadonlyArray<object> {
    const { type, namespace } = opts;

    if (type === undefined && namespace === undefined) {
      return [...this.discovered];
    }

    return this.discovered.filter((target) => {
      const metadata = this.get({ target });

      if (!metadata) {
        return false;
      }

      if (type !== undefined && metadata.type !== type) {
        return false;
      }

      return namespace === undefined || this.namespaceOf({ metadata }) === namespace;
    });
  }

  /** The built-in types followed by the ones the application declared with `ArtifactTypes.define`. */
  types(): string[] {
    return [...ArtifactTypes.values(), ...ArtifactTypes.definedTypes()];
  }

  addProvide<Target extends object = object>(opts: {
    target: Target;
    metadata: IProvideMetadata;
  }): void {
    const current = this.provides({ target: opts.target });
    Reflect.defineMetadata(MetadataKeys.PROVIDES, [...current, opts.metadata], opts.target);
  }

  provides<Target extends object = object>(opts: { target: Target }): IProvideMetadata[] {
    return Reflect.getOwnMetadata(MetadataKeys.PROVIDES, opts.target) ?? [];
  }

  /** Tests only: the list is process-wide and a suite that decorates classes would leak into the next one. */
  reset(): void {
    this.discovered = [];
  }

  private namespaceOf(opts: { metadata: IArtifactMetadata }): string | undefined {
    const { metadata } = opts;

    if (metadata.binding?.namespace) {
      return metadata.binding.namespace;
    }

    if (!this.types().includes(metadata.type)) {
      return undefined;
    }

    return ArtifactNamespaces.resolve({ type: metadata.type });
  }
}
