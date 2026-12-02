---
title: "@venizia/ignis-kernel/metadata (2 of 2)"
description: "Every export of @venizia/ignis-kernel/metadata, from the built declarations (generated)."
---

# `@venizia/ignis-kernel/metadata (2 of 2)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 2 of 2 of [`@venizia/ignis-kernel/metadata`](/references/api/venizia-ignis-kernel-metadata).

## `MetadataRegistry`

*class*

Central metadata registry: decorator metadata, the model registry, repository bindings and auto-discovery.

```ts
export declare class MetadataRegistry extends BaseRegistry {
    static readonly SINGLETON_REAL_KEY = "metadata-registry";
    /** Every artifact a stereotype decorated: discovery, registration options and `@provide` methods, built-in and custom types alike. */
    readonly artifacts: ArtifactRegistry;
    private constructor();
    static getInstance(): MetadataRegistry;
    clearAll(): void;
    /** @deprecated Use `artifacts.register`. Removed with the other flat members. */
    addDiscoveredArtifact<Target extends object = object>(opts: {
        target: Target;
    }): void;
    /** @deprecated Use `artifacts.list`. */
    getDiscoveredArtifacts(): ReadonlyArray<object>;
    /** @deprecated Use `artifacts.reset`. */
    clearDiscoveredArtifacts(): void;
    /** @deprecated Use `artifacts.register`. */
    setArtifactMetadata<Target extends object = object, ApplicationType = unknown>(opts: {
        target: Target;
        metadata: IArtifactMetadata<ApplicationType>;
    }): void;
    /** @deprecated Use `artifacts.get`. */
    getArtifactMetadata<Target extends object = object>(opts: {
        target: Target;
    }): IArtifactMetadata | undefined;
    /** @deprecated Use `artifacts.addProvide`. */
    addProvideMetadata<Target extends object = object>(opts: {
        target: Target;
        metadata: IProvideMetadata;
    }): void;
    /** @deprecated Use `artifacts.provides`. */
    getProvideMetadata<Target extends object = object>(opts: {
        target: Target;
    }): IProvideMetadata[];
}

declare const BaseRegistry: {
    new (...args: any[]): {
        addRpc<Target extends object = object>(opts: {
            target: Target;
            methodName: string | symbol;
            configs: import("./common/index.js").IRpcMetadata;
        }): void;
        getRpcs<Target extends object = object>(opts: {
            target: Target;
        }): Map<string | symbol, import("./common/index.js").IRpcMetadata> | undefined;
        getRpc<Target extends object = object>(opts: {
            target: Target;
            methodName: string | symbol;
        }): import("./common/index.js").IRpcMetadata | undefined;
        hasRpcs<Target extends object = object>(opts: {
            target: Target;
        }): boolean;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
        controllers: import("./registries/index.js").ControllerRegistry;
    };
} & {
    new (...args: any[]): {
        getRoutes<Target extends object = object>(opts: {
            target: Target;
        }): Map<string | symbol, import("../../index.js").IAuthRouteConfig> | undefined;
        getRoute<Target extends object = object>(opts: {
            target: Target;
            methodName: string | symbol;
        }): import("../../index.js").IAuthRouteConfig | undefined;
        hasRoutes<Target extends object = object>(opts: {
            target: Target;
        }): boolean;
        addRoute<Target extends object = object>(opts: {
            target: Target;
            methodName: string | symbol;
            configs: import("../../index.js").IAuthRouteConfig;
        }): void;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
        controllers: import("./registries/index.js").ControllerRegistry;
    };
} & {
    new (...args: any[]): {
        readonly controllers: import("./registries/index.js").ControllerRegistry;
        setControllerMetadata<Target extends object = object>(opts: {
            target: Target;
            metadata: import("./common/index.js").TControllerMetadata;
        }): void;
        getControllerMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./common/index.js").TControllerMetadata | undefined;
        getRestControllerMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./common/index.js").IRestControllerMetadata | undefined;
        getGrpcControllerMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./common/index.js").IGrpcControllerMetadata | undefined;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
    };
} & {
    new (...args: any[]): {
        readonly repositories: import("./registries/index.js").RepositoryRegistry;
        setRepositoryMetadata<Target extends object = object, Model extends import("../../index.js").AbstractEntity = import("../../index.js").AbstractEntity<unknown>, DataSource extends import("../../index.js").IDataSource = import("../../index.js").IDataSource<{}, import("../../index.js").TAnyDataSourceSchema, {}>>(opts: {
            target: Target;
            metadata: import("./common/index.js").TRepositoryMetadata<Model, DataSource> & {
                _resolved?: import("./common/index.js").IResolvedRepositoryMetadata<Model, DataSource> | undefined;
            };
        }): void;
        getRepositoryMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./registries/index.js").TStoredRepositoryMetadata<import("../../index.js").AbstractEntity<unknown>, import("../../index.js").IDataSource<{}, import("../../index.js").TAnyDataSourceSchema, {}>> | undefined;
        registerRepositoryBinding<Model extends import("../../index.js").AbstractEntity = import("../../index.js").AbstractEntity<unknown>, DataSource extends import("../../index.js").IDataSource = import("../../index.js").IDataSource<{}, import("../../index.js").TAnyDataSourceSchema, {}>>(opts: import("./common/index.js").IRepositoryBinding<Model, DataSource>): void;
        getRepositoryBinding(opts: {
            target: Function;
        } | {
            name: string;
        }): import("./common/index.js").IRepositoryBinding<import("../../index.js").AbstractEntity<unknown>, import("../../index.js").IDataSource<{}, import("../../index.js").TAnyDataSourceSchema, {}>> | undefined;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
        datasources: import("./registries/index.js").DatasourceRegistry;
    };
} & {
    new (...args: any[]): {
        readonly datasources: import("./registries/index.js").DatasourceRegistry;
        setDataSourceMetadata<Target extends object = object>(opts: {
            target: Target;
            metadata?: import("./common/index.js").IDataSourceMetadata;
        }): void;
        getDataSourceMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./common/index.js").IDataSourceMetadata | undefined;
        getDataSourceModelClasses(opts: {
            dataSource: string | import("@venizia/ignis-inversion").TClass<import("../../index.js").IDataSource>;
        }): Set<import("@venizia/ignis-inversion").TClass<unknown>>;
        getModels(opts: {
            dataSource: string | import("@venizia/ignis-inversion").TClass<import("../../index.js").IDataSource>;
        }): {
            name: string;
            schema: unknown;
            relations?: unknown;
        }[];
        getModelClasses(opts: {
            dataSource: string | import("@venizia/ignis-inversion").TClass<import("../../index.js").IDataSource>;
        }): Array<import("@venizia/ignis-inversion").TClass<unknown>>;
        buildSchema(opts: {
            dataSource: string | import("@venizia/ignis-inversion").TClass<import("../../index.js").IDataSource>;
        }): {
            schema: Record<string, unknown>;
            relations: Record<string, unknown>;
        };
        hasModels(opts: {
            dataSource: string | import("@venizia/ignis-inversion").TClass<import("../../index.js").IDataSource>;
        }): boolean;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
        models: import("./registries/index.js").ModelRegistry;
    };
} & {
    new (...args: any[]): {
        readonly models: import("./registries/index.js").ModelRegistry;
        setModelMetadata<Target extends object = object>(opts: {
            target: Target;
            metadata: import("./common/index.js").IModelMetadata;
        }): void;
        getModelMetadata<Target extends object = object>(opts: {
            target: Target;
        }): import("./common/index.js").IModelMetadata | undefined;
        registerModel<Model extends import("../../index.js").AbstractEntity = import("../../index.js").AbstractEntity<unknown>>(opts: {
            target: import("./common/index.js").TDecoratorModelTarget<Model>;
            metadata: import("./common/index.js").IModelMetadata;
        }): void;
        getModelEntry(opts: {
            name: string;
        }): import("./common/index.js").IModelRegistryEntry | undefined;
        getModelEntryBySchema(opts: {
            schema: object;
        }): import("./common/index.js").IModelRegistryEntry | undefined;
        getAllModels(): ReadonlyMap<string, import("./common/index.js").IModelRegistryEntry>;
        getModelAuthorizeSettings(opts: {
            name: string;
        }): import("./common/index.js").IModelAuthorizeSettings | undefined;
        getAuthorizeModelPrincipals(opts: {
            format: "array";
        }): string[];
        getAuthorizeModelPrincipals(opts: {
            format: "record";
        }): Record<string, string>;
        getAuthorizeModelSettings(opts: {
            format: "array";
        }): {
            name: string;
            authorize: import("./common/index.js").IModelAuthorizeSettings;
            entry: import("./common/index.js").IModelRegistryEntry;
        }[];
        getAuthorizeModelSettings(opts: {
            format: "record";
        }): Record<string, {
            authorize: import("./common/index.js").IModelAuthorizeSettings;
            entry: import("./common/index.js").IModelRegistryEntry;
        }>;
        resolveModelRelations(modelMeta: Pick<import("./common/index.js").IModelRegistryEntry, "schema" | "relationsResolver" | "_builtRelations">): unknown;
        resolveModelKey(opts: {
            modelClass: {
                name: string;
            };
        }): string;
        define: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
            value: Value;
        }) => void;
        get: <Target extends object = object, Value = unknown>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => Value | undefined;
        has: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        delete: <Target extends object = object>(opts: {
            target: Target;
            key: import("@venizia/ignis-inversion").TMetadataKey;
        }) => boolean;
        getKeys: <Target extends object = object>(opts: {
            target: Target;
        }) => import("@venizia/ignis-inversion").TMetadataKey[];
        getMethodNames: <T = unknown>(opts: {
            target: import("@venizia/ignis-inversion").TClass<T>;
        }) => string[];
        clearMetadata: <T extends object = object>(opts: {
            target: T;
        }) => void;
        setPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
            metadata: import("@venizia/ignis-inversion").IPropertyMetadata;
        }) => void;
        getPropertiesMetadata: <T extends object = object>(opts: {
            target: T;
        }) => Map<string | symbol, import("@venizia/ignis-inversion").IPropertyMetadata> | undefined;
        getPropertyMetadata: <T extends object = object>(opts: {
            target: T;
            propertyName: string | symbol;
        }) => import("@venizia/ignis-inversion").IPropertyMetadata | undefined;
        setInjectMetadata: <T extends object = object>(opts: {
            target: T;
            index: number;
            metadata: import("@venizia/ignis-inversion").IInjectMetadata;
        }) => void;
        getInjectMetadata: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").IInjectMetadata[] | undefined;
        setBindingKey: <T extends object = object>(opts: {
            target: T;
            key: import("@venizia/ignis-inversion").TBindingKey;
            isProvisional?: boolean;
        }) => void;
        getBindingKey: <T extends object = object>(opts: {
            target: T;
        }) => import("@venizia/ignis-inversion").TBindingKey | undefined;
        scope: string;
        identifier: string;
    };
} & typeof _MetadataRegistry;
```

Source: `packages/kernel/src/helpers/inversion/registry.ts`

## `model`

*const*

Registers a model class with its static schema and relations.

**Example**
```typescript
import { model } from '@venizia/ignis';
import { ModelFactory } from '@venizia/ignis-connectors/postgres';
import { pgTable, serial, text } from 'drizzle-orm/pg-core';

const noteTable = pgTable('Note', { id: serial('id').primaryKey(), body: text('body') });

export @model({ settings: { query: { limit: { default: 20 } } } })
class Note extends ModelFactory.defineEntity({ table: noteTable }) {}
```

```ts
export declare const model: (input?: IModelMetadata) => ClassDecorator;
```

Source: `packages/kernel/src/base/metadata/persistents/model.ts`

## `ModelRegistry`

*class*

The one place that knows the registered models: the entry of each name, the entry of each table schema, the
schemas two classes share, the `@model` metadata of a class and the relations of an entry.

```ts
export declare class ModelRegistry {
    private entries;
    private bySchema;
    /** Schemas two model classes have claimed: no model answers for them, and a later class cannot take the claim back. */
    private shared;
    readonly authorize: ModelAuthorization;
    /** Registers a model (called by @model) - relations are stored as a resolver, not resolved immediately, so circular references between models resolve lazily in `datasources.schema`. */
    register<Model extends AbstractEntity = AbstractEntity>(opts: {
        target: TDecoratorModelTarget<Model>;
        metadata: IModelMetadata;
    }): void;
    /** The entry registered under a model name. */
    get(opts: {
        name: string;
    }): IModelRegistryEntry | undefined;
    /** The model of a table schema; none when two classes share the table. */
    getBySchema(opts: {
        schema: object;
    }): IModelRegistryEntry | undefined;
    /** Whether two model classes claimed this table schema, so no model answers for it. */
    isShared(opts: {
        schema: object;
    }): boolean;
    /** Every registered model by name, in registration order. */
    list(): ReadonlyMap<string, IModelRegistryEntry>;
    /** The `@model` metadata of a class (inherited along the prototype chain, as the decorator metadata is). */
    metadata<Target extends object = object>(opts: {
        target: Target;
    }): IModelMetadata | undefined;
    setMetadata<Target extends object = object>(opts: {
        target: Target;
        metadata: IModelMetadata;
    }): void;
    /** The name a model class is registered under: its `@model({ name })`, or its class name when it has none. */
    keyOf(opts: {
        modelClass: {
            name: string;
        };
    }): string;
    /**
     * Resolves and caches the relations of an entry - called lazily when a datasource assembles its schema, so that
     * every `@model` class is registered first, which avoids circular-dependency ordering issues.
     */
    relations(opts: {
        entry: Pick<IModelRegistryEntry, 'schema' | 'relationsResolver' | '_builtRelations'>;
    }): unknown;
    /** Drops one model by name; its table claim stays, as a claim of a class that was loaded. Tests only. */
    remove(opts: {
        name: string;
    }): void;
    /** Tests only: the registry is process-wide and a suite that registers models would leak into the next one. */
    reset(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/model.registry.ts`

## `provide`

*const*

Marks a component method as the provider of `key`. `registerArtifacts` binds the key to a lazy provider that resolves the component and calls the method; SINGLETON unless `scope` says otherwise.

```ts
export declare const provide: (opts: {
    key: TBindingKey;
    scope?: TBindingScope;
}) => MethodDecorator;
```

Source: `packages/kernel/src/base/metadata/injectable.ts`

## `repository`

*const*

Class decorator that registers a repository and binds it to a model (or, for a remote repository, only a datasource). Called without arguments on a subclass it reuses the type, model and datasource of its nearest decorated parent; registration options are not inherited.

**Example**
```typescript
import { repository } from '@venizia/ignis';
import { DefaultCRUDRepository } from '@venizia/ignis-connectors/postgres';
import { AppDataSource } from './app.datasource';
import { Note, noteTable } from './note.model';

export @repository({ model: Note, dataSource: AppDataSource })
class NoteRepository extends DefaultCRUDRepository<typeof noteTable> {}
```

```ts
export declare const repository: <Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(metadata?: TRepositoryMetadata<Model, DataSource>) => ClassDecorator;
```

Source: `packages/kernel/src/base/metadata/persistents/repository/index.ts`

## `RepositoryRegistry`

*class*

The repositories: each one's model and datasource, and what `@repository` declared.

```ts
export declare class RepositoryRegistry {
    private readonly datasources;
    /** By repository class name, for the by-name API. Two classes may share a name; `bindingsByClass` cannot confuse them. */
    private bindingsByName;
    /** By repository class: a minified build renames classes, and two chunks may give two of them one name. */
    private bindingsByClass;
    constructor(opts: {
        datasources: DatasourceRegistry;
    });
    /** Links a repository to its model and datasource (called by `@repository`); the model joins the datasource's models. */
    bind<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(opts: IRepositoryBinding<Model, DataSource>): void;
    /** By class, walking up to the nearest decorated parent; by name only for callers holding a name. */
    binding(opts: {
        target: Function;
    } | {
        name: string;
    }): IRepositoryBinding<AbstractEntity> | undefined;
    setMetadata<Model extends AbstractEntity = AbstractEntity, DataSource extends IDataSource = IDataSource>(opts: {
        target: object;
        metadata: TStoredRepositoryMetadata<Model, DataSource>;
    }): void;
    /** Read along the prototype chain, so a subclass reads what its parent declared. */
    metadata(opts: {
        target: object;
    }): TStoredRepositoryMetadata | undefined;
    /** Drops every binding; the datasource links are `datasources.reset`'s. Tests only. */
    reset(): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/repository.registry.ts`

## `RestControllerRegistry`

*class*

The REST side of the controllers: what a REST controller declared and its routes.

```ts
export declare class RestControllerRegistry {
    private readonly controllers;
    constructor(opts: {
        controllers: ControllerRegistry;
    });
    /** The metadata of a REST controller, or of one that names no transport; `undefined` for a gRPC controller. */
    metadata(opts: {
        target: object;
    }): IRestControllerMetadata | undefined;
    routes(opts: {
        target: object;
    }): Map<string | symbol, IAuthRouteConfig> | undefined;
    route(opts: {
        target: object;
        methodName: string | symbol;
    }): IAuthRouteConfig | undefined;
    has(opts: {
        target: object;
    }): boolean;
    addRoute(opts: {
        target: object;
        methodName: string | symbol;
        configs: IAuthRouteConfig;
    }): void;
}
```

Source: `packages/kernel/src/helpers/inversion/registries/controller.registry.ts`

## `service`

*const*

Class decorator that registers the class as a service artifact; accepts the same registration options as `injectable`.

**Example**
```typescript
import { BaseService, service } from '@venizia/ignis';

export @service()
class MailService extends BaseService {
  constructor() {
    super({ scope: MailService.name });
  }
}
```

```ts
export declare const service: <ApplicationType = unknown>(opts?: IArtifactRegistrationOptions<ApplicationType>) => ClassDecorator;
```

Source: `packages/kernel/src/base/metadata/injectable.ts`

## `TBindingNamespace`

*type*

Valid `BindingNamespaces` values.

```ts
export type TBindingNamespace = TConstValue<typeof BindingNamespaces>;
```

Source: `packages/kernel/src/common/bindings.ts`
