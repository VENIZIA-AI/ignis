---
title: Static Asset Component - Configuration Reference
description: Complete option tables, route table, binding keys, services, served content headers, URL ingestion, and MetaLink schema for StaticAssetComponent.
difficulty: intermediate
---

# Static Asset Component Reference

Options, defaults, routes, binding keys, services, and schemas for `StaticAssetComponent`. For walkthroughs, see [Getting started](./getting-started), [Server upload](./server-upload), and [Direct upload](./direct-upload).

## Quick reference

| Item | Value |
|---|---|
| Component class | `StaticAssetComponent` (`@venizia/ignis/static-asset`, not on the root barrel) |
| Storage helpers | `DiskHelper` (`@venizia/ignis-helpers`), `BunS3Helper` (`@venizia/ignis-helpers/bun-s3`) |
| Runtime | Bun (`BunS3Helper` imports Bun's native `S3Client`) |
| Optional tracking | MetaLink (PostgreSQL table via `BaseMetaLinkModel` / `BaseMetaLinkRepository`) |

Everything else on this page is exported from `@venizia/ignis/static-asset`, except `StorageErrors` and `StorageTypes` (`@venizia/ignis-helpers`).

### Toggles

Feature switches use `TToggle<Options>` (`{ use: false } | ({ use: true } & Options)`), defined in `@venizia/ignis-helpers/core` and re-exported by `@venizia/ignis/static-asset`.

- Required toggles: `serverUpload`, `directUpload`, `metaLink`, and `directUpload.validation` (when `directUpload` is on).
- Optional toggles: `routes.<key>`, `auth.publicRead` (default `{ use: false }`).
- Invalid toggle values (anything other than a plain object with boolean `use`) throw status `500` at startup.

## Entry options

`TStaticAssetComponentOptions<Schema>` maps entry keys to `TStaticAssetEntry<Schema>`. Each entry builds one REST controller.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `basePath` | `string` | required | Mount path. A missing leading `/` is added. |
| `bucket` | `string \| (() => TValueOrPromise<string>)` | required | Single bucket for all routes (never appears in URLs). Function form runs per request. Component never creates the bucket. |
| `helper` | `BunS3Helper \| DiskHelper` | required | Storage helper (`helper.storageType` must be `'bun-s3'` or `'disk'`). `directUpload` requires `BunS3Helper`. |
| `serverUpload` | `TToggle<TStaticAssetServerUploadOptions>` | required | Enables `POST /objects` multipart upload through the app. |
| `directUpload` | `TToggle<TStaticAssetDirectUploadOptions>` | required | Enables S3 POST-policy direct upload. Requires `BunS3Helper` and `keyPrefix`. |
| `metaLink` | `TToggle<TMetaLinkConfig<Schema>>` | required | Persists a MetaLink row per uploaded/committed object and deletes rows on object deletion. |
| `name` | `string` | Derived from entry key | Controller class name (`staticAsset` and `static-asset` become `StaticAssetController`; names ending in `Controller` stay unchanged). |
| `keyPrefix` | `string` | Unscoped (required with `directUpload`) | Bucket prefix this entry owns. See [`keyPrefix`](#keyprefix). |
| `rawObjectPath` | `boolean` | `false` | `false`: `/objects/photos%2F2024%2Ff.jpg`. `true`: `/objects/photos/2024/f.jpg` (`{objectName}{.+}`). Percent-encoded paths keep working. Paths are strict (`/path` and `/path/` differ). |
| `maxFolderDepth` | `number` | `2` | Folders allowed below `keyPrefix` across all routes (reads, uploads, deletes). |
| `link` | `({ bucket, object }) => string` | Controller's object route | URL stored and returned for objects. |
| `auth` | `TStaticAssetAuth` | None (all routes open) | Entry-wide authentication, authorization, and `publicRead`. |
| `routes` | `TStaticAssetRoutes` | All feature-enabled routes on | Disable or override built-in routes. |
| `extend` | `{ before?, after? }` | None | Register custom routes before or after built-in routes. |

Startup refuses invalid combinations (see [Start-up refusals](./errors#start-up-refusals)).

### `auth`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `authenticate` | `{ strategies?, mode? } \| { skip: true }` | None | Authentication for every built-in route. |
| `authorize` | `IAuthorizationSpec \| IAuthorizationSpec[] \| { skip: true }` | None | Authorization for every built-in route. |
| `publicRead` | `TToggle` | `{ use: false }` | `{ use: true }` leaves `getObjectByName` and `downloadObjectByName` unauthenticated. `listObjects` stays guarded. |

A route's own `authenticate` or `authorize` in `routes.<key>` replaces the entry setting for that route. See [Security](./security#authentication-and-authorization).

### `routes` overrides

Record keyed by [route key](#routes) (`StaticAssetRouteKeys`). Each value is `{ use: false }` (route not registered) or `{ use: true, ...overrides }`. Omitted keys are enabled when their feature is on; a toggle cannot enable a route whose feature is off. Overrides accept Hono route-config fields except `method`, `request`, and `responses`, plus `authenticate` and `authorize`.

### `serverUpload`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `maxSize` | `TStaticAssetLimit<ISize>` | App body limit (5 MiB) | Per-file size limit (`413` `core.static_asset.upload_too_large` on overflow). Also installs a route body limit of `maxFiles * (maxSize + 4 KiB) + 64 KiB` after custom `routes.upload.middleware` and before body parsing. |
| `maxFiles` | `TStaticAssetLimit<number>` | `20` | Maximum file parts per request (`413` `core.request.too_many_files` on overflow). |
| `objectKey` | `({ bucket, file, defaultKey }) => string` | `<keyPrefix><folder>/<uuid>/<name>` | Custom stored key hook. Under `keyPrefix`, returning a key outside scope fails with `400` `core.static_asset.object_key_out_of_scope`. |

`serverUpload.maxSize` and `maxFiles` accept a static value, a `Promise`, or a resolver `({ context }) => ...` run once per request (`context` exposes `req` and `get(key)`). Raise `configs.server.maxRequestBodySize` above your route ceiling so Bun's server limit does not reject large bodies first.

### `directUpload`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `secretKey` | `string` | required | HMAC-SHA256 key signing commit tokens. |
| `maxSize` | `TStaticAssetLimit<ISize>` | required | `content-length-range` ceiling of each POST policy. |
| `validation` | `TToggle<IStaticAssetValidation>` | required | `{ use: false }` or `StaticAssetValidation.define({ issueSchema, handler })`. |
| `resolvers` | `TStaticAssetDirectUploadResolvers` | required | `{ owner, metadata?, commit?: { destination? } }`. `owner({ context })` is required; `metadata({ context, file })` signs per-file metadata (max 1 KiB JSON); `commit.destination({ owner, metadata, file, defaultKey })` picks the final key. |
| `authorize` | `({ context }) => TValueOrPromise<boolean>` | Entry `auth` (required if `auth` has neither authenticate nor authorize) | Runs on `upload-policy`, `upload-validate`, and `upload-commit` (`403` on `false`). |
| `maxFiles` | `TStaticAssetLimit<number>` | `20` | Maximum files per `upload-policy` request (`422` `core.static_asset.upload_too_many_files`). |
| `pendingPrefix` | `string` | `'pending/'` | Pending upload prefix. Must end with `/` and be disjoint from `keyPrefix`. See [The pending prefix](./security#the-pending-prefix). |
| `expires.upload` | `IDuration` | 15 minutes | POST policy lifetime. |
| `expires.commit` | `IDuration` | `expires.upload` | Commit token lifetime. |

### `metaLink`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `repository` | `TValueOrAsyncResolver<IMetaLinkRepository>` | required (when `use: true`) | Repository implementing `create`, `updateBy`, `updateById`, and `deleteBy` (any `DefaultCRUDRepository` over a MetaLink-compatible table satisfies it). |
| `createMetaLink` | `({ uploadResult, fileStat, labels }) => TValueOrPromise<{ count, data }>` | Default insert of standard columns | Overrides MetaLink row creation. |

### `extend`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `before` | `({ controller, helper, basePath }) => void` | None | Registers custom routes before built-in routes (wins over `rawObjectPath` catch-all). |
| `after` | `({ controller, helper, basePath }) => void` | None | Registers custom routes after built-in routes (built-in routes win path collisions). |

```ts
import { z } from '@hono/zod-openapi';
import { OpenAPIResponse } from '@venizia/ignis';
import { HTTP } from '@venizia/ignis-helpers/common';
import type { TStaticAssetEntry } from '@venizia/ignis/static-asset';

export const extend: TStaticAssetEntry['extend'] = {
  after: ({ controller, helper }) => {
    controller.defineRoute({
      configs: {
        method: HTTP.Methods.GET,
        path: '/health',
        responses: OpenAPIResponse.json({
          schema: z.object({ isReady: z.boolean() }),
        }),
      },
      handler: async (context) => {
        const isReady = await helper.hasBucket({ bucket: { name: 'assets' } });

        return context.json({ isReady }, HTTP.ResultCodes.RS_2.Ok);
      },
    });
  },
};
```

### `keyPrefix`

Scopes an entry to one folder of a shared bucket (required with `directUpload`). Normalized to no leading slash and one trailing slash (`'tenant-a'`, `'/tenant-a'`, and `'tenant-a/'` all become `'tenant-a/'`). Every segment must pass `isValidSegment()`.

| Route | Behavior for keys outside `keyPrefix` |
|---|---|
| `getObjectByName`, `downloadObjectByName`, `deleteObject`, `recreateMetaLink` | `404` `core.storage.object_not_found` before any storage call (after the `400` key format check) |
| `listObjects` | Wider caller `prefix` narrows to `keyPrefix`; disjoint `prefix` returns `[]` without calling storage |
| `upload` | `serverUpload.objectKey` returning an out-of-scope key fails with `400` `core.static_asset.object_key_out_of_scope` |
| `uploadPolicy`, `uploadValidate`, `uploadCommit` | Pending keys land under `<pendingPrefix><keyPrefix><uuid>/<fileName>`; token bucket and prefix are verified on every call |

`maxFolderDepth` counts folders below `keyPrefix`; internal validation adds prefix depth plus `1` for the generated UUID folder.

## Routes

All built-in routes mount under `basePath`. A route registers only when its feature is on and its `routes` toggle is not `{ use: false }`.

| Route key | Method | Path | Registered when | Auth |
|---|---|---|---|---|
| `upload` | `POST` | `/objects` | `serverUpload` on | Entry `auth` |
| `listObjects` | `GET` | `/objects` | Always | Entry `auth` (never `publicRead`) |
| `getObjectByName` | `GET` | `/objects/{objectName}` | Always | Entry `auth`; open with `publicRead` |
| `downloadObjectByName` | `GET` | `/download/{objectName}` | Always | Entry `auth`; open with `publicRead` |
| `deleteObject` | `DELETE` | `/objects/{objectName}` | Always | Entry `auth` |
| `recreateMetaLink` | `PUT` | `/meta-links/{objectName}` | `metaLink` on | Entry `auth` |
| `uploadPolicy` | `POST` | `/upload-policy` | `directUpload` on | Entry `auth`, then `directUpload.authorize` |
| `uploadValidate` | `POST` | `/upload-validate` | `directUpload.validation` on | Entry `auth`, then `directUpload.authorize` |
| `uploadCommit` | `POST` | `/upload-commit` | `directUpload` on | Entry `auth`, then `directUpload.authorize` |

- `getObjectByName` and `downloadObjectByName` both honor single byte `Range` headers (`206 Partial Content`; malformed or unsatisfiable ranges serve the full `200`).
- Hono percent-decodes `{objectName}` once; the controller never runs a second `decodeURIComponent()`.
- `listObjects` accepts query parameters `prefix`, `recursive` (`'true'`), and `maxKeys` (positive integer).
- `upload` accepts `multipart/form-data` with `files` plus optional `folderPath` and label fields (`principalType`, `principalId`, `variant`, `sequence`).

## Binding keys and services

| Key | Value | Resolves to |
|---|---|---|
| `StaticAssetBindingKeys.STATIC_ASSET_OPTIONS` | `'@app/static-asset/options'` | Options map (defaults to `{}` which registers zero controllers). Passing `{ options }` to `this.component(StaticAssetComponent, { options })` takes precedence. |
| `StaticAssetBindingKeys.policyService({ name })` | `'@app/static-asset/policy-service/<name>'` | `StaticAssetUploadPolicyService` (bound when `directUpload` is on; `name` is the entry key). |
| `StaticAssetBindingKeys.commitService({ name })` | `'@app/static-asset/commit-service/<name>'` | `StaticAssetUploadCommitService` (bound when `directUpload` is on; `name` is the entry key). |

The component binds these service instances and passes the same instances to the generated controller.

### `StaticAssetUploadPolicyService`

| Method | Signature | Behavior |
|---|---|---|
| `issuePolicies` | `issuePolicies({ files, owner, context? })` | Validates `size <= maxSize`, `isValidSegment(fileName)`, and `metadata <= 1024` UTF-8 bytes; signs one S3 POST policy and `issued` commit token per file. Does not run `authorize`. `context` is required when `maxSize` is a resolver. |

### `StaticAssetUploadCommitService`

| Method | Signature | Returns |
|---|---|---|
| `verify` | `verify({ token, owner })` | `{ bucket, object, owner, metadata }` (no storage call) |
| `validate` | `validate({ token, owner })` | `{ isValid, issues, commitToken? }` (`commitToken` has stage `'validated'` + pin when `isValid` is `true`) |
| `commit` | `commit({ token, owner, labels?, destination? })` | `{ bucket, object, owner, metadata, link, metaLink? }` (`destination` overrides `resolvers.commit.destination`; copies conditionally, removes pending object, writes MetaLink row) |

### Validation and `StaticAssetPinnedFile`

`StaticAssetValidation.define({ issueSchema, handler })` infers the issue type and returns `{ use: true, issueSchema, handler }`. `handler` receives `{ file, owner, metadata }`:

- `StaticAssetPinnedFile` exposes `key`, `size`, and `stream({ range? })` (returns a pinned Web `ReadableStream<Uint8Array>`, throwing `409` `core.static_asset.upload_changed` if the object changed or disappeared).
- Static helpers: `StaticAssetPinnedFile.pinOf({ stat, scope })` and `StaticAssetPinnedFile.conditionOf({ pin })`.
- `StaticAssetTokenStages` defines `ISSUED = 'issued'` and `VALIDATED = 'validated'`.

## Storage helpers

Entries read `helper.storageType` (`StorageTypes.DISK = 'disk'` or `StorageTypes.BUN_S3 = 'bun-s3'`) and record it in MetaLink rows. Point `BunS3Helper` at MinIO or other S3-compatible stores with `virtualHostedStyle: false` (default).

| Helper | Required options | Optional options (with defaults) |
|---|---|---|
| `DiskHelper` | `basePath` (created via `mkdirSync` if missing) | `scope` (`'DiskHelper'`), `identifier` (`'DiskHelper'`) |
| `BunS3Helper` | `accessKey`, `secretKey`, `endpoint: { default, public? }` (`public` defaults to `endpoint.default`) | `region` (`'us-east-1'`), `sessionToken`, `virtualHostedStyle` (`false`), `partSize`, `queueSize`, `retry`, `scope` (`'BunS3Helper'`), `identifier` (`'BunS3Helper'`) |

`DiskHelper` does not support presigned URLs, POST policies, object tagging, server-side copy, or conditional reads (`ifMatch` / `versionId`). See the [Storage Helper API reference](/extensions/helpers/storage/api) for the full `IStorageHelper` method and type reference.

## Served content type

```ts
StaticAssetServe.resolveServedContentType(opts: {
  helper: IStorageHelper;
  object: IObjectRef;
}): { contentType: string; isRenderable: boolean };
```

`StaticAssetServe.resolveServedContentType()` derives the MIME type from `object.key` via `helper.getMIMEType()` and checks `StaticAssetContentTypes.RENDERABLE`:

- **In allow-list:** returns `{ contentType, isRenderable: true }` and streams inline (`image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`, `image/bmp`, `image/x-icon`, `video/mp4`, `video/webm`, `audio/mpeg`, `audio/wav`, `audio/ogg`, `application/pdf`, `text/plain`, `text/csv`). `image/svg+xml` is excluded.
- **Not in allow-list:** returns `{ contentType: 'application/octet-stream', isRenderable: false }` and forces `Content-Disposition: attachment`.

Every streamed response sets `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox`, `Accept-Ranges: bytes`, `Content-Type`, `Content-Length`, and (for `206`) `Content-Range`. No storage metadata headers or `Cache-Control` are copied.

`StaticAssetServe.applyValidators({ ctx, stat }): boolean` sets quoted `ETag` and `Last-Modified` from `stat` and returns `true` when `If-None-Match` (weak comparison, `*` matches any) or `If-Modified-Since` (whole-second precision, checked only when `If-None-Match` is absent) matches, allowing a `304 Not Modified` without reading the object body.

## `StaticAssetIngest`

`StaticAssetIngest.fromURL(opts)` fetches a remote URL through a guarded `NativeFetcher` (`URLGuard`), streams it to `helper.writeStream()` (streaming on `BunS3Helper`, buffered on `DiskHelper`), and returns `{ upload, stat }`. It writes no MetaLink row.

| Option | Type | Default | Meaning |
|---|---|---|---|
| `helper` | `IStorageHelper` | required | Target storage helper. |
| `url` | `string` | required | Remote URL to fetch. |
| `bucket` | `IBucketRef` | required | Target bucket. |
| `normalizeLinkFn` | `({ bucket, object }) => string` | required | Returns the object URL; an empty return throws. |
| `resolveKey` | `({ url, contentType }) => string` | Last non-empty URL path segment (lowercased, spaces to `_`, or `'object'`) | Decides the stored key. |
| `folderPath` | `string` | `undefined` | Prefixed onto the derived key; ignored when `resolveKey` is set. |
| `policy` | `IURLSafetyPolicy` | HTTPS only, no private IPs, max 3 redirects, 10 s timeout, 10 MiB max size | Passed to `NativeFetcher` `guard`; `maxSize` enforces both `content-length` and streaming body caps (`413` `core.url_safety.body_too_large`). |
| `maxFolderDepth` | `number` | `2` | Folder depth limit for the stored key. |

> [!WARNING]
> Without `resolveKey`, the stored key comes from the remote URL's last path segment. Always pass `resolveKey` when ingesting untrusted URLs.

## MetaLink SQL schema and lifecycle

`BaseMetaLinkModel` defines PostgreSQL table `MetaLink` with `@model({ migration: { use: false } })`. Create the table yourself (or export `BaseMetaLinkModel.schema` in your Drizzle schema file).

| Column | Type | Nullable | Default | Meaning |
|---|---|---|---|---|
| `id` | `TEXT` | No | - | Primary key |
| `created_at` | `TIMESTAMPTZ` | No | `NOW()` | Creation timestamp |
| `modified_at` | `TIMESTAMPTZ` | No | `NOW()` | Update timestamp |
| `bucket_name` | `TEXT` | No | - | Bucket name |
| `object_name` | `TEXT` | No | - | Object key |
| `link` | `TEXT` | No | - | Access URL |
| `mimetype` | `TEXT` | No | - | MIME type |
| `size` | `INTEGER` | No | - | Size in bytes |
| `etag` | `TEXT` | Yes | - | Storage ETag |
| `metadata` | `JSONB` | Yes | - | Object metadata (direct-upload token metadata is stored under key `'app'`) |
| `storage_type` | `TEXT` | No | - | `'disk'` or `'bun-s3'` |
| `is_synced` | `BOOLEAN` | No | `false` | Set `true` on upload, commit, and sync |
| `variant` | `TEXT` | Yes | - | Optional caller variant tag |
| `sequence` | `INTEGER` | No | `0` | Display order within one principal |
| `principal_type` | `TEXT` | Yes | - | Optional principal type |
| `principal_id` | `TEXT` | Yes | - | Optional principal ID (stored as text) |

**Indexes:** `bucket_name`, `object_name`, `storage_type`, `is_synced`, and `(principal_type, principal_id, sequence)`. Rows per `(bucket_name, object_name)` are deliberately non-unique.

### MetaLink lifecycle

- **Upload and commit:** creates one row per stored object from `helper.getStat()`. Labels (`principalType`, `principalId`, `variant`, `sequence`) come from form fields (`upload`) or JSON body (`upload-commit`), never query strings. If inserting the row throws, the HTTP response still returns `200` with `metaLink: { error: 'META_LINK_CREATE_FAILED' }` (never raw database text) and logs the real error.
- **Delete (`DELETE /objects/{objectName}`):** deletes from storage first (idempotent if already absent), then awaits `repository.deleteBy({ where: { bucketName, objectName } })`.
- **Sync (`PUT /meta-links/{objectName}`):** see [Sync a MetaLink record](./usage#sync-a-metalink-record).

> [!WARNING]
> `PUT /meta-links/{objectName}` is not atomic: two concurrent calls on an object with no row can both create a row, and without `createMetaLink`, concurrent updates to `metadata` between `updateBy` and `updateById` can be overwritten by the merge.

## See also

- [Security](./security) - auth defaults, pins, and prefix isolation
- [Error reference](./errors) - catalogued codes and start-up refusals
- [Migration](./migration) - upgrading from the legacy configuration shape
