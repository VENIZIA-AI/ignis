---
title: Static Asset Component - Server Upload
description: Upload files through your application via multipart/form-data, with per-request limits, custom object keys, and MetaLink labels.
---

# Server Upload

**When should uploaded files pass through your application server on their way to storage?** Use `serverUpload` for small images, PDFs, or local-disk buckets where one `POST` request is simpler than signing an S3 policy.

Think of handing a parcel to a front-desk clerk who weighs it and logs a receipt before placing it in the vault - simple for envelopes, impractical for pallets. Because your server buffers the entire request body in memory before writing the first file, large files belong in [direct upload](./direct-upload).

```ts
import { Authentication } from '@venizia/ignis';
import { DiskHelper, SizeUnits } from '@venizia/ignis-helpers';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const options: TStaticAssetComponentOptions = {
  documents: {
    basePath: '/documents',
    bucket: 'documents',
    helper: new DiskHelper({ basePath: './app_data' }),
    auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
    serverUpload: {
      use: true,
      maxSize: { value: 10, unit: SizeUnits.MEGABYTE },
      maxFiles: 5,
    },
    directUpload: { use: false },
    metaLink: { use: false },
  },
};
```

This registers `POST /documents/objects`. Set `serverUpload: { use: false }` to remove that route.

> [!WARNING]
> Omitting `auth` leaves `POST /documents/objects` **open** to unauthenticated callers. Omitting `serverUpload.maxSize` leaves the route bound only by the app's default body limit (5 MiB) with no per-file cap.

## The request

Send `multipart/form-data` with one or more `files` parts and optional form fields. Labels are read from the body only; query-string labels are ignored so identifiers do not land in access logs.

```ts
import { HTTP } from '@venizia/ignis-helpers/common';

export const uploadDocuments = async (opts: {
  files: File[];
  productId: string;
  token: string;
}): Promise<Response> => {
  const form = new FormData();

  for (const file of opts.files) {
    form.append('files', file);
  }

  form.append('principalType', 'Product');
  form.append('principalId', opts.productId);
  form.append('variant', 'manual');
  form.append('sequence', '0');
  form.append('folderPath', 'manuals/2026');

  return fetch('/documents/objects', {
    method: HTTP.Methods.POST,
    headers: { [HTTP.Headers.AUTHORIZATION]: `Bearer ${opts.token}` },
    body: form,
  });
};
```

| Field | Default | Meaning |
|---|---|---|
| `files` | required | One or more files to store. |
| `folderPath` | none | Target folder below the entry's scope, checked against [`maxFolderDepth`](./api#entry-options). |
| `principalType`, `principalId`, `variant`, `sequence` | none | Optional MetaLink labels. Non-integer `sequence` fails with `422` before writing anything. |

> [!WARNING]
> Labels come from the client, not your server. A caller can pass another user's `principalId`, and MetaLink records it. Never authorize from labels; use [direct upload resolvers](./direct-upload#resolvers) for signed server-side ownership and metadata.

## The response

Returns one object per file in request order:

```json
[
  {
    "bucket": { "name": "documents" },
    "object": {
      "key": "manuals/2026/6f1c9a0e-3b2a-4c1d-9f8e-1234567890ab/guide.pdf",
      "size": 48213,
      "contentType": "application/pdf"
    },
    "link": "/documents/objects/manuals%2F2026%2F6f1c9a0e-3b2a-4c1d-9f8e-1234567890ab%2Fguide.pdf",
    "metaLink": { "data": { "id": "..." } }
  }
]
```

`link` defaults to this controller's object route unless [`link`](./api#entry-options) is set. `metaLink` appears only when enabled; if DB insertion fails after storage writes succeed, the route still returns `200` with `metaLink: { "error": "META_LINK_CREATE_FAILED" }`.

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `maxSize` | `TStaticAssetLimit<ISize>` | App body limit (5 MiB) | Per-file ceiling (`413 core.static_asset.upload_too_large`). Also sets a pre-read body limit of `maxFiles` x `maxSize` + framing (`413 core.request.body_too_large`). |
| `maxFiles` | `TStaticAssetLimit<number>` | `20` | Max file parts per request (`413 core.request.too_many_files`). |
| `objectKey` | `TStaticAssetObjectKeyResolver` | `<keyPrefix><folderPath>/<uuid>/<name>` | Hook deciding the stored key. |

See [Configuration reference](./api#serverupload) for interactions with `configs.server.maxRequestBodySize`.

### A limit that follows the request

`maxSize` and `maxFiles` accept a plain value, a `Promise`, or a resolver `({ context }) => ...` (`context.req` and `context.get(key)`). Resolvers run once per request (before reading the body when `maxSize` is set, else in the handler) and share the result between middleware and handler.

```ts
import { SizeUnits, type ISize } from '@venizia/ignis-helpers/common';
import type { TStaticAssetLimit } from '@venizia/ignis/static-asset';

export const fixedLimit: TStaticAssetLimit<ISize> = { value: 10, unit: SizeUnits.MEGABYTE };
export const asyncLimit: TStaticAssetLimit<ISize> = Promise.resolve({ value: 20, unit: SizeUnits.MEGABYTE });
export const perPlanLimit: TStaticAssetLimit<ISize> = async ({ context }) => {
  return context.get('plan') === 'pro'
    ? { value: 100, unit: SizeUnits.MEGABYTE }
    : { value: 5, unit: SizeUnits.MEGABYTE };
};
```

Throwing resolvers return their error before anything is stored. Invalid plain limits fail at startup; invalid `Promise` or resolver values fail at request time (`500`).

### Choose the stored key

Default naming builds `<keyPrefix><uuid>/<name>` (or `<keyPrefix><folderPath>/<uuid>/<name>` when `folderPath` is sent; lowercased, spaces replaced with `_`). The UUID folder prevents overwrites without counting against `maxFolderDepth`. Setting `objectKey` lifts the single-segment original-filename rule to `isValidOriginalName()`.

```ts
import type { TStaticAssetObjectKeyResolver } from '@venizia/ignis/static-asset';

export const objectKey: TStaticAssetObjectKeyResolver = ({ file, defaultKey }) => {
  const year = new Date().getFullYear();

  return file.folderPath ? defaultKey : `${year}/${defaultKey}`;
};
```

Under a `keyPrefix`, returning a key outside scope is **refused, never rewritten** (`400 core.static_asset.object_key_out_of_scope`), so place custom prefixes after `keyPrefix`.

## Validation order

Failure at any step stores nothing:

1. **Body limit (`413`):** route ceiling (when `maxSize` is set) or 5 MiB app default runs before reading the body.
2. **Multipart schema (`422`):** validates `files` and label shapes.
3. **Handler (`400`, `413`):** checks bucket name, `maxFiles` (`413`), non-empty files (`400 core.static_asset.file_empty`), and per-file `maxSize` (`413 core.static_asset.upload_too_large`).
4. **Storage helper and naming check (`400`):** confirms bucket exists, checks `folderPath` / `maxFolderDepth` (`core.storage.folder_*`), checks key validity, and the handler's naming callback rejects keys outside `keyPrefix` (`core.static_asset.object_key_out_of_scope`).
5. **Write:** stores all files, then writes MetaLink rows if enabled.

## See also

- [Direct upload](./direct-upload) - bypass app memory by posting straight to S3.
- [Security](./security) - route auth and served content-type rules.
- [Error reference](./errors) - all upload error codes and fixes.
