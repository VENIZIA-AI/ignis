---
title: Storage Reference
description: Reference for BaseStorageHelper, BunS3Helper, DiskHelper, MemoryStorageHelper, validation rules, presigning, tagging, and storage errors.
difficulty: intermediate
---

# Storage Reference

Reference for `BaseStorageHelper`, `BunS3Helper`, `DiskHelper`, `MemoryStorageHelper`, and storage types, constants, and errors. For a quick start and common tasks, see [Storage](./).

All symbols export from `@venizia/ignis-helpers` except `BunS3Helper` and `IBunS3HelperOptions`, which export from `@venizia/ignis-helpers/bun-s3` (Bun runtime only; `@venizia/ignis-helpers` targets Bun `>= 1.5`). Every `IStorageHelper` method takes one options object with nested references: `IBucketRef` (`{ name }`), `IObjectRef` (`{ key }`), and `IObjectLocation` (`{ bucket, object }`).

## Class Hierarchy

| Class | Extends | `storageType` | Default link prefix |
|---|---|---|---|
| `BaseStorageHelper` | `BaseHelper` (abstract, implements `IStorageHelper`) | - | abstract (`defaultLinkPrefix`) |
| `BunS3Helper` | `BaseStorageHelper` | `StorageTypes.BUN_S3` (`'bun-s3'`) | `'/static-assets/'` |
| `DiskHelper` | `BaseStorageHelper` | `StorageTypes.DISK` (`'disk'`) | `'/static-resources/'` |
| `MemoryStorageHelper` | `BaseHelper` (standalone, not `IStorageHelper`) | none | none |

## Constructors and Options

### BaseStorageHelper

`constructor(opts: { scope: string; identifier: string })`

| Field | Type | Default | Description |
|---|---|---|---|
| `scope` | `string` | required | Logger scope name; concrete subclasses default to their class name |
| `identifier` | `string` | required | Helper identifier; concrete subclasses default to their class name |

Subclasses supply `protected abstract get defaultLinkPrefix(): string`, `protected abstract writeObject(opts)`, and the abstract bucket/object methods. `BaseStorageHelper` provides `upload()`, the buffering `writeStream()` fallback, `getMIMEType()`, `getMediaType()`, validation methods, public static `BaseStorageHelper.normalizeObjectName()`, and protected helpers (`normalizeObjectLink`, `isValidOriginalName`, `validateUploadFiles`, `isValidKeyPath`, `mapWithConcurrency`, `asStorageError`, `refuseReadCondition`).

### BunS3Helper

`new BunS3Helper(options: IBunS3HelperOptions)`

| Field | Type | Default | Description |
|---|---|---|---|
| `accessKey` | `string` | required | S3 access key |
| `secretKey` | `string` | required | S3 secret key |
| `endpoint.default` | `string` | required | Host this process calls for bucket, object, copy, and tag requests |
| `endpoint.public` | `string` | `endpoint.default` | Host written into presigned URLs and POST policies handed to browsers |
| `region` | `string` | `'us-east-1'` (`S3Defaults.REGION`) | Region for SigV4 signing |
| `sessionToken` | `string` | `undefined` | Optional temporary credentials session token |
| `virtualHostedStyle` | `boolean` | `false` | Uses `https://<bucket>.<endpoint>/<key>` instead of `<endpoint>/<bucket>/<key>` |
| `partSize` | `ISize` | Bun default | Multipart part size (validated via `SizeMultipliers.requireBytes`) |
| `queueSize` | `number` | Bun default | Concurrent multipart parts in flight (~`partSize * queueSize` memory per transfer) |
| `retry` | `number` | Bun default | Retries per failed multipart part |
| `scope` | `string` | `'BunS3Helper'` | Logger scope name |
| `identifier` | `string` | `'BunS3Helper'` | Helper identifier |

> [!IMPORTANT] Separate internal and public endpoints for presigning
> Set `endpoint.public` whenever this process reaches S3 over an internal address. The `host` header is part of every SigV4 signature, so rewriting a presigned URL's hostname after signing breaks the signature.

With `virtualHostedStyle: true`, bucket names in object operations must be a single lowercase DNS label (`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`, 1 to 63 characters), or `objectEndpoint` throws.

### DiskHelper

`new DiskHelper(options: IDiskHelperOptions)`

| Field | Type | Default | Description |
|---|---|---|---|
| `basePath` | `string` | required | Root directory for buckets; resolved via `path.resolve()` and created synchronously via `fs.mkdirSync(..., { recursive: true })` if missing |
| `scope` | `string` | `'DiskHelper'` | Logger scope name |
| `identifier` | `string` | `'DiskHelper'` | Helper identifier |

## Name and Path Validation

> [!WARNING] BunS3Helper does not check names on every call
> `upload`, `writeStream` (the key only), `hasBucket`, `getBucket`, `createBucket` and `removeBucket` run these rules. `getObject`, `getObjectStream`, `getStat`, `listObjects`, `copyObject`, `removeObject`, `removeObjects`, the presign methods and the tag methods do not: check a name that came from a caller yourself.

### `isValidSegment(opts: { segment: string }): boolean`

Validates a single bucket name or bare filename. Rules run in order; first failure logs an error and returns `false`:

1. Must be a `string`.
2. Must not be empty or whitespace-only.
3. Must not contain `..`, `/`, or `\`.
4. Must not start with `.` (blocks hidden files).
5. Must not contain shell characters: `; | & $ \` < > { } [ ] ! #`.
6. Must not contain Unicode control characters (`\p{Cc}`), lone surrogates (`\p{Cs}`), line/paragraph separators (`U+2028`, `U+2029`), or bidirectional marks/overrides (`U+061C`, `U+200E`, `U+200F`, `U+202A`-`U+202E`, `U+2066`-`U+2069`).
7. Must not exceed `255` UTF-8 bytes (`StorageLimits.MAX_SEGMENT_SIZE`).

### `isValidBucketName(opts: { bucket: IBucketRef }): boolean`

Delegates to `isValidSegment({ segment: opts.bucket.name })`.

### `isValidObjectKey(opts: { object: IObjectRef; maxDepth?: number }): boolean`

Validates a full object key in order:

1. Must not end with `/`.
2. Must be a non-empty string (`Value.isEmpty`).
3. Must remain non-empty after stripping leading and trailing `/`.
4. Must contain no empty segments (rejects `a//b`).
5. Folder depth (`segments.length - 1`) must not exceed `opts.maxDepth` (default `BaseStorageHelper.DEFAULT_MAX_FOLDER_DEPTH`, `2`).
6. Every segment must pass `isValidSegment()`.
7. Normalized UTF-8 byte length must not exceed `1024` bytes (`StorageLimits.MAX_KEY_SIZE`).

> [!NOTE] Log escaping and symlink containment
> Rejected keys, bucket names, and filenames are logged via `Echo.safe()` (quoted, control and bidirectional characters escaped) and thrown via `Echo.text()` (escaped, unquoted), so caller input cannot forge log lines. `DiskHelper` also enforces real-path containment (`fsp.realpath` and `fsp.lstat`) inside `basePath`, rejecting symlinks escaping the root, dangling symlinks, symlink loops (`ELOOP`), and `ENAMETOOLONG`.

## Upload and Streaming Writes

### `upload(opts: IUploadOptions): Promise<IUploadResult[]>`

| Field | Type | Default | Description |
|---|---|---|---|
| `bucket` | `IBucketRef` | required | Target bucket; must exist |
| `files` | `IUploadFile[]` | required | Files to write; empty array returns `[]` |
| `maxFolderDepth` | `number` | `2` (`BaseStorageHelper.DEFAULT_MAX_FOLDER_DEPTH`) | Max folder segments allowed in `folderPath` |
| `maxKeyDepth` | `number` | `maxFolderDepth` | Max folder depth allowed in the final key |
| `normalizeNameFn` | `(opts: { file: TUploadNaming }) => string` | `BaseStorageHelper.normalizeObjectName` | Maps `{ originalName, folderPath }` to the stored key |
| `normalizeLinkFn` | `(opts: IObjectLocation) => string` | `{defaultLinkPrefix}{bucket.name}/{encodedKey}` | Maps `{ bucket, object }` to the returned `link` |

Execution steps:

1. Return `[]` when `files` is empty.
2. Call `hasBucket({ bucket })`; throw if missing.
3. Validate every file before writing:
   - Without `normalizeNameFn`: `originalName` must pass `isValidSegment()`.
   - With `normalizeNameFn`: `originalName` is metadata only (non-empty, non-whitespace string, `<= 255` UTF-16 code units, no unsafe control/surrogate/separator/bidirectional characters).
   - With `folderPath`: segment count must be `<= maxFolderDepth` (`FOLDER_DEPTH_EXCEEDED`), and the path must pass the key path rule (`FOLDER_PATH_INVALID`).
   - `size` must be a number `>= 0` (`0` is legal).
4. Compute every key (`BaseStorageHelper.normalizeObjectName` lowercases `originalName` and `folderPath`, replaces spaces with `_`, and joins with `/`) and check each with `isValidObjectKey({ object: { key }, maxDepth: maxKeyDepth })`. One invalid key aborts the batch before any write.
5. Write with concurrency capped at `StorageConcurrency.DEFAULT_LIMIT` (`16`). Default links percent-encode each `/`-segment of `key`.
6. Return `{ bucket: { name }, object: { key, size, contentType }, link }[]`.

### `writeStream(opts: IWriteStreamOptions): Promise<void>`

| Field | Type | Default | Description |
|---|---|---|---|
| `bucket` | `IBucketRef` | required | Target bucket |
| `object` | `IObjectRef` | required | Target key; validated with `isValidObjectKey` |
| `source` | `ReadableStream<Uint8Array> \| Blob \| Response \| Request` | required | Body to write |
| `contentType` | `string` | `getMIMEType` on base; Bun default on `BunS3Helper` | Content type stored on the object |
| `maxFolderDepth` | `number` | `2` | Max folder depth for `object.key` |

`BunS3Helper` streams directly to S3 without buffering (wrapping a bare `ReadableStream` in `new Response(source)`) and skips `hasBucket`. `DiskHelper` inherits the base implementation, which validates both key and bucket, checks `hasBucket`, falls back `contentType` to `getMIMEType`, and buffers the full body in memory before writing.

## IStorageHelper Method Reference

| Method | Signature | Contract |
|---|---|---|
| `hasBucket` | `(opts: { bucket: IBucketRef }): Promise<boolean>` | Returns `false` on invalid name or missing bucket. `BunS3Helper` logs a warning on non-404 errors (network/credentials) and still returns `false`. |
| `getBuckets` | `(): Promise<IBucketInfo[]>` | Lists all buckets with `creationDate`. |
| `getBucket` | `(opts: { bucket: IBucketRef }): Promise<IBucketInfo \| null>` | Returns bucket metadata or `null` if invalid or missing. |
| `createBucket` | `(opts: { bucket: IBucketRef }): Promise<IBucketInfo \| null>` | Validates name, creates bucket, returns `getBucket()`. |
| `removeBucket` | `(opts: { bucket: IBucketRef }): Promise<boolean>` | Validates name and removes an empty bucket. |
| `getObject` | `(opts: IObjectLocation & { options?: unknown }): Promise<Readable>` | Returns a Node `Readable` (`options` is unused). |
| `getObjectStream` | `(opts: TObjectStreamOptions): Promise<ReadableStream<Uint8Array>>` | Returns a web stream; `range: { start, end? }` is inclusive of `end`; optional `ifMatch` / `versionId` (`IStorageReadCondition`). |
| `getStat` | `(opts: IObjectLocation): Promise<IFileStat>` | Returns `size`, `lastModified`, `metadata.mimetype`, and (on S3) `etag` and `versionId`. Missing object throws `OBJECT_NOT_FOUND`. |
| `listObjects` | `(opts: IListObjectsOptions): Promise<IObjectInfo[]>` | `useRecursive` defaults to `false` (top level only); `maxKeys: 0` returns `[]` (not unlimited). |
| `copyObject` | `(opts: ICopyObjectOptions): Promise<void>` | Copies within one bucket; optional `ifMatch` and `sourceVersionId`. |
| `removeObject` | `(opts: IObjectLocation): Promise<void>` | Deletes one object; missing object throws `OBJECT_NOT_FOUND`. On `DiskHelper`, two concurrent deletes can race between the file check and `unlink`, throwing `ENOENT` on the second call. |
| `removeObjects` | `(opts: { bucket: IBucketRef; objects: IObjectRef[] }): Promise<void>` | Fans out `removeObject` at concurrency `16` (`StorageConcurrency.DEFAULT_LIMIT`); one error rejects the batch. |
| `getMIMEType` | `(opts: { filename: string }): string` | Delegates to `ContentTypeTable.resolve({ filename })` (27 mapped extensions; fallback `'application/octet-stream'`). |
| `getMediaType` | `(opts: { mimeType: string }): string` | Returns `'image'`, `'video'`, `'text'`, or `'unknown'` (`MIMETypes`). |

## Presign and object tagging

Implemented on `BunS3Helper`. `BaseStorageHelper` (and `DiskHelper`) throws `[<ClassName>.<method>] <feature> is not supported by this helper`.

| Method | Options | `expiresIn` default | Returns |
|---|---|---|---|
| `presignPut` | `IObjectLocation` + `expiresIn?`, `tagging?`, `contentLength?`, `contentType?` | `10` min (`StoragePresignDefaults.PUT_EXPIRES_IN`) | Signed PUT URL (`string`) |
| `presignPost` | `IObjectLocation` + `maxSize` (required `ISize`), `contentType?`, `expiresIn?` | `15` min (`StoragePresignDefaults.POST_EXPIRES_IN`) | `IPostPolicy` (`{ postURL, formData, expiresAt }`) |
| `presignGet` | `IObjectLocation` + `expiresIn?`, `responseContentType?`, `responseContentDisposition?` | `1` min (`StoragePresignDefaults.GET_EXPIRES_IN`) | Signed GET URL (`string`) |
| `getObjectTags` | `IObjectLocation` | - | `Record<string, string>` (`{}` on `404`) |
| `replaceObjectTags` | `IObjectLocation` + `tags: Record<string, string>` | - | `Promise<void>` (replaces entire tag set) |

`expiresIn` takes an `IDuration` (`{ unit, value }`) converted via `StorageResult.toExpirySeconds` (rounded up with `Math.ceil`).

> [!WARNING] Presigned URLs cannot exceed 7 days
> SigV4 caps presigned URLs at `7` days (`StoragePresignLimits.MAX_EXPIRES_IN_SECONDS`, `604800` s). `StorageResult.toExpirySeconds` throws before signing on any duration `<= 0`, unknown unit, or duration over `7` days (including `DurationUnits.MONTH` and `DurationUnits.YEAR`).

`tagging`, `contentLength`, and `contentType` on `presignPut` are signed, so the uploader must send every signed header unchanged or S3 returns `403` (unsigned `x-amz-tagging` is ignored by S3, and unsigned `contentType` lets the uploader choose the stored MIME type):

```typescript
import { DurationUnits, getError, HTTP, S3Headers } from '@venizia/ignis-helpers';
import type { IStorageHelper } from '@venizia/ignis-helpers';

async function uploadWithPresignedPut(opts: { storage: IStorageHelper; file: Blob }) {
  const { storage, file } = opts;
  const contentType = 'application/octet-stream';

  const url = await storage.presignPut({
    bucket: { name: 'imports' },
    object: { key: 'pending/report.bin' },
    expiresIn: { value: 10, unit: DurationUnits.MINUTE },
    tagging: { temp: 'true' },
    contentLength: file.size,
    contentType,
  });

  const response = await fetch(url, {
    method: HTTP.Methods.PUT.toUpperCase(),
    headers: {
      [S3Headers.TAGGING]: 'temp=true',
      [HTTP.Headers.CONTENT_LENGTH]: String(file.size),
      [HTTP.Headers.CONTENT_TYPE]: contentType,
    },
    body: file,
  });

  if (!response.ok) {
    throw getError({ message: `Upload failed with status ${response.status}` });
  }
}
```

`contentLength` pins an exact byte count. Use `presignPost` when you need a maximum size ceiling (`content-length-range`), and `presignGet` when overriding download headers:

```typescript
import { DurationUnits, SizeUnits } from '@venizia/ignis-helpers';
import type { IStorageHelper } from '@venizia/ignis-helpers';

async function createUploadPolicy(opts: { storage: IStorageHelper }) {
  const { storage } = opts;

  const policy = await storage.presignPost({
    bucket: { name: 'imports' },
    object: { key: 'pending/q1.csv' },
    maxSize: { value: 5, unit: SizeUnits.MEGABYTE },
    contentType: 'text/csv',
    expiresIn: { value: 15, unit: DurationUnits.MINUTE },
  });

  const downloadUrl = await storage.presignGet({
    bucket: { name: 'imports' },
    object: { key: 'pending/q1.csv' },
    expiresIn: { value: 2, unit: DurationUnits.HOUR },
    responseContentDisposition: 'attachment; filename="q1.csv"',
  });

  return { policy, downloadUrl };
}
```

`policy.formData` already carries `key`, `policy`, `x-amz-signature`, and `Content-Type` (when set); a browser posts `formData` plus the file field to `policy.postURL`.

`getObjectTags` parses S3's tagging XML, returns `{}` on `404`, and throws on any other non-2xx response or malformed XML. `replaceObjectTags` replaces the full tag set.

## Backend Behavior Matrix

| Behavior | `BunS3Helper` | `DiskHelper` |
|---|---|---|
| `getStat()` `etag` / `versionId` | Signed `HEAD`; quoted `etag`; omits missing/empty/`'null'` `versionId` | Always `undefined` |
| Metadata persisted on upload | Content type only | None (`metadata.mimetype` derived from extension at `getStat()`) |
| `getObject` missing object | Lazy (`S3File.stream()`); `404` arrives on stream read (use `getStat()` to check eagerly) | Throws `OBJECT_NOT_FOUND` up front |
| `getObjectStream` range | Native via `file.slice(start, end + 1)` | Native via `createReadStream({ start, end })` |
| `getObjectStream` conditions (`ifMatch`, `versionId`) | Signed `GET` (`412` -> `PRECONDITION_FAILED`) | Throws unsupported |
| `writeStream` | Native stream to S3 (no buffer) | Inherits buffering base fallback |
| `copyObject` | Server-side S3 copy (`ifMatch`, `sourceVersionId`; `412` / `404`) | Throws unsupported |
| `presign*` and object tags | Implemented | Throws unsupported |
| `listObjects` | Paginates `nextContinuationToken` (max `1000` / page, `StorageLimits.MAX_LIST_KEYS`) | Scans bucket directory `path.join(basePath, bucket.name)` (`[]` if bucket missing; throws on invalid bucket name) |
| Bucket operations | Hand-built SigV4 HTTP (`GET`/`PUT`/`DELETE`; `hasBucket` uses `list({ maxKeys: 1 })`; `createBucket` skips existence check so server decides) | Node `fs/promises` (`createBucket` throws if exists; `removeBucket` throws if missing or non-empty) |

## MemoryStorageHelper

`class MemoryStorageHelper<T extends object = Record<string, unknown>> extends BaseHelper`

Standalone `Map`-backed key-value store (not an `IStorageHelper`). Constructor takes optional `{ scope?: string }` (default `'MemoryStorageHelper'`).

| Member | Signature | Behavior |
|---|---|---|
| `newInstance` | `static newInstance<T extends object = Record<string, unknown>>(): MemoryStorageHelper<T>` | Factory equivalent to `new MemoryStorageHelper<T>()` |
| `isBound` | `(key: keyof T): boolean` | `true` if key exists |
| `get` | `<K extends keyof T>(key: K): T[K] \| undefined` | Returns value typed from `T[K]` |
| `set` | `<K extends keyof T>(key: K, value: T[K]): void` | Binds `key` to `value` |
| `unset` | `(key: keyof T): boolean` | Removes key; `false` if key was not bound |
| `keys` | `(): Array<keyof T>` | Bound key array |
| `size` | `get size(): number` | Getter for bound key count |
| `clear` | `(): void` | Empties the map |
| `getContainer` | `(): Record<string, unknown>` | Returns a shallow object copy so callers cannot mutate internal state |

> [!WARNING] Type values on the class parameter, not on get
> `get<K extends keyof T>(key: K)` infers `K` from `key`. Calling `cache.get<number>('retries')` fails type-checking; declare the key-to-value shape on `MemoryStorageHelper<T>` or `MemoryStorageHelper.newInstance<T>()` instead.

## Errors and Utilities

### Catalogued `StorageErrors`

| Constant | Code | HTTP | Category | Trigger |
|---|---|---|---|---|
| `StorageErrors.OBJECT_NOT_FOUND` | `core.storage.object_not_found` | `404` | `BUSINESS` | Missing object on `getStat`, `removeObject`, `copyObject` source, `DiskHelper` reads, or `BunS3Helper` conditional `getObjectStream` |
| `StorageErrors.PRECONDITION_FAILED` | `core.storage.precondition_failed` | `412` | `BUSINESS` | Conditional `getObjectStream` or `copyObject` finds changed content |
| `StorageErrors.FOLDER_PATH_INVALID` | `core.storage.folder_path_invalid` | `400` | `VALIDATION` | `upload()` `folderPath` fails `isValidKeyPath` |
| `StorageErrors.FOLDER_DEPTH_EXCEEDED` | `core.storage.folder_depth_exceeded` | `400` | `VALIDATION` | `upload()` `folderPath` exceeds `maxFolderDepth` |

### `StorageResult` helpers

| Method | Signature | Behavior |
|---|---|---|
| `isNotFoundError` | `(opts: { error: unknown }): boolean` | `true` on status/statusCode `404` or `code`/`name` containing `nosuchkey`, `nosuchbucket`, or `notfound` |
| `isPreconditionFailedError` | `(opts: { error: unknown }): boolean` | `true` on status/statusCode `412` |
| `realVersionId` | `(opts: { value?: string \| null }): string \| undefined` | Returns `undefined` for missing, empty, or literal `'null'` (`S3Defaults.NULL_VERSION_ID`) |
| `toExpirySeconds` | `(opts: { expiresIn: IDuration; operation: string }): number` | Converts `IDuration` to whole seconds via `Math.ceil`; throws on `<= 0`, unknown unit, or `> 604800` s |

### Uncatalogued Errors

| Trigger | Error message pattern |
|---|---|
| Invalid bucket name (`createBucket` / `removeBucket`) | `[createBucket] Invalid name to create bucket!` / `[removeBucket] Invalid name to remove bucket!` |
| Invalid bucket name (`DiskHelper` object op / `listObjects`) | `[storage] Invalid bucket name \| bucket: {bucket}` / `[listObjects] Invalid bucket name \| bucket: {bucket}` |
| Invalid key or symlink escape (`DiskHelper`) | `[storage] Invalid object name \| key: {key}` |
| Unexpected `realpath` failure (`DiskHelper`) | `[storage] Cannot resolve the real path of a storage target \| code: {code}` (HTTP `500`) |
| `DiskHelper` bucket exists / missing / non-empty | `[createBucket] Bucket already exists \| name: {name}` / `[removeBucket] Bucket does not exist \| name: {name}` / `[removeBucket] Bucket is not empty \| name: {name}` |
| Missing bucket (`upload` / base `writeStream`) | `[upload] Bucket does not exist \| name: {bucket}` / `[writeStream] Bucket does not exist \| name: {bucket}` |
| Invalid `originalName`, `size`, or normalized key (`upload`) | `[upload] Invalid original file name` / `[upload] Invalid file size \| size: {size}` / `[upload] Invalid normalized object name \| name: {name}` |
| Invalid key (`writeStream`) | `[writeStream] Invalid object name \| key: {key}` |
| Invalid bucket label with `virtualHostedStyle: true` | `[objectEndpoint] A bucket used in a host must be one lower-case DNS label (a-z, 0-9, hyphen; 1-63 characters) \| bucket: '{bucket}'` |
| Unsupported operation on a helper | `[<ClassName>.<operation>] <feature> is not supported by this helper` |
| Invalid or over-7-day presign expiry | `[<operation>] Invalid expiry \| unit: {unit} \| value: {value}` / `[<operation>] Expiry exceeds the SigV4 maximum of 7 days \| unit: {unit} \| value: {value}` |
| Non-2xx S3 HTTP response | `[<operation>] S3 error: {xml}` or `[<operation>] S3 error \| ... \| status: {status}` |

For idempotent deletion, catch `removeObject` errors and ignore only when `StorageResult.isNotFoundError({ error })` is `true`.

## See also

- [Storage](./) - quick start, backend selection, and common tasks
- [Static Asset Component](/extensions/components/static-asset/) - serving stored files over HTTP
- [Request Utility](/references/utilities/request) - `Multipart.read` for file uploads
