import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import { MetadataRegistry as _MetadataRegistry } from '@venizia/ignis-inversion';
import { SingletonRealm } from '../singleton-realm.ts';
import {
  ArtifactRegistry,
  ControllerRegistry,
  DatasourceRegistry,
  ModelRegistry,
  RepositoryRegistry,
} from './registries/index.ts';

/** Central metadata registry: one property per concern, each the single home of its records. */
export class MetadataRegistry extends _MetadataRegistry {
  static readonly SINGLETON_REAL_KEY = 'metadata-registry';

  /** Every namespace a registry made by this copy carries; `getInstance` refuses a shared registry that lacks one. */
  static readonly NAMESPACES = [
    'artifacts',
    'models',
    'datasources',
    'repositories',
    'controllers',
  ] as const satisfies ReadonlyArray<keyof MetadataRegistry>;

  /** Every artifact a stereotype decorated: discovery, registration options and `@provide` methods, built-in and custom types alike. */
  readonly artifacts = new ArtifactRegistry();

  /** Every registered model: entries by name and by table schema, shared schemas, `@model` metadata, relations and authorize settings. */
  readonly models = new ModelRegistry();

  /** The model classes each datasource owns and what `@datasource` declared. */
  readonly datasources = new DatasourceRegistry({ models: this.models });

  /** Each repository's binding and what `@repository` declared. */
  readonly repositories = new RepositoryRegistry({ datasources: this.datasources });

  /** What `@controller` declared, and the routes and rpcs of each transport. */
  readonly controllers = new ControllerRegistry();

  private constructor() {
    super();
  }

  static getInstance(): MetadataRegistry {
    const instance = SingletonRealm.resolve({
      key: MetadataRegistry.SINGLETON_REAL_KEY,
      create: () => {
        return new MetadataRegistry();
      },
    });

    // A registry made by an older copy of the kernel lacks the namespaces that came after it: that copy would keep writing to its own stores while this one reads the namespaces, and discovery, bindings and routes would split without a sign.
    const missing = MetadataRegistry.NAMESPACES.filter((name) => {
      return !Reflect.has(instance, name);
    });

    if (missing.length > 0) {
      throw getError({
        statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
        message: `[MetadataRegistry][getInstance] Two versions of @venizia/ignis-kernel are loaded: the registry in this process was created by an older one | Missing: ${missing.join(', ')} | Install one version of @venizia/ignis-kernel`,
      });
    }

    return instance;
  }

  clearAll(): void {
    this.models.reset();
    this.repositories.reset();
    this.datasources.reset();
  }
}
