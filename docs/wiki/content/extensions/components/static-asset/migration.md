---
title: Static Asset Component - Migration
description: Move a static-asset declaration from the old controller/extra shape to the flat entry with toggles - option map, behavior changes, full before-and-after, and find-and-replace checklist.
---

# Migration

Every static-asset entry is now a flat object, and every feature switch is a toggle (`{ use: false }` or `{ use: true, ...options }`). Old keys are not aliased and fail type-checking until moved.

Four changes require more than renaming options:

- **One bucket per entry.** `bucket` is required and removed from URLs. All four bucket routes are gone. Stored links containing `/buckets/<name>/` stop working (see [Links already stored](#links-already-stored)).
- **Direct upload requires `keyPrefix`.** Committed keys move under it (see [Direct upload entries](#direct-upload-entries)).
- **No `onCommit` and no disk spool.** Move validation checks into `validation` and post-commit work into the code calling `commit`.
- **Pinned validation flow.** The validation handler receives a pinned file, and `upload-validate` returns the `commitToken` that `commit` requires (see [The validation handler](#the-validation-handler)).

## Old to new

| Old | New |
|---|---|
| `controller.name` | `name` (optional; derived from the entry key, e.g. `staticAsset` -> `StaticAssetController`) |
| `controller.basePath` | `basePath` |
| `controller.isStrict` | Removed (routes are always strict: `/path` and `/path/` differ) |
| `controller.rawObjectPath` | `rawObjectPath` |
| `controller.bucket` | `bucket` (**required**) |
| No `controller.bucket` (bucket in URL) | Removed; declare one entry per bucket |
| `getBuckets`, `getBucketByName`, `createBucket`, `deleteBucket` routes | Removed; create buckets in storage or with `helper.createBucket()` |
| `controller.keyPrefix` | `keyPrefix` (required with `directUpload`) |
| `controller.routes.X: { enabled: false }` | `routes.X: { use: false }` |
| `controller.routes.X: { enabled: true }` or overrides | `routes.X: { use: true, ...overrides }` |
| `controller.directUpload` | `directUpload: { use: true, ... }` or `{ use: false }` |
| `directUpload.validation` | `directUpload.validation`: `{ use: false }` or `StaticAssetValidation.define(...)` |
| `directUpload.onCommit` | Removed; move checks into `validation` and post-commit work into the caller of `commit` |
| `storage: 'bun-s3'` or `'disk'` | Removed; read from `helper.storageType` |
| `StaticAssetStorageTypes` | `StorageTypes` from `@venizia/ignis-helpers` |
| `useMetaLink: true` and `metaLink` | `metaLink: { use: true, repository, createMetaLink? }` or `{ use: false }` |
| `metaLink.model` | Removed |
| `createMetaLink({ ..., query })` | `createMetaLink({ ..., labels })` |
| `TStaticAssetUploadQuery` | `TStaticAssetUploadLabels` (`folderPath` is no longer a label) |
| `extra.maxBytes` | `serverUpload.maxSize` (`ISize`, e.g. `{ value: 10, unit: SizeUnits.MEGABYTE }`) |
| `extra.maxFolderDepth` | `maxFolderDepth` (on the entry, not inside `serverUpload`) |
| `extra.parseMultipartBody.maxFiles` | `serverUpload.maxFiles` and `directUpload.maxFiles` |
| `extra.parseMultipartBody.storage` and `uploadDir` | Removed; multipart bodies parse into memory before any file is written |
| `extra.normalizeNameFn` and `resolveObjectName` | `serverUpload.objectKey`: receives `{ bucket, file, defaultKey }` |
| `TStaticAssetObjectNameResolver` | `TStaticAssetObjectKeyResolver` |
| `extra.normalizeLinkFn` | `link` |
| `extra` | Removed; all options are typed at the top level |
| `defineRoutesBefore` | `extend.before` |
| `defineExtraRoutes` | `extend.after` |
| `auth.publicRead: true` | `auth.publicRead: { use: true }` |
| `TStaticAssetExtraOptions`, `TStaticAssetBucketParams`, `TStaticAssetListQuery` | Removed |

### Behaviour that changed

| Old | New |
|---|---|
| A label in the query string returned `400` (`labels_in_query`) | Labels are read from the body only; query labels are ignored |
| Labels were validated manually in two places | One shared schema validates labels on both upload paths |
| `listObjects` parsed `maxKeys` manually (`max_keys_invalid`) | The route schema validates `maxKeys` (`422` on invalid input) |
| Upload handler checked `folderPath` (`core.static_asset.folder_*`) | The storage helper validates `folderPath` |
| Server upload default key was the lowercased file name | Default key is `<keyPrefix><folderPath>/<uuid>/<name>` |
| `serverUpload.maxBytes` also capped the whole body at `maxBytes` | `serverUpload.maxSize` bounds each file; body ceiling is `maxFiles * (maxSize + 4 KiB) + 64 KiB` |
| Serve routes copied `Content-Encoding`, `Cache-Control`, `ETag`, `Last-Modified` from storage metadata | Serve routes send `ETag` and `Last-Modified` from `getStat()` |
| `StaticAssetControllerFactory.resolveServedContentType` | `StaticAssetServe.resolveServedContentType` (same options and return value) |
| `directUpload.authorize` was always required | Optional when entry `auth` authenticates or authorizes |

Details for changed behavior:

- **Labels:** the shared schema parses `principalType`, `principalId`, `variant`, and `sequence`. A non-integer `sequence` returns `422` on both upload paths.
- **`maxKeys`:** invalid values return the standard schema validation error (`422`).
- **Folder path:** the storage helper throws `core.storage.folder_path_invalid` and `core.storage.folder_depth_exceeded`.
- **Default key:** uploading `report.pdf` twice no longer overwrites the first file. Clients that built URLs from file names must read `object.key` or `link` from the response. The generated UUID folder does not count against `maxFolderDepth`.
- **`maxSize`:** two 3 MB files pass when `maxSize` is 5 MB because the body limit scales with `maxFiles`.
- **`resolveServedContentType`:** `StaticAssetServe` is exported along with `applyValidators` for custom routes.
- **Serve routes:** `getObjectByName` and `downloadObjectByName` return `304` to `If-None-Match` and `If-Modified-Since` and set no `Cache-Control`.

See the [error reference](./errors#catalogued-errors) for the updated error codes.

### Unchanged, on purpose

`StaticAssetIngest.fromURL`, `rawObjectPath`, `extend.before`, `extend.after`, and `recreateMetaLink` keep their behavior. `commit`, `verify`, and `validate` keep their existing parameters while adding required `owner` (see [Resolvers replace `resolveOwner`](#resolvers-replace-resolveowner)); `validate` also returns `commitToken` when valid (see [The validation handler](#the-validation-handler)).

### New and not breaking

- `downloadObjectByName` honors `Range` headers, matching `getObjectByName`.
- `BunS3Helper` and `DiskHelper` declare `storageType`. It remains optional on `IStorageHelper` so custom helpers compile, but an entry refuses startup unless `helper.storageType` is `'disk'` or `'bun-s3'`.

## One declaration, before and after

```typescript
// Before
{
  assets: {
    auth: { authenticate: { strategies: ['jwt'] }, publicRead: true },
    controller: {
      name: 'AssetController',
      basePath: '/assets',
      isStrict: true,
      bucket: 'uploads',
      keyPrefix: 'tenant-a',
      routes: { getBuckets: { enabled: true }, deleteObject: { enabled: false } },
      directUpload: {
        authorize: ({ context }) => Boolean(context.get('currentUser')),
        secretKey,
        maxBytes: 100 * 1024 * 1024,
        expires: { upload: { unit: 'minute', value: 10 } },
        onCommit: scanForViruses,
      },
    },
    storage: StaticAssetStorageTypes.BUN_S3,
    helper: storageHelper,
    useMetaLink: true,
    metaLink: { model: BaseMetaLinkModel, repository: metaLinkRepository },
    extra: {
      maxBytes: 10 * 1024 * 1024,
      maxFolderDepth: 3,
      parseMultipartBody: { storage: 'disk', uploadDir: './spool', maxFiles: 5 },
      normalizeLinkFn: ({ object }) => `https://cdn.example.com/${object.key}`,
    },
    resolveObjectName: ({ defaultKey }) => defaultKey,
    defineExtraRoutes: addHealthRoute,
  },
}
```

```ts
// After
import { z } from '@hono/zod-openapi';
import { Authentication } from '@venizia/ignis';
import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers';
import type { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import { StaticAssetValidation } from '@venizia/ignis/static-asset';
import type {
  BaseMetaLinkRepository,
  TStaticAssetComponentOptions,
  TStaticAssetDefineExtraRoutes,
} from '@venizia/ignis/static-asset';

export const buildMigratedOptions = (opts: {
  storageHelper: BunS3Helper;
  metaLinkRepository: BaseMetaLinkRepository;
  secretKey: string;
  addHealthRoute: TStaticAssetDefineExtraRoutes;
  scanForViruses: (scanOpts: { stream: ReadableStream<Uint8Array> }) => Promise<string[]>;
}): TStaticAssetComponentOptions => {
  return {
    assets: {
      name: 'AssetController',
      basePath: '/assets',
      bucket: 'uploads',
      keyPrefix: 'tenant-a/',
      helper: opts.storageHelper,
      link: ({ object }) => {
        const encoded = object.key.split('/').map(encodeURIComponent).join('/');
        return `https://cdn.example.com/${encoded}`;
      },
      auth: {
        authenticate: { strategies: [Authentication.STRATEGY_JWT] },
        publicRead: { use: true },
      },
      routes: { deleteObject: { use: false } },
      maxFolderDepth: 3,
      serverUpload: {
        use: true,
        maxSize: { value: 10, unit: SizeUnits.MEGABYTE },
        maxFiles: 5,
      },
      directUpload: {
        use: true,
        secretKey: opts.secretKey,
        maxSize: { value: 100, unit: SizeUnits.MEGABYTE },
        resolvers: {
          owner: ({ context }) => {
            return String(context.get(Authentication.CURRENT_USER).userId);
          },
        },
        expires: { upload: { unit: DurationUnits.MINUTE, value: 10 } },
        // onCommit is gone: move file checks into validation.
        validation: StaticAssetValidation.define({
          issueSchema: z.object({ message: z.string() }),
          handler: async ({ file }) => {
            const stream = await file.stream();
            const problems = await opts.scanForViruses({ stream });

            return {
              isValid: problems.length === 0,
              issues: problems.map((message) => {
                return { message };
              }),
            };
          },
        }),
      },
      metaLink: { use: true, repository: opts.metaLinkRepository },
      extend: { after: opts.addHealthRoute },
    },
  };
};
```

Additional changes in the example above:

- `getBuckets` is removed with all bucket routes.
- `directUpload.authorize` is omitted because `auth` authenticates every route.
- `resolveObjectName: ({ defaultKey }) => defaultKey` was a no-op, so `objectKey` is omitted.
- `storage` is omitted because `BunS3Helper` declares `storageType: 'bun-s3'`.
- Disk spooling (`parseMultipartBody.storage` / `uploadDir`) is removed; `serverUpload.maxSize` bounds memory usage.
- `keyPrefix` adds a trailing slash (the component normalizes both spellings).

## Direct upload entries

`keyPrefix` is now required with `directUpload` to isolate pending files from served routes. Adding `keyPrefix` to an entry that had none has two effects:

- **Committed keys move under the prefix.** Existing objects at the bucket root (`<generated>/<name>`) sit outside the new scope and return `404`. Move existing objects under the prefix and update their MetaLink rows, or serve legacy keys through a separate unprefixed entry on the same bucket.
- **Pre-upgrade commit tokens fail.** Older tokens reference pending keys outside the new scope, so `commit` rejects them. Users must upload again.

Entries that already had a `keyPrefix` keep their existing keys. Ensure `pendingPrefix` (default `pending/`) and `keyPrefix` do not start with one another, or startup fails (see [The pending prefix](./security#the-pending-prefix)).

## Resolvers replace `resolveOwner`

`directUpload.resolveOwner` moved to `directUpload.resolvers.owner` and is required.

```typescript
// Before
directUpload: {
  use: true,
  resolveOwner: ({ context }) => userIdOf(context),
  // ...
},
```

```ts
import { Authentication } from '@venizia/ignis';
import { SizeUnits } from '@venizia/ignis-helpers';
import type { TStaticAssetDirectUploadOptions } from '@venizia/ignis/static-asset';

export const buildDirectUpload = (opts: {
  secretKey: string;
}): { use: true } & TStaticAssetDirectUploadOptions => {
  return {
    use: true,
    secretKey: opts.secretKey,
    maxSize: { value: 100, unit: SizeUnits.MEGABYTE },
    validation: { use: false },
    resolvers: {
      owner: ({ context }) => {
        return String(context.get(Authentication.CURRENT_USER).userId);
      },
    },
  };
};
```

Related changes:

- Policy and commit services require `owner`. `verify()` is async and returns `{ bucket, object, owner, metadata }`. `commit()` also returns `owner` and `metadata`.
- The validation handler receives `{ file, owner, metadata }`.
- `commit` refuses a destination that already holds an object (`409` `core.static_asset.upload_already_committed`), and `upload-policy` refuses a `fileName` that is not one valid key segment (`400` `core.static_asset.object_name_invalid`).
- Pre-upgrade tokens fail with `400` `core.static_asset.invalid_commit_token`. Users must upload again.

## The validation handler

The handler receives `{ file, owner, metadata }` instead of `{ bucket, object, owner, helper }`. `file` is a `StaticAssetPinnedFile` with `key`, `size`, and `stream({ range? })` (see [Validation](./direct-upload#validation)).

```typescript
// Before
handler: async ({ bucket, object, owner, helper }) => {
  const fileStream = await helper.getObject({ bucket, object });
  const issues = await checkWorkbook({ fileStream, owner });

  return { isValid: issues.length === 0, issues };
},
```

```ts
import { z } from '@hono/zod-openapi';
import { StaticAssetValidation } from '@venizia/ignis/static-asset';

export const buildWorkbookValidation = (opts: {
  checkWorkbook: (checkOpts: {
    stream: ReadableStream<Uint8Array>;
    owner: string;
  }) => Promise<string[]>;
}) => {
  return StaticAssetValidation.define({
    issueSchema: z.string(),
    // After
    handler: async ({ file, owner }) => {
      const stream = await file.stream();
      const issues = await opts.checkWorkbook({ stream, owner });

      return { isValid: issues.length === 0, issues };
    },
  });
};
```

`file.stream()` returns a Web `ReadableStream`, whereas `helper.getObject()` returned a Node `Readable`. Convert with `Readable.fromWeb()` if your parser requires a Node stream.

`upload-validate` now returns `{ isValid, issues, commitToken? }`, and `upload-commit` accepts only that validated token when `validation` is enabled:

| Step | Before | Now |
|---|---|---|
| `upload-validate` response | `{ isValid, issues }` | `{ isValid, issues, commitToken? }` (`commitToken` present only when `isValid` is `true`) |
| `upload-commit` body | Policy `commitToken` | `commitToken` returned by `upload-validate` |
| `commit` with policy token | Re-ran validation handler | `422` `core.static_asset.upload_not_validated` |
| File modified after validate | Copied modified file | `409` `core.static_asset.upload_changed` (nothing copied) |

Update all clients posting to `upload-commit` to send the token returned by `upload-validate`. Entries with `validation: { use: false }` are unchanged. Tokens issued before the upgrade fail with `400` `core.static_asset.invalid_commit_token`.

## Links already stored

Object routes are now `/objects/{objectName}` and `/download/{objectName}`. MetaLink rows written before the upgrade store the old `/buckets/{bucketName}/objects/...` link format:

- Without `createMetaLink`: call `PUT /meta-links/{objectName}` to rewrite `link` on every row for that object.
- With `createMetaLink`: the hook owns `link`, so update the `link` column with your own SQL migration.
- Clients building URLs manually must drop `/buckets/{bucketName}`.

## Services built by hand

Most apps inject the services bound by `StaticAssetComponent`. If you instantiate them directly, update their constructor options:

### StaticAssetUploadPolicyService

| Option | Shape |
|---|---|
| Constructor options | `{ scope, helper, bucket, keyPrefix, directUpload }` |
| `directUpload` | `{ maxSize, expires?, secretKey, pendingPrefix? }` |

`issuePolicies()` requires `owner`, and requires `context` when `maxSize` is a request resolver.

### StaticAssetUploadCommitService

| Option | Shape |
|---|---|
| Constructor options | `{ scope, helper, bucket, keyPrefix, objectKeyMaxDepth, directUpload, storage, metaLink?, link }` |
| `directUpload` | `{ secretKey, pendingPrefix?, resolvers, validation? }` |

`keyPrefix` is a `string` on both services. `StaticAssetControllerFactory.build({ key, entry, policyService?, commitService? })` resolves the raw entry itself.

## A limit that follows the request

`maxSize` and `maxFiles` accept a static `ISize` or number, a `Promise` of one, or a resolver `({ context }) => ...` called once per request (before body parsing when `serverUpload.maxSize` is set, otherwise in the handler). If a resolver throws, its error reaches the client and nothing is read or stored. Exceeding `directUpload.maxFiles` returns `422` `core.static_asset.upload_too_many_files`. See [Server upload](./server-upload#a-limit-that-follows-the-request).

## Find and replace

Review each match manually because several keys move across nested objects:

| Search | Replace with |
|---|---|
| `controller: {` | Lift keys onto the top-level entry |
| `{ enabled: false }` | `{ use: false }` |
| `{ enabled: true }` | `{ use: true }` |
| `useMetaLink: true,` | Delete line; add `use: true` inside `metaLink` |
| `storage: StaticAssetStorageTypes.` | Delete line |
| `extra: {` | Split into `serverUpload`, `maxFolderDepth`, and `link` |
| `resolveObjectName` / `normalizeNameFn` | `serverUpload.objectKey` |
| `normalizeLinkFn` (on an entry) | `link` |
| `defineRoutesBefore` | `extend.before` |
| `defineExtraRoutes` | `extend.after` |
| `publicRead: true` | `publicRead: { use: true }` |
| `onCommit` | Delete; move check into `validation.handler` |
| `handler: async ({ bucket, object, helper })` | `handler: async ({ file, owner })` and read via `await file.stream()` |
| `model: BaseMetaLinkModel` (in `metaLink`) | Delete line |
| `query` (in `createMetaLink`) | `labels` |
| `StaticAssetStorageTypes` | `StorageTypes` |

Add required toggles (`serverUpload`, `directUpload`, `metaLink`, and `directUpload.validation` when `directUpload` is on) to every entry using `{ use: false }` where disabled.

## Earlier renames

Earlier releases renamed `StaticAssetComponentBindingKeys` to `StaticAssetBindingKeys`, `AssetControllerFactory.defineAssetController` to `StaticAssetControllerFactory.build`, and `@app/static-asset-component/...` keys to `@app/static-asset/...`. See the [changelog](/changelogs/) for the full list.

## See also

- [Configuration reference](./api) - complete entry options and routes
- [Error reference](./errors) - catalogued codes and start-up refusals
- [Security](./security) - auth defaults, pins, and prefix rules
