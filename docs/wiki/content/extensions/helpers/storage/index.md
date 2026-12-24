---
title: Storage
description: One file-storage contract across S3-compatible object storage and the local filesystem, plus a typed in-memory key-value cache.
difficulty: intermediate
---

# Storage

Moving an app from local disk in development to object storage in production usually means rewriting every upload, download, and delete call. **Can your services speak one storage contract and swap backends at construction?**

Treat `IStorageHelper` like a standard shipping label: whether a parcel lands on a local shelf (`DiskHelper`) or ships to an S3-compatible warehouse (`BunS3Helper`), every call uses the same nested references (`bucket: { name }`, `object: { key }`). Without one shared contract, changing backends forces you to rewrite path validation, stream handling, and error branches across every service.

This module also ships `MemoryStorageHelper`, a standalone typed in-memory key-value cache. It has no buckets or files and does not implement `IStorageHelper`.

## Quick start

`DiskHelper` needs no external server. Create a bucket, upload a buffer, stream it back, and clean up:

```typescript
import { DiskHelper } from '@venizia/ignis-helpers';

const storage = new DiskHelper({ basePath: './app_data/storage' });
const bucket = { name: 'uploads' };

if (!(await storage.hasBucket({ bucket }))) {
  await storage.createBucket({ bucket });
}

const payload = Buffer.from('Quarterly summary');
const uploaded = await storage.upload({
  bucket,
  files: [
    {
      originalName: 'report.txt',
      mimetype: 'text/plain',
      buffer: payload,
      size: payload.length,
    },
  ],
});

if (uploaded[0]) {
  const stream = await storage.getObjectStream({ bucket, object: uploaded[0].object });
  await new Response(stream).text();

  await storage.removeObject({ bucket, object: uploaded[0].object });
}
```

Defaults to watch before pasting:

- **No upload size limit.** `upload()` checks only that `size >= 0` (`0` is allowed). Cap request and file sizes in your HTTP route before buffering into memory.
- **No automatic bucket creation.** `upload()` throws if the bucket is missing. On `DiskHelper`, two concurrent `hasBucket()` then `createBucket()` calls can both succeed because `mkdir` runs with `{ recursive: true }`; provision buckets at startup rather than per request.
- **Raw filenames become keys by default.** Without `normalizeNameFn`, `originalName` becomes the object key (lowercased, spaces turned into `_`) and must pass strict segment validation. Pass `normalizeNameFn` to generate safe keys and keep `originalName` as metadata only.
- **`BunS3Helper` checks names only in `upload`, `writeStream` (the key only) and the bucket operations.** Reads, stat, list, copy, delete, presign and tags do not. Before you pass on a key or bucket name that came from a caller, call `storage.isValidObjectKey({ object })` and `storage.isValidBucketName({ bucket })`. `DiskHelper` always checks.
- **No access control or overwrite lock.** Storage helpers do not authenticate callers, isolate tenants, or prevent overwriting an existing key. Enforce authorization and tenant prefixes in your service layer, and use `ifMatch`/`versionId` for conditional reads and `ifMatch`/`sourceVersionId` for conditional copies on `BunS3Helper`.

## Pick a backend

| Backend | Stores | Runtime / transport | Import |
|---|---|---|---|
| `BunS3Helper` | S3-compatible object storage (AWS S3, R2, Spaces, MinIO) | Bun runtime only (`>= 1.5`), native `S3Client` + SigV4 | `@venizia/ignis-helpers/bun-s3` |
| `DiskHelper` | Local filesystem, one directory per bucket | Node `fs` / `fs/promises` | `@venizia/ignis-helpers` |
| `MemoryStorageHelper` | Process-local key-value cache (not `IStorageHelper`) | `Map` | `@venizia/ignis-helpers` |

Type services against `IStorageHelper` rather than a concrete class. To branch on backend capabilities at runtime, check `storage.storageType` (`StorageTypes.DISK` or `StorageTypes.BUN_S3`) instead of `instanceof`.

## Common tasks

### Connect to S3-compatible storage

`BunS3Helper` lives on a separate sub-path export so apps using only `DiskHelper` or `MemoryStorageHelper` do not require Bun's S3 client. Read credentials through `AppEnvs.getRequired` (which reads `APP_ENV_`-prefixed variables by default):

```typescript
import { AppEnvs } from '@venizia/ignis-helpers';
import { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';

const storage = new BunS3Helper({
  endpoint: {
    default: AppEnvs.getRequired('APP_ENV_S3_INTERNAL_ENDPOINT'),
    public: AppEnvs.get('APP_ENV_S3_PUBLIC_ENDPOINT'),
  },
  accessKey: AppEnvs.getRequired('APP_ENV_S3_ACCESS_KEY'),
  secretKey: AppEnvs.getRequired('APP_ENV_S3_SECRET_KEY'),
  region: AppEnvs.get('APP_ENV_S3_REGION', { defaultValue: 'us-east-1' }),
});
```

Keep `virtualHostedStyle` at its default (`false`) for MinIO and R2; set `virtualHostedStyle: true` for AWS S3. Set `endpoint.public` whenever this process talks to S3 over an internal host and hands presigned URLs or POST policies to browsers (`host` is signed in SigV4 and cannot be rewritten later).

### Write storage-agnostic services with folder paths

Depend on `IStorageHelper` so backends swap at construction. Pass `folderPath` and `normalizeNameFn` so `originalName` can keep spaces or punctuation as metadata while the stored key stays safe:

```typescript
import { BaseStorageHelper, type IStorageHelper, type IUploadFile } from '@venizia/ignis-helpers';

class DocumentService {
  constructor(private storage: IStorageHelper) {}

  uploadInvoice(opts: { tenantId: string; file: IUploadFile }) {
    const { tenantId, file } = opts;

    return this.storage.upload({
      bucket: { name: 'documents' },
      files: [{ ...file, folderPath: `${tenantId}/invoices` }],
      normalizeNameFn: ({ file: naming }) => {
        const safeName = naming.originalName.replace(/[^a-zA-Z0-9._-]/g, '_');

        return BaseStorageHelper.normalizeObjectName({
          file: { originalName: safeName, folderPath: naming.folderPath },
        });
      },
    });
  }
}
```

Both `folderPath` and the key returned by `normalizeNameFn` are validated before any file is written (default nesting depth is `2` folders; raise `maxFolderDepth` or `maxKeyDepth` when deeper trees are intentional). Use `getObjectStream()` for web `Response` bodies or byte ranges, `getObject()` for Node `Writable` pipes, and `writeStream()` for large uploads without buffering in memory (on `BunS3Helper`; `DiskHelper` buffers in memory).

### Cache typed values in memory

`MemoryStorageHelper` binds each key to its value type on the class parameter, so `get()` needs no type argument:

```typescript
import { MemoryStorageHelper } from '@venizia/ignis-helpers';

const cache = MemoryStorageHelper.newInstance<{ retries: number; region: string }>();

cache.set('retries', 3);
const retries = cache.get('retries'); // number | undefined
const wasRemoved = cache.unset('retries'); // true
```

## See also

- [Storage Reference](./api) - constructors, validation rules, presign and tagging, backend matrix, and errors
- [Static Asset Component](/extensions/components/static-asset/) - serving stored files over HTTP
- [Request Utility](/references/utilities/request) - reading multipart file uploads before calling `upload()`
