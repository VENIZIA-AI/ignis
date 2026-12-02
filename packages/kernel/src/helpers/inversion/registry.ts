import type { TClass } from '@venizia/ignis-helpers/common';
import { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import { SingletonRealm } from '../singleton-realm';
import { MetadataKeys } from './common/keys';
import type { IArtifactMetadata, IProvideMetadata } from './common/types';
import { ArtifactRegistry } from './registries';
import type { IModelRegistryEntry, IRepositoryBinding } from './common/types';
import {
  ControllerMetadataMixin,
  DatasourceMetadataMixin,
  GrpcControllerMetadataMixin,
  ModelMetadataMixin,
  RepositoryMetadataMixin,
  RestControllerMetadataMixin,
} from './mixins';

const BaseRegistry = GrpcControllerMetadataMixin(
  RestControllerMetadataMixin(
    ControllerMetadataMixin(
      RepositoryMetadataMixin(ModelMetadataMixin(DatasourceMetadataMixin(_MetadataRegistry))),
    ),
  ),
);

/** Central metadata registry: decorator metadata, the model registry, repository bindings and auto-discovery. */
export class MetadataRegistry extends BaseRegistry {
  static readonly SINGLETON_REAL_KEY = 'metadata-registry';

  /** Every artifact a stereotype decorated: discovery, registration options and `@provide` methods, built-in and custom types alike. */
  readonly artifacts = new ArtifactRegistry();

  private constructor() {
    super();
    this.modelRegistry = new Map<string, IModelRegistryEntry>();
    this.modelsBySchema = new WeakMap<object, IModelRegistryEntry>();
    this.ambiguousSchemas = new WeakSet<object>();
    this.repositoryBindings = new Map<string, IRepositoryBinding>();
    this.repositoryBindingsByClass = new Map<Function, IRepositoryBinding>();
    this.datasourceModels = new Map<string | Function, Set<TClass<unknown>>>();
  }

  static getInstance(): MetadataRegistry {
    return SingletonRealm.resolve({
      key: MetadataRegistry.SINGLETON_REAL_KEY,
      create: () => new MetadataRegistry(),
    });
  }

  clearAll(): void {
    this.modelRegistry.clear();
    this.modelsBySchema = new WeakMap<object, IModelRegistryEntry>();
    this.ambiguousSchemas = new WeakSet<object>();
    this.repositoryBindings.clear();
    this.repositoryBindingsByClass.clear();
    this.datasourceModels.clear();
  }

  /** @deprecated Use `artifacts.register`. Discovers a class that already has artifact metadata. Removed with the other flat members. */
  addDiscoveredArtifact<Target extends object = object>(opts: { target: Target }): void {
    const metadata = this.artifacts.get(opts);

    if (metadata) {
      this.artifacts.register({ target: opts.target, metadata });
    }
  }

  /** @deprecated Use `artifacts.list`. */
  getDiscoveredArtifacts(): ReadonlyArray<object> {
    return this.artifacts.list();
  }

  /** @deprecated Use `artifacts.reset`. */
  clearDiscoveredArtifacts(): void {
    this.artifacts.reset();
  }

  /** @deprecated Use `artifacts.register`. */
  setArtifactMetadata<Target extends object = object, ApplicationType = unknown>(opts: {
    target: Target;
    metadata: IArtifactMetadata<ApplicationType>;
  }): void {
    Reflect.defineMetadata(MetadataKeys.ARTIFACT, opts.metadata, opts.target);
  }

  /** @deprecated Use `artifacts.get`. */
  getArtifactMetadata<Target extends object = object>(opts: {
    target: Target;
  }): IArtifactMetadata | undefined {
    return this.artifacts.get(opts);
  }

  /** @deprecated Use `artifacts.addProvide`. */
  addProvideMetadata<Target extends object = object>(opts: {
    target: Target;
    metadata: IProvideMetadata;
  }): void {
    this.artifacts.addProvide(opts);
  }

  /** @deprecated Use `artifacts.provides`. */
  getProvideMetadata<Target extends object = object>(opts: { target: Target }): IProvideMetadata[] {
    return this.artifacts.provides(opts);
  }
}
