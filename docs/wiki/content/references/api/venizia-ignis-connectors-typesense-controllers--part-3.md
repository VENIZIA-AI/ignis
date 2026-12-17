---
title: "@venizia/ignis-connectors/typesense/controllers (3 of 3)"
description: "Every export of @venizia/ignis-connectors/typesense/controllers, from the built declarations (generated)."
---

# `@venizia/ignis-connectors/typesense/controllers (3 of 3)`

> Generated from the built declarations by `vulcan atlas api gen` - do not edit.

Part 3 of 3 of [`@venizia/ignis-connectors/typesense/controllers`](/references/api/venizia-ignis-connectors-typesense-controllers).

## `SearchRawAccess`

*class*

`mode: 'raw'` and multi-search bypass the model's filter and hidden fields, so a search controller refuses both (400) unless `modes.raw` is `{ use: true }`.

```ts
export declare class SearchRawAccess {
    /** Reads `modes.raw`: only `{ use: true }` opens it. A scoped controller cannot open it, and the definition throws. */
    static resolve(opts: {
        scope: string;
        raw?: unknown;
        isScoped: boolean;
    }): boolean;
    /** Defence in depth: refuses (400) a `raw` search body when the controller did not opt in, even when the body schema was skipped (a subclass, a direct `search` call). */
    static assertSearchInput(opts: {
        input: TSearchInput;
        isAllowed: boolean;
    }): void;
    /** Refuses (400) a multi-search request when the controller did not opt in: its entries carry the engine's own parameters and name any collection. */
    static assertMultiSearch(opts: {
        isAllowed: boolean;
    }): void;
}
```

Source: `packages/connectors/src/search/core/controllers/raw-access.ts`

## `SearchResponse`

*class*

Runs the `response` transform of a search controller.

```ts
export declare class SearchResponse {
    /**
     * The trust boundary of `response`: the typed option erases the document type here. It holds a Zod schema to parse
     * with and a function to call, which `apply` checks again on what the function returns.
     */
    static is<RouteEnv extends Env = Env, Inject extends TInjectMap = {}>(value: unknown): value is ISearchLooseResponse<RouteEnv, Inject>;
    /**
     * The transformed hits, each document parsed against `response.document`. The transform may drop hits. It is the
     * server's code, so a transform that throws, returns no list, or returns a document the schema refuses answers 500.
     */
    static apply<RouteEnv extends Env = Env, Inject extends TInjectMap = {}>(opts: {
        response: ISearchLooseResponse<RouteEnv, Inject>;
        hits: Array<TSearchHit<object>>;
        found: number;
        context: TRouteContext<RouteEnv>;
        input: TTranslatableSearchInput;
        injected: TInjected<Inject>;
    }): Promise<Array<TSearchLooseHit>>;
}
```

Source: `packages/connectors/src/search/core/controllers/response.ts`

## `TRepositoryTuning`

*type*

The tuning knobs of the engine a repository's datasource binds with `$inferTuning`; `never` for a datasource that binds none, which closes `query.tuning`.

```ts
export type TRepositoryTuning<Repository extends TCrudRepositoryClass> = InstanceType<Repository> extends {
    dataSource: {
        $inferTuning?: infer Tuning;
    };
} ? unknown extends Tuning ? never : Tuning extends object ? Tuning : never : never;
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `TSearchExtra`

*type*

The keys `request.body.extend` adds to the body: none for an empty shape, so a function source's `input` is not intersected with an index signature.

```ts
export type TSearchExtra<Shape extends z.ZodRawShape> = {} extends Shape ? {} : z.infer<z.ZodObject<Shape>>;
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `TSearchField`

*type*

A field name of the search document.

```ts
export type TSearchField<Document> = keyof Document & string;
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `TSearchFriendlyMode`

*type*

A mode `modes.allow` can name: every mode but `raw`, which is its own toggle (`modes.raw`).

```ts
export type TSearchFriendlyMode = Exclude<TSearchMode, typeof SearchModes.RAW>;
```

Source: `packages/connectors/src/search/core/controllers/modes.ts`

## `TSearchHit`

*type*

One hit of a search response.

```ts
export type TSearchHit<Document extends object> = NonNullable<ISearchResult<Document>['hits']>[number];
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `TSearchLooseFunction`

*type*

A function `query.fixed` or `query.default`: its result is checked on every request, so it is `unknown` here.

```ts
export type TSearchLooseFunction<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> = (opts: ISearchSourceOptions<RouteEnv, TExtra, Inject>) => TValueOrPromise<unknown>;
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `TSearchLooseHit`

*type*

A hit whose document is not typed yet: the transform's output is parsed against `response.document` before it is trusted.

```ts
export type TSearchLooseHit = Omit<TSearchHit<object>, 'document'> & {
    document: unknown;
};
```

Source: `packages/connectors/src/search/core/controllers/response.ts`

## `TSearchLooseNormalize`

*type*

A `query.normalize`, with the text its mode carries.

```ts
export type TSearchLooseNormalize<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> = (opts: ISearchSourceOptions<RouteEnv, TExtra, Inject> & {
    text: string;
}) => TValueOrPromise<unknown>;
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `TSearchLooseSource`

*type*

A `query.fixed` or `query.default` as the controller keeps it: checked settings, or a function checked per request.

```ts
export type TSearchLooseSource<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> = ISearchLooseSettings | TSearchLooseFunction<RouteEnv, TExtra, Inject>;
```

Source: `packages/connectors/src/search/core/controllers/settings.ts`

## `TSearchScopeResolver`

*type*

A per-request search scope: the filter the caller is allowed to search within (a merchant, a
sharing rule). Return a `where`, `ScopeFilters.UNRESTRICTED` to apply none for this call, or
null/undefined when the caller's scope is unknown - which refuses the request. So does a value
that is not a usable `where`: not an object or an empty one, a key or an operand that is
`undefined`, an `and` / `or` that is not a list of usable ones, or an empty `and`.

```ts
export type TSearchScopeResolver<RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> = (opts: {
    context: TRouteContext<RouteEnv>;
    /** The validated request body: the search input, and the keys the controller's `request.body.extend` adds. */
    input: TSearchInput & TExtra;
    /** The instances of the classes `inject` declares. */
    injected: TInjected<Inject>;
}) => TValueOrPromise<TNullable<TWhere | typeof ScopeFilters.UNRESTRICTED>>;
```

Source: `packages/connectors/src/search/core/controllers/scope.ts`

## `TSearchSettingsSource`

*type*

A value, or a function of the request: its `input` is the validated, scoped, typed body, as `scope` reads it. TypeScript widens
a string literal a function returns inside a generic call: write `'off' as const`. Do not pass type arguments to `build`: they switch the inference off, and `injected` would be typed `{}`.

```ts
export type TSearchSettingsSource<Document extends object, Tuning extends object, RouteEnv extends Env = Env, TExtra extends object = {}, Inject extends TInjectMap = {}> = ISearchQuerySettings<Document, Tuning> | ((opts: {
    context: TRouteContext<RouteEnv>;
    input: TTranslatableSearchInput & TExtra;
    /** The instances of the classes `inject` declares. */
    injected: TInjected<Inject>;
}) => TValueOrPromise<ISearchQuerySettings<Document, Tuning>>);
```

Source: `packages/connectors/src/search/core/controllers/types.ts`

## `TSearchTuningInput`

*type*

`Tuning` for one query: a list-valued knob (`numTypos`, `infix`) is written as a record keyed by field name, so it cannot drift from `queryBy`.

```ts
export type TSearchTuningInput<Document, Tuning extends object> = {
    [Key in keyof Tuning]?: Tuning[Key] extends infer Value ? Value extends readonly (infer Item)[] ? Partial<Record<TSearchField<Document>, Item>> : Value : never;
};
```

Source: `packages/connectors/src/search/core/controllers/types.ts`
