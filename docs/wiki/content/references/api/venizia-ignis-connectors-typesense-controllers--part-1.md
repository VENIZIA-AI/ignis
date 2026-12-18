---
title: "@venizia/ignis-connectors/typesense/controllers (1 of 3)"
description: "Every export of @venizia/ignis-connectors/typesense/controllers, from the built declarations (generated)."
---

# `@venizia/ignis-connectors/typesense/controllers (1 of 3)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 1 of 3 of [`@venizia/ignis-connectors/typesense/controllers`](/references/api/venizia-ignis-connectors-typesense-controllers).

## `AbstractSearchController`

*class*

Base tier of a generated search controller: the repository handle plus the search / multi-search verbs; SearchControllerFactory returns a thin subclass that only builds route configs and wires them.

```ts
export declare abstract class AbstractSearchController<TEntity extends AbstractEntity<TAnyObjectSchema> = AbstractEntity<TAnyObjectSchema>, RouteEnv extends Env = Env, RouteSchema extends Schema = {}, BasePath extends string = '/', ConfigurableOptions extends object = {}, TDataObject extends object = TEntityDataObject<TEntity>, TExtra extends object = {}, Inject extends TInjectMap = {}> extends BaseRestController<RouteEnv, RouteSchema, BasePath, ConfigurableOptions> {
    repository: ReadableSearchRepository<TDataObject>;
    searchScope?: TSearchScopeResolver<RouteEnv, TExtra, Inject>;
    /** The `engineParams` names a caller may send, normalised (see {@link SearchEngineParams}). Empty: any `engineParams` is refused. */
    allowedEngineParams: ReadonlySet<string>;
    /** The friendly modes the controller serves (`modes.allow`). */
    allowedModes: ReadonlyArray<TSearchFriendlyMode>;
    /** Whether the controller serves `mode: 'raw'` and multi-search over HTTP (`modes.raw`). Closed by default: see {@link SearchRawAccess}. */
    isRawAllowed: boolean;
    /** `request.body.extend` was given: its keys are the scope's to read, and they do not go on to the repository. */
    isBodyExtended: boolean;
    /** The `query` option, resolved: the server's settings for a query. */
    querySettings?: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
    /** The `response` option when it is on. */
    responseTransform?: ISearchLooseResponse<RouteEnv, Inject>;
    /** The instances of the classes `inject` declares, by name: what every function source receives as `injected`. */
    injected: TInjected<Inject>;
    constructor(opts: {
        scope: string;
        isStrict?: boolean;
        repository: ReadableSearchRepository<TDataObject>;
        definitions: Record<string, IAuthRouteConfig>;
        /** Per-request search scope; see {@link TSearchScopeResolver}. */
        searchScope?: TSearchScopeResolver<RouteEnv, TExtra, Inject>;
        /** Names from `query.allow.tuning`, as `SearchEngineParams.resolveAllowlist` answers them. */
        allowedEngineParams?: ReadonlySet<string>;
        /** `modes.allow`, as `SearchModeAllowlist.resolve` answers it. */
        allowedModes?: ReadonlyArray<TSearchFriendlyMode>;
        /** `modes.raw`, as `SearchRawAccess.resolve` answers it. */
        isRawAllowed?: boolean;
        /** `request.body.extend` was given. */
        isBodyExtended?: boolean;
        /** The `query` option, as `SearchControllerConfig.resolve` answers it. */
        querySettings?: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
        /** The `response` option when it is on. */
        responseTransform?: ISearchLooseResponse<RouteEnv, Inject>;
        /** The instances of the classes `inject` declares, by name: `Injection.collect` answers them. Left out, none are declared. */
        injected?: TInjected<Inject>;
    });
    /** POST /search - single-collection keyword/semantic/hybrid/raw search. Carries the list headers of every IGNIS list endpoint; the body keeps `{ found, isFoundExact, hits }` because `isFoundExact` has no place in a `{ count, data }` envelope, and it is the only carrier of "found is an estimate". */
    search(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("@venizia/ignis-kernel").TJsonResponse<unknown, 200>>;
    /** POST /multi-search - cross-collection search, forwarded verbatim to the engine. */
    multiSearch(opts: {
        context: TRouteContext<RouteEnv>;
    }): Promise<import("@venizia/ignis-kernel").TJsonResponse<unknown, 200>>;
}
```

Source: `packages/connectors/src/search/core/controllers/abstract.ts`

## `ISearchControllerOptions`

*interface*

Configuration options for creating a search controller via SearchControllerFactory.build.

```ts
export interface ISearchControllerOptions<Repository extends TCrudRepositoryClass = TCrudRepositoryClass, Shape extends z.ZodRawShape = {}, TOutDocument extends object = TRepositoryDataObject<InstanceType<Repository>>, Inject extends TInjectMap = {}, RouteEnv extends Env = Env> {
    /** The repository class; its name is the binding the container injects, and its `@repository({ model })` supplies the entity whose SELECT schema drives the `hits[].document` shape in the response. */
    repository: Repository;
    /** When true, /search and /search/ are different routes. @default true */
    isStrict?: boolean;
    /**
     * The classes the function sources below need, by name: `inject: { products: ProductRepository }`. The container resolves
     * them once, with the controller, so a class that is not registered fails the boot and not a request. Every function
     * source (`scope`, `query.fixed`, `query.default`, `query.normalize`, `response.transform`) receives the instances as
     * `injected`, typed from this map: `({ hits, injected }) => injected.products.find(...)`. Classes only. A subclass that
     * declares its own constructor must pass every argument on to `super`.
     */
    inject?: Inject;
    /**
     * Authentication of both generated routes. Required: `{ strategies: [Authentication.STRATEGY_JWT] }` admits
     * a JWT caller only, and opening the routes means writing `{ skip: true }`. A config with no strategy and no `skip`
     * is refused when the controller is built, so a route is never open by omission.
     */
    authenticate: TRouteAuthenticateConfig;
    /** Authorization config applied to both generated routes. `authenticate: { skip: true }` drops it, as it does for any route. */
    authorize?: IAuthorizationSpec | IAuthorizationSpec[];
    /** The routes to generate: `{ search: { use: true } }`. A route left out, or `{ use: false }`, is not served. */
    routes: ISearchRoutes;
    /**
     * A function of the request context returning the filter this caller may search within. It is
     * ANDed into `input.filter.where` on the server: the client's own `where` can narrow it, never
     * widen or remove it. Fails closed - a scope that is null, undefined, not a usable `where`, or
     * throws refuses the request with 403. Return `ScopeFilters.UNRESTRICTED` to apply none for a trusted caller.
     *
     * `raw` mode hands the engine its own wire parameters, and a multi-search entry carries a raw
     * `filterBy`; neither can take a scope, so a scoped controller refuses `raw` (400) and must disable the
     * multi-search route (leave `routes.multiSearch` out), which `SearchControllerFactory.build` requires.
     * `engineParams` is refused on every controller unless `query.allow.tuning` lists it.
     */
    scope?: TSearchScopeResolver<RouteEnv, TSearchExtra<Shape>, Inject>;
    /**
     * Adds keys to the body of `POST /search`, on every `mode`: `request.body.extend` is a Zod shape, and each key is
     * validated with the rest of the body (a bad value is a 400) and shown in the OpenAPI document. The validated body,
     * typed from the shape, reaches `scope` as `input`, so a facet the engine does not know can still narrow the scope
     * (an `ids` list that must all match, say). The extra keys are not search fields: nothing else reads them.
     * A key the base body already has is refused when the controller is built.
     */
    request?: {
        body?: {
            extend: Shape;
        };
    };
    /**
     * What the server decides for a query (`fixed` wins over the client, `default` fills in what the client left out) and
     * which tuning knobs a client may send (`allow.tuning`). Typed against the model's fields and the datasource's engine.
     * A field the model hides, or a `queryBy` field that is not text, is refused when the controller is built, or with 500
     * when a function source returns it. `fixed` and `default` cannot be combined with `modes.raw` or `routes.multiSearch`:
     * both hand the engine their own parameters.
     */
    query?: ISearchQueryOptions<TRepositoryDataObject<InstanceType<Repository>>, TRepositoryTuning<Repository>, TSearchExtra<Shape>, Inject, RouteEnv>;
    /** Reshapes the hits of `POST /search` before they leave the route: `{ use: true, document, transform }`. */
    response?: TToggle<ISearchResponseTransform<TRepositoryDataObject<InstanceType<Repository>>, TOutDocument, Inject, RouteEnv>>;
    /**
     * `modes.raw: { use: true }` serves `mode: 'raw'` and multi-search over HTTP; left out, both answer 400, because they
     * bypass the model's default filter and hidden fields. A scoped controller cannot opt in.
     *
     * `modes.allow` names the other modes `POST /search` takes (left out: all three). The body schema and the OpenAPI
     * document are built from it; an empty list or a duplicate refuses the build.
     */
    modes?: {
        allow?: ReadonlyArray<TSearchFriendlyMode>;
        raw?: TToggle;
    };
}
```

Source: `packages/connectors/src/search/core/controllers/factory.ts`

## `ISearchFieldCatalog`

*interface*

What the model says about its fields, read once when the controller is built.

```ts
export interface ISearchFieldCatalog {
    /** Field name to field type. */
    fields: ReadonlyMap<string, string>;
    hidden: ReadonlySet<string>;
    /** The model's own `defaultQueryBy`: the names a keyed setting aligns to when no `queryBy` is set. */
    defaultQueryBy: readonly string[];
}
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `ISearchLooseResponse`

*interface*

`response` when it is on, with the document type erased: what the controller runs, whatever the model.

```ts
export interface ISearchLooseResponse<RouteEnv extends Env = Env, Inject extends TInjectMap = {}> {
    document: z.ZodType;
    transform: (opts: {
        hits: Array<TSearchHit<object>>;
        found: number;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput;
        injected: TInjected<Inject>;
    }) => TValueOrPromise<Array<TSearchLooseHit>>;
}
```

Source: `packages/connectors/src/search/core/controllers/response.ts`

## `ISearchLooseSettings`

*interface*

`ISearchQuerySettings` with its names as plain strings: what the build-time and per-request checks read, whatever the document.

```ts
export interface ISearchLooseSettings {
    queryBy?: string[];
    queryByWeights?: Record<string, number | undefined>;
    order?: string[];
    tuning?: Record<string, unknown>;
}
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `ISearchOptionsInput`

*interface*

The options of `SearchControllerFactory.build`, with the types that depend on the model and the engine left open: what `resolve` reads and checks at runtime.

```ts
export interface ISearchOptionsInput {
    authenticate?: TRouteAuthenticateConfig;
    authorize?: IAuthorizationSpec | IAuthorizationSpec[];
    routes: {
        search?: TToggle<ISearchRouteOptions>;
        multiSearch?: TToggle<ISearchRouteOptions>;
    };
    modes?: {
        raw?: TToggle;
        allow?: unknown;
    };
    query?: {
        fixed?: unknown;
        default?: unknown;
        normalize?: unknown;
        allow?: {
            tuning?: unknown;
        };
    };
    /** `inject`: the classes the function sources receive as `injected`. */
    inject?: unknown;
    response?: {
        use: boolean;
        document?: unknown;
        transform?: unknown;
    };
    hasScope: boolean;
}
```

Source: `packages/connectors/src/search/core/controllers/options.ts`

## `ISearchQueryOptions`

*interface*

The `query` option: what the server decides for a query, and what a client may still send.

```ts
export interface ISearchQueryOptions<Document extends object, Tuning extends object, TExtra extends object = {}, Inject extends TInjectMap = {}, RouteEnv extends Env = Env> {
    /** Wins over the client. A client value for a fixed setting is refused (400). */
    fixed?: TSearchSettingsSource<Document, Tuning, RouteEnv, TExtra, Inject>;
    /** Used when the client sent nothing for that setting; above the model's `defaultQueryBy`. */
    default?: TSearchSettingsSource<Document, Tuning, RouteEnv, TExtra, Inject>;
    /**
     * Rewrites the query text before anything else reads it: `query` of a keyword or hybrid request, `queryText` of a
     * semantic one. It runs after the scope and before `fixed` and `default`, so a function source reads the text it
     * returns. It is not called for a request that carries no text, and the engine still turns an empty string into `*`.
     * A throw, or a result that is not a string, answers 500.
     */
    normalize?: (opts: {
        text: string;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput & TExtra;
        injected: TInjected<Inject>;
    }) => TValueOrPromise<string>;
    /** What a client may send. `tuning` names the knobs a request's `engineParams` may carry; a name is fixed or allowed, never both. */
    allow?: {
        tuning?: [Tuning] extends [never] ? never[] : Array<Exclude<keyof Tuning & string, 'sortBy'>>;
    };
}
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `ISearchQuerySettings`

*interface*

What the application chooses for a query. Every name is camelCase and typed against the document.

```ts
export interface ISearchQuerySettings<Document extends object, Tuning extends object> {
    /** The text fields searched, in order. Keyword and hybrid only: semantic search has none. */
    queryBy?: Array<TSearchField<Document>>;
    /** The weight of each `queryBy` field, by name: the controller writes the positional list the engine wants. Name every `queryBy` field. */
    queryByWeights?: Partial<Record<TSearchField<Document>, number>>;
    /** Typed order entries (`'price'`, `'price DESC'`). Give it instead of a `tuning.sortBy`, never with it. */
    order?: Array<TOrderEntry<Document>>;
    /** The engine's typed tuning knobs. Absent for a datasource that binds none. */
    tuning?: [Tuning] extends [never] ? never : TSearchTuningInput<Document, Tuning>;
}
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `ISearchResolvedOptions`

*interface*

What the controller needs from its options, after every default and every cross-check.

```ts
export interface ISearchResolvedOptions<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> {
    /** Left out when `{ skip: true }` opens the routes. */
    authenticate?: {
        strategies?: TAuthStrategy[];
        mode?: TAuthMode;
    };
    /** `authenticate: { skip: true }` drops it, as for any route: with no caller, no authorization applies. */
    authorize?: IAuthorizationSpec | IAuthorizationSpec[];
    isRawAllowed: boolean;
    /** The friendly modes the body schema takes (`modes.allow`; every one when left out). */
    allowedModes: ReadonlyArray<TSearchFriendlyMode>;
    allowedEngineParams: ReadonlySet<string>;
    isSearchOn: boolean;
    isMultiSearchOn: boolean;
    /** The `request.headers` of each route that is on and names some. */
    requestHeaders: {
        search?: TAnyObjectSchema;
        multiSearch?: TAnyObjectSchema;
    };
    query?: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
    response?: ISearchLooseResponse<RouteEnv, Inject>;
}
```

Source: `packages/connectors/src/search/core/controllers/options.ts`

## `ISearchResolvedQuery`

*interface*

The `query` option as the controller keeps it.

```ts
export interface ISearchResolvedQuery<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> {
    fixed?: TSearchLooseSource<RouteEnv, TExtra, Inject>;
    default?: TSearchLooseSource<RouteEnv, TExtra, Inject>;
    normalize?: TSearchLooseNormalize<RouteEnv, TExtra, Inject>;
    /** The names of `query.allow.tuning`. */
    allowedTuning: ReadonlySet<string>;
    catalog: ISearchFieldCatalog;
}
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `ISearchResponseTransform`

*interface*

The `response` option when it is on: reshapes the hits before they leave the route.

```ts
export interface ISearchResponseTransform<Document extends object, TOutDocument extends object, Inject extends TInjectMap = {}, RouteEnv extends Env = Env> {
    /** The documents of the response: it replaces the model's schema in the OpenAPI document, and every transformed document is parsed against it (a mismatch answers 500). */
    document: z.ZodType<TOutDocument>;
    /** May drop hits. `found` stays the engine's count. Never runs for `raw` mode. */
    transform: (opts: {
        hits: Array<TSearchHit<Document>>;
        found: number;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput;
        /** The instances of the classes `inject` declares: reread rows from another repository, say. */
        injected: TInjected<Inject>;
    }) => TValueOrPromise<Array<TSearchHit<TOutDocument>>>;
}
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `ISearchRouteOptions`

*interface*

What a search route takes beside `use`: the request headers its OpenAPI document shows, the same `request.headers` a CRUD route takes.

```ts
export interface ISearchRouteOptions {
    request?: Pick<NonNullable<TCustomizableRouteConfig['request']>, 'headers'>;
}
```

Source: `packages/connectors/src/search/core/controllers/factory.ts`

## `ISearchRoutes`

*interface*

The routes of a search controller: a route that is not `{ use: true }` does not exist.

```ts
export interface ISearchRoutes {
    search?: TToggle<ISearchRouteOptions>;
    multiSearch?: TToggle<ISearchRouteOptions>;
}
```

Source: `packages/connectors/src/search/core/controllers/factory.ts`

## `ISearchSourceOptions`

*interface*

What a function source is called with, whatever the document: the same context, scoped input and injected instances the typed options declare.

```ts
export interface ISearchSourceOptions<RouteEnv extends Env, TExtra extends object, Inject extends TInjectMap> {
    context: TRouteContext<RouteEnv>;
    input: TTranslatableSearchInput & TExtra;
    injected: TInjected<Inject>;
}
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `SearchConfig`

*class*

Reads, checks and merges the `query` settings of a search controller.

```ts
export declare class SearchConfig {
    /**
     * The trust boundary of a function option (`query.fixed`, `query.default`, `query.normalize`): the typed options erase the
     * document and the engine here, and what the function returns is checked on every request.
     */
    static isFunctionOf<Fn extends (...args: never[]) => unknown>(value: unknown): value is Fn;
    /** `statusCode` is set for what a request carries and for what a function source returns; a definition error leaves it unset, as every build error does. */
    private static fail;
    /** The values of `record` for `names`, in that order; `undefined` when `names` is empty or one of them has no value. */
    private static toList;
    /** A keyed list knob (`{ title: 1, sku: 0 }`) becomes the positional list of `names`; any other value passes. */
    private static toKnob;
    /**
     * Checks one layer (`fixed` or `default`) against the model: only known settings; every field exists, is not hidden, and
     * `queryBy` holds text fields; weights and keyed knobs name exactly the layer's `queryBy`; `order` and `tuning.sortBy` are not both given.
     * A fixed tuning name that is also in `allow.tuning` is refused.
     */
    static assert(opts: {
        settings: unknown;
        scope: string;
        catalog: ISearchFieldCatalog;
        allowedTuning: ReadonlySet<string>;
        isFixed: boolean;
        statusCode?: number;
    }): ISearchLooseSettings;
    /** The sort names the engine defines itself: not fields of the model. */
    static readonly ENGINE_SORT_NAMES: ReadonlySet<string>;
    /**
     * Every run of characters in a sort string that can be part of a field name: quotes are dropped, and whitespace, brackets,
     * commas and the operators of an `_eval` split it. A name with a hyphen or a non-ASCII letter stays whole.
     */
    static sortTokens(opts: {
        value: string;
    }): string[];
    /** The top-level entries of an engine sort string: a comma inside brackets or a quoted string does not split. */
    static splitSortBy(opts: {
        value: string;
    }): string[];
    /** The name an entry starts with: the run before the first `(`, `:` or whitespace, without quotes. */
    static sortEntryName(opts: {
        entry: string;
    }): string;
    /** A source's settings for this request: a value as it is, a function called with `{ context, input }` and its result checked like a definition. A function that throws, or returns what is not a valid shape, answers 500: the value is the server's. */
    static resolveSource<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}>(opts: {
        source?: TSearchLooseSource<RouteEnv, TExtra, Inject>;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput & TExtra;
        injected: TInjected<Inject>;
        query: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
        isFixed: boolean;
    }): Promise<ISearchLooseSettings>;
    /**
     * Layers the settings of one request: `fixed`, else what the client sent (a tuning name only when allowed), else `default`,
     * else the model's `defaultQueryBy`. A client value for a fixed setting is a 400. A keyed setting becomes the positional
     * list of the request's `queryBy`; one that does not name every field is a 400 when it is fixed and dropped when it is a default.
     * `serverTuning` is the part of `engineParams` the server chose.
     */
    static merge(opts: {
        input: TTranslatableSearchInput;
        fixed: ISearchLooseSettings;
        defaults: ISearchLooseSettings;
        catalog: ISearchFieldCatalog;
    }): {
        input: Record<string, unknown>;
        serverTuning: Record<string, unknown>;
        serverOrder?: string[];
    };
    /**
     * The input with the query text `query.normalize` returned: `query` of a keyword or hybrid request, `queryText` of a
     * semantic one. A request without text is left as it is. A throw, or a result that is not a string, answers 500: the
     * function is the server's.
     */
    static normalize<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}>(opts: {
        query: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput & TExtra;
        injected: TInjected<Inject>;
    }): Promise<TTranslatableSearchInput & TExtra>;
    /**
     * The input of a request with the controller's `query` settings applied. What the server chose is checked with the engine's
     * own converter before the repository runs, so a bad value (`numTypos: -1`) is the server's 500 and not the client's 400.
     * The result is parsed with `SearchInputSchema`, which also drops the keys `request.body.extend` added.
     */
    static apply<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}>(opts: {
        query: ISearchResolvedQuery<RouteEnv, TExtra, Inject>;
        context: TRouteContext<RouteEnv>;
        input: TSearchInput & TExtra;
        injected: TInjected<Inject>;
        dialect: ISearchQueryDialect;
    }): Promise<TSearchInput>;
}
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `SearchControllerConfig`

*class*

Reads every option of `SearchControllerFactory.build` in one place, applies its defaults and makes every cross-check. Throws `[scope] what | why`, so a bad definition never boots.

```ts
export declare class SearchControllerConfig {
    private static fail;
    /** What the model says about its fields: names and types, the hidden ones, and `defaultQueryBy`. */
    static readCatalog(opts: {
        scope: string;
        entityClass: TClass<AbstractEntity>;
    }): ISearchFieldCatalog;
    /** The `request.headers` schema of a route that is on, when it names one: it must be a Zod object schema. */
    private static readHeaders;
    /** `inject` names classes only: a key, an instance or an optional dependency is not declared here. */
    private static assertInject;
    /** `authenticate` is required: a route is open only by an explicit `{ skip: true }`. */
    private static resolveAuthenticate;
    /** One `query.fixed` or `query.default`: a function is kept for the request, a value is checked now. */
    private static resolveSource;
    static resolve<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}>(opts: {
        scope: string;
        options: ISearchOptionsInput;
        entityClass: TClass<AbstractEntity>;
    }): ISearchResolvedOptions<RouteEnv, TExtra, Inject>;
}
```

Source: `packages/connectors/src/search/core/controllers/options.ts`
