---
title: Static Asset Component - Error Reference
description: Catalogued error codes, start-up refusals, key validation rules, and common runtime issues for StaticAssetComponent and its storage helpers.
difficulty: intermediate
---

# Error Reference

Every catalogued error code, start-up refusal, and name validation rule raised by `StaticAssetComponent` and its storage helpers.

## Catalogued errors

Clients branch on `normalized.code` (`messageCode`). Throw sites may override `message` to include the offending value.

| Code | HTTP | Cause | Client action |
|---|---|---|---|
| `core.static_asset.object_name_invalid` | `400` | `objectName`, policy `fileName`, or commit `destination` fails `isValidObjectKey()` / `isValidSegment()` | Fix the name; do not retry unchanged. |
| `core.static_asset.bucket_name_invalid` | `400` | Entry `bucket` fails `isValidBucketName()` | Fix `bucket` on the server entry. |
| `core.static_asset.file_empty` | `400` | Uploaded file buffer is 0 bytes | Verify the file has bytes before sending. |
| `core.static_asset.upload_too_large` | `413` | File exceeds `serverUpload.maxSize` (per-file `buffer.length`) or `directUpload.maxSize` (policy `size`) | Send a smaller file. |
| `core.static_asset.upload_too_many_files` | `422` | Policy request lists more files than `directUpload.maxFiles` | Request fewer policies per call. |
| `core.static_asset.upload_already_committed` | `409` | `commit` found an existing object at the destination | Read `{ object, link }` from `extra`, or request a new policy. |
| `core.static_asset.upload_metadata_invalid` | `400` | File `metadata` exceeds 1024 bytes of JSON, or client sent `metadata` with no `resolvers.metadata` configured | Reduce or omit `metadata`. |
| `core.static_asset.upload_not_validated` | `422` | `validation` is on and `commit` received a non-validated token (for example the policy's issued token) | Call `upload-validate`, then commit with its `commitToken`. |
| `core.static_asset.upload_changed` | `409` | Pinned pending object changed or vanished during `file.stream()` or `commit` copy | Re-validate or upload with a new policy. |
| `core.static_asset.upload_not_authorized` | `403` | `directUpload.authorize` returned `false` on `upload-policy`, `upload-validate`, or `upload-commit` | Do not retry. |
| `core.static_asset.invalid_commit_token` | `400` | Token is malformed, forged, in an old format, owned by another caller, or from another bucket/scope | Request a new policy. |
| `core.static_asset.expired_commit_token` | `400` | `expires.commit` has passed | Request a new policy and upload again. |
| `core.static_asset.object_key_out_of_scope` | `400` | `serverUpload.objectKey` or `resolvers.commit.destination` returned a key outside `keyPrefix` | Server-side fix: return keys under `keyPrefix`. |
| `core.storage.object_not_found` | `404` | Object missing, or key is outside `keyPrefix` (checked before storage call) | Treat as absent. |
| `core.storage.precondition_failed` | `412` | Direct helper read or copy with `ifMatch`, `versionId`, or `sourceVersionId` did not match | Re-read the object or abort. |
| `core.storage.folder_path_invalid` | `400` | `folderPath` is empty after trimming slashes or contains an invalid segment | Send valid folder segments or omit `folderPath`. |
| `core.storage.folder_depth_exceeded` | `400` | `folderPath` exceeds entry `maxFolderDepth` | Flatten folders or raise `maxFolderDepth`. |

Key behavior notes:

- `core.static_asset.*` lives on `StaticAssetErrors` (`@venizia/ignis/static-asset`); `core.storage.*` lives on `StorageErrors` (`@venizia/ignis-helpers`).
- `upload_already_committed` attaches `extra: { object: { key }, link }` of the existing object and writes no copy or MetaLink row.
- `upload_changed` applies only when a pin exists. A missing pending object on an `issued` token returns `404` `core.storage.object_not_found`.
- `precondition_failed` uses message `[getObjectStream] The object changed` or `[copyObject] The object changed` on `BunS3Helper`. `StaticAssetComponent` translates it into `409` `upload_changed`.
- `invalid_commit_token` returns the same `400` for forged, wrong-owner, wrong-bucket, and out-of-scope tokens before any storage call so callers cannot probe keys.
- Malformed JSON bodies, non-positive-integer `maxKeys`, and non-integer `sequence` return standard schema validation errors (`422`) with no static-asset code.

> [!NOTE]
> Request-layer codes come from the kernel and helpers rather than `StaticAssetErrors`: `core.request.body_too_large` (`413`, whole-body limit before parsing), `core.request.too_many_files` (`413`, `serverUpload.maxFiles` exceeded in `Multipart.read`), and `core.request.body_malformed` (`400`, unparseable form payload).

### The statuses of `upload-validate`

A valid token returns `200` even when `isValid` is `false` (issues travel in the body; `commitToken` is included only when `isValid` is `true`). With `validation` off, the route is not registered (`404`).

| HTTP | Code | Cause |
|---|---|---|
| `422` | - | Malformed request body |
| `401` | - | Unauthenticated per entry `auth` |
| `403` | `core.static_asset.upload_not_authorized` | `directUpload.authorize` returned `false` |
| `400` | `core.static_asset.invalid_commit_token` | Forged, wrong-owner, or wrong-scope token |
| `400` | `core.static_asset.expired_commit_token` | `expires.commit` passed |
| `404` | `core.storage.object_not_found` | Pending object does not exist |
| `409` | `core.static_asset.upload_changed` | Pending object changed or vanished while the handler read it |

### Uncatalogued `helper.upload()` errors

`BaseStorageHelper.upload()` validates every file before writing the first one. These errors pass no explicit `statusCode`, so `ApplicationError` defaults them to `400`:

| Message | Cause |
|---|---|
| `[upload] Bucket does not exist \| name: {bucket}` | `hasBucket()` returned `false` (the component never creates buckets) |
| `[upload] Invalid original file name` | Fails `isValidSegment()` when `serverUpload.objectKey` is unset (checked first by the controller), or `isValidOriginalName()` inside `helper.upload()` |
| `[upload] Invalid file size \| size: {size}` | File `size` is `undefined`, `null`, or negative |
| `[upload] Invalid normalized object name \| name: {name}` | Resolved key fails `isValidObjectKey()` |

## Start-up refusals

TypeScript catches most misconfigurations at compile time. The component re-checks them at startup and throws before registering any routes. Entry messages start with `[<controllerName>]`.

| Message | Cause | Fix |
|---|---|---|
| `[Toggle] A toggle must be { use: true } or { use: false } \| option: [{name}] {opt} \| ...` | A toggle is not a plain object with boolean `use` (status `500`) | Pass `{ use: false }` or `{ use: true, ... }`. |
| `helper must be a BunS3Helper or a DiskHelper \| storageType: {value}` | Helper lacks `storageType` or uses an unsupported value | Use `DiskHelper` or `BunS3Helper`, or set `storageType` to a `StorageTypes` value. |
| `directUpload needs a BunS3Helper \| a POST policy is an S3 feature, and this helper is {type}` | `directUpload` enabled with `DiskHelper` | Use `BunS3Helper` or set `directUpload: { use: false }`. |
| `directUpload needs keyPrefix \| the pending prefix stays out of what the routes serve only when the entry has a scope of its own` | `directUpload` enabled without `keyPrefix` | Add a `keyPrefix` disjoint from `pendingPrefix`. |
| `directUpload needs resolvers.owner \| a token is signed for one owner, and the commit refuses any other` | `directUpload.resolvers.owner` is not a function | Provide `resolvers: { owner }`. |
| `directUpload needs authorize or auth \| a route that hands out a write credential has no safe default for who may call it` | `directUpload` has no `authorize` and entry `auth` neither authenticates nor authorizes | Set `auth.authenticate`, `auth.authorize`, or `directUpload.authorize`. |
| `keyPrefix must be one or more valid key segments \| value: {value}` | Empty `keyPrefix` or segment fails `isValidSegment()` | Use valid segments such as `'tenant-a/'`. |
| `directUpload.pendingPrefix must be one or more valid key segments, each followed by a slash \| value: '{value}'` | Empty, missing trailing `/`, or invalid segment | Use a value such as `'pending/'`. |
| `directUpload.pendingPrefix and keyPrefix must not contain one another \| ...` | One prefix starts with the other | Choose disjoint prefixes such as `'pending/'` and `'orders/'`. |
| `directUpload.expires.commit is not a usable duration \| unit: {unit} \| value: {value}` | Zero, negative, or unknown duration unit | Pass a positive `IDuration`. |
| `[SizeMultipliers.requireBytes] [{name}] {opt} must be { value: a non-negative number, unit: ... }` | Plain `serverUpload.maxSize` or `directUpload.maxSize` is invalid | Pass a finite non-negative `ISize` with a `SizeUnits` unit. |
| `[StaticAssetLimit] [{name}] {opt} must be a positive integer \| value: {value}` | Plain `serverUpload.maxFiles` or `directUpload.maxFiles` is `< 1` or not a safe integer | Pass a positive integer. |
| `directUpload needs policyService and commitService \| ...` | `StaticAssetControllerFactory.build()` called directly with `directUpload` on and missing services | Pass both services, or register via `StaticAssetComponent`. |

## Limit resolver errors

When `maxSize` or `maxFiles` is a request resolver:

- A resolver that throws forwards its own error to the client; nothing is read or stored.
- A resolver that returns an invalid size or count (`< 1` or non-integer for `maxFiles`, or negative/non-finite/unknown unit for `maxSize`) raises a `500` error (scrubbed in production).
- Calling `StaticAssetUploadPolicyService.issuePolicies()` without `context` when `directUpload.maxSize` is a resolver throws `500` (`[StaticAssetLimit] directUpload.maxSize is a resolver and needs the request to read`).

## Name validation rules

`isValidSegment()` rejects (in order): non-string, empty or whitespace-only, `..`/`/`/`\`, leading `.`, shell metacharacters (``; | & $ ` < > { } [ ] ! #``), control characters / lone surrogates / line or paragraph separators / bidirectional overrides, and UTF-8 length over 255 bytes. `isValidBucketName()` runs `isValidSegment()` on `bucket.name`.

`isValidObjectKey()` additionally rejects trailing `/`, empty segments (`a//b`), `folderDepth = segments.length - 1` above `maxDepth` (default `2`), and normalized UTF-8 length over 1024 bytes.

When a naming hook is set (`serverUpload.objectKey`), `originalName` is checked as metadata by `isValidOriginalName()`: non-blank, at most 255 characters, and free of control, lone-surrogate, line/paragraph separators, and bidirectional characters (it does not reject `/` or `\`). Without a naming hook, the controller runs `isValidSegment()` on `originalName` first.

## Common runtime issues

| Symptom | Cause | Fix |
|---|---|---|
| No routes register and no error is thrown | `STATIC_ASSET_OPTIONS` was not bound or is `{}` (the default) | Bind options in `preConfigure()` or pass `{ options }` to `this.component(StaticAssetComponent, { options })`. |
| One route returns `404` | Its feature toggle is off or `routes.<key>` is `{ use: false }` | Enable the feature (`serverUpload`, `directUpload`, `directUpload.validation`, or `metaLink`) and verify `routes`. |
| Server upload returns `413` `core.request.body_too_large` | Body exceeded `maxFiles * (maxSize + 4 KiB) + 64 KiB`, default 5 MiB limit (when `serverUpload.maxSize` is unset), or `configs.server.maxRequestBodySize` | Set `serverUpload.maxSize`, raise `configs.server.maxRequestBodySize`, or switch large files to [direct upload](./direct-upload). |
| `BunS3Helper` fails to import or construct | Process is not running under Bun | Run under Bun (native `S3Client` comes from the `bun` module). |
| Browser POST to S3 fails behind internal endpoint | Policy signed against internal host | Set `endpoint.public` on `BunS3Helper`. |

## See also

- [Configuration reference](./api) - options, defaults, and routes
- [Security](./security) - auth, pins, and prefix isolation
- [Migration](./migration) - changed error codes and options
