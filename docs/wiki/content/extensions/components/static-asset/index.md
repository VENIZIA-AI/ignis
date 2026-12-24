---
title: Static Asset Component
description: Declare one bucket on disk or S3-compatible storage and get upload, stream, download, list, and delete routes with auth, validation, and optional database tracking.
---

# Static Asset Component

**How do you expose a storage bucket over HTTP without hand-writing upload, streaming, range, and auth routes every time?** `StaticAssetComponent` generates a REST controller from one declaration per bucket.

Picture a coat-check counter: you assign the rack and set who gets a ticket, and the counter handles drop-off, pickup, listing, and disposal. Without it, every bucket needs its own multipart parsing, safe content-type headers, byte-range streaming, and S3 policy plumbing.

```ts
import { DiskHelper } from '@venizia/ignis-helpers';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const options: TStaticAssetComponentOptions = {
  documents: {
    basePath: '/documents',
    bucket: 'documents',
    helper: new DiskHelper({ basePath: './app_data' }),
    serverUpload: { use: true },
    directUpload: { use: false },
    metaLink: { use: false },
  },
};
```

This registers upload, stream, download, list, and delete routes under `/documents`. Every feature uses an explicit toggle (`{ use: false }` or `{ use: true, ...options }`), and omitting a required toggle fails compilation.

> [!WARNING]
> Every built-in route is **open** until you set [`auth`](./security#authentication-and-authorization) on the entry. Add `auth` before facing users.

> [!IMPORTANT]
> The component never creates the bucket. Create it once before the first request - see [Create the bucket](./getting-started#create-the-bucket).

## Two ways a file arrives

| Aspect | `serverUpload` | `directUpload` |
|---|---|---|
| Path | Browser -> your app -> storage | Browser -> storage (app signs a POST policy) |
| Routes | `POST /objects` | `POST /upload-policy`, `POST /upload-validate` (with `validation`), `POST /upload-commit` |
| App memory | Buffers full request body in memory | Zero file bytes pass through your app |
| Storage | `DiskHelper` or `BunS3Helper` | `BunS3Helper` only |
| Requires `keyPrefix` | No | Yes |
| Pre-accept check | In your code after upload | `validation` runs once on `upload-validate`; commit requires the validated token |
| Best fit | Small images and documents | Large files, video, or validated imports |

An entry can enable either mode, both, or neither.

```mermaid
flowchart TD
  A["A file must reach storage"] --> B{"S3-compatible storage?"}
  B -- "no" --> S["Use serverUpload"]
  B -- "yes" --> C{"Large file or pre-commit check?"}
  C -- "no" --> S
  C -- "yes" --> D["Use directUpload"]
```

## How it works

- **One entry, one controller.** Each key in `TStaticAssetComponentOptions` creates one controller (`staticAsset` becomes `StaticAssetController`) unless `name` overrides it.
- **One bucket per entry.** `bucket` never appears in URLs. Declare separate entries for separate buckets; no routes list, create, or delete buckets.
- **The helper defines storage.** Pass `DiskHelper` or `BunS3Helper`. Each helper declares its own `storageType`.
- **Switchable routes.** Set `routes.<key>: { use: false }` to drop a route or `{ use: true, ...overrides }` to customize it ([route table](./api#routes)).
- **Optional MetaLink.** Turn `metaLink` on to persist a PostgreSQL row on upload and delete it with the object.

## See also

- [Getting started](./getting-started) - three complete setups and bucket creation.
- [Security](./security) - open defaults, auth, commit tokens, and served content rules.
- [Configuration reference](./api) - full options, routes, services, and storage helpers.
