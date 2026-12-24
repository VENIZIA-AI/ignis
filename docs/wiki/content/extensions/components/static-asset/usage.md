---
title: Static Asset Component - Usage & Examples
description: Stream, download, list, and delete objects, track uploads with MetaLink in PostgreSQL, and isolate multiple entries inside one shared bucket.
---

# Usage & Examples

**Once files sit in your bucket, how does your app stream, list, delete, and track them?** This guide covers post-upload operations on an entry mounted at `basePath: '/assets'`.

Picture a library: storage holds the books on shelves, the built-in routes run the circulation desk, and MetaLink is the catalog card connecting each book to an owner in PostgreSQL. For uploads, see [Server upload](./server-upload) and [Direct upload](./direct-upload).

## Stream or download an object

```ts
export const objectUrls = (opts: { objectName: string }) => {
  const encodedName = encodeURIComponent(opts.objectName);

  return {
    stream: `/assets/objects/${encodedName}`,
    download: `/assets/download/${encodedName}`,
  };
};
```

- **Nested keys:** Pass multi-segment keys (for example `invoices/2026/document.pdf`) through `encodeURIComponent()`. Hono decodes the parameter once; a second decode fails on names like `report_100%.pdf`. Or set `rawObjectPath: true` to serve `/assets/objects/invoices/2026/document.pdf` verbatim.
- **Range and `304`:** Both routes validate keys with `isValidObjectKey()`, honor single byte `Range` headers, and set `ETag` and `Last-Modified` from storage stat (no `Cache-Control` is set). Matching `If-None-Match` (weak comparison or `*`), or `If-Modified-Since` without `If-None-Match`, returns `304` without reading bytes.
- **Custom routes:** Call `StaticAssetServe.applyValidators({ ctx, stat })` to apply the same `ETag`/`Last-Modified` headers and `304` check:

```ts
import type { TRouteContext } from '@venizia/ignis';
import type { IBucketRef, IObjectRef, IStorageHelper } from '@venizia/ignis-helpers';
import { HTTP } from '@venizia/ignis-helpers/common';
import { StaticAssetServe } from '@venizia/ignis/static-asset';

export const checkNotModified = async (opts: {
  ctx: TRouteContext;
  helper: IStorageHelper;
  bucket: IBucketRef;
  object: IObjectRef;
}): Promise<Response | undefined> => {
  const stat = await opts.helper.getStat({ bucket: opts.bucket, object: opts.object });

  if (StaticAssetServe.applyValidators({ ctx: opts.ctx, stat })) {
    return new Response(null, {
      headers: opts.ctx.res.headers,
      status: HTTP.ResultCodes.RS_3.NotModified,
    });
  }

  return undefined;
};
```

> [!WARNING]
> Served `Content-Type` comes from the object key, never from storage metadata or uploader headers. Anything outside the renderable allow-list forces a download as `application/octet-stream` ([Served content](./security#served-content)).

Access follows entry `auth`. Enable `auth.publicRead: { use: true }` to open these two single-object routes without opening `listObjects`.

## List objects

```ts
import { z } from 'zod';

const objectInfoSchema = z.object({
  name: z.string().optional(),
  size: z.number().optional(),
  lastModified: z.string().optional(),
  etag: z.string().optional(),
  prefix: z.string().optional(),
});

export const listInvoices = async (): Promise<Array<z.infer<typeof objectInfoSchema>>> => {
  const url = new URL('/assets/objects', 'https://api.example.com');

  url.searchParams.set('prefix', 'invoices/2026/');
  // Only literal "true" enables recursive listing
  url.searchParams.set('recursive', 'true');
  url.searchParams.set('maxKeys', '50');

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`List failed: ${response.status}`);
  }

  return z.array(objectInfoSchema).parse(await response.json());
};
```

Fields are optional because non-recursive S3 listings return `{ prefix }` entries and `DiskHelper` returns no `etag`. `maxKeys`, when set, must be a positive integer (`422` otherwise).

## Delete an object

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

export const deleteInvoice = async (opts: { objectName: string }): Promise<boolean> => {
  const response = await fetch(`/assets/objects/${encodeURIComponent(opts.objectName)}`, {
    method: HTTP.Methods.DELETE,
  });

  if (!response.ok) {
    throw new Error(`Delete failed: ${response.status}`);
  }

  const { success } = z.object({ success: z.boolean() }).parse(await response.json());

  return success;
};
```

Deletion is idempotent: missing objects still return `200`. With `metaLink` on, matching MetaLink rows are deleted before the response returns.

## Sync a MetaLink record

`PUT /assets/meta-links/{objectName}` (registered only when `metaLink` is enabled) stats the object and refreshes every row for `(bucketName, objectName)`, or creates one row if none exists. It returns `{ success, action, count, metaLink, metaLinks }` where `action` is `'refreshed'` or `'created'` and `metaLink` is `metaLinks[0]`.

- **Refreshes all rows:** Updates `mimetype`, `size`, `etag`, and `isSynced: true`, preserving each row's `storageType` and labels (`variant`, `principalType`, `principalId`, `sequence`).
- **With `createMetaLink`:** Leaves `link` and `metadata` untouched on refresh; calls your hook when creating a missing row.
- **Without `createMetaLink`:** Updates `link` and stat columns in one query, then merges `metadata` per row (stat keys win; existing keys survive). A concurrent write to `metadata` between those two queries is lost.

## Enable MetaLink tracking

Bind `BaseMetaLinkModel` and `BaseMetaLinkRepository` to your datasource, and re-export `BaseMetaLinkModel.schema` from your Drizzle migration schema (`BaseMetaLinkModel` sets `migration: { use: false }`, and IGNIS generates no migrations):

```ts
import { repository } from '@venizia/ignis';
import { BaseMetaLinkModel, BaseMetaLinkRepository } from '@venizia/ignis/static-asset';
import { PostgresDataSource } from '#src/datasources';

export const metaLinkTable = BaseMetaLinkModel.schema;

@repository({ model: BaseMetaLinkModel, dataSource: PostgresDataSource })
export class MetaLinkRepository extends BaseMetaLinkRepository {}
```

`drizzle-kit` generates the `MetaLink` table with five indexes: `bucketName`, `objectName`, `storageType`, `isSynced`, and `(principalType, principalId, sequence)`.

> [!IMPORTANT]
> The MetaLink contract checks only the **select row** shape. Any extra column you add to a custom table must be nullable or carry a default, or the component's default insert fails at runtime without a custom `createMetaLink` hook.

Register `this.repository(MetaLinkRepository)` **before** resolving it in `preConfigure()`:

```ts
import { Authentication, BaseApplication, BindingKey } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
import { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import { StaticAssetComponent, type TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';
import { MetaLinkRepository } from '#src/repositories/meta-link.repository';

export abstract class Application extends BaseApplication {
  override preConfigure(): void {
    this.repository(MetaLinkRepository);

    const options: TStaticAssetComponentOptions = {
      uploads: {
        basePath: '/uploads',
        bucket: 'uploads',
        helper: new BunS3Helper({
          accessKey: AppEnvs.getRequired('APP_ENV_S3_ACCESS_KEY'),
          secretKey: AppEnvs.getRequired('APP_ENV_S3_SECRET_KEY'),
          endpoint: { default: AppEnvs.getRequired('APP_ENV_S3_ENDPOINT') },
        }),
        auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
        serverUpload: { use: true },
        directUpload: { use: false },
        metaLink: {
          use: true,
          repository: this.get({
            key: BindingKey.build<MetaLinkRepository>({ key: 'repositories.MetaLinkRepository' }),
          }),
        },
      },
    };

    this.component(StaticAssetComponent, { options });
  }
}
```

### Custom MetaLink table

Place the table in any PostgreSQL schema or name as long as its row matches `BaseMetaLinkModel`'s columns, and pass `typeof table` to `TStaticAssetComponentOptions`:

```ts
import { model } from '@venizia/ignis';
import {
  ModelFactory,
  PostgresIdEnricher,
  PostgresTzEnricher,
} from '@venizia/ignis-connectors/postgres';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';
import { boolean, integer, jsonb, pgSchema, text } from 'drizzle-orm/pg-core';

const commerceSchema = pgSchema('commerce');

export const commerceMetaLinkTable = commerceSchema.table('MetaLink', {
  ...PostgresIdEnricher.generateColumnDefs({ id: { dataType: 'string' } }),
  ...PostgresTzEnricher.generateColumnDefs(),
  bucketName: text('bucket_name').notNull(),
  objectName: text('object_name').notNull(),
  link: text().notNull(),
  mimetype: text().notNull(),
  size: integer().notNull(),
  etag: text(),
  metadata: jsonb().$type<Record<string, unknown>>(),
  storageType: text('storage_type').notNull(),
  isSynced: boolean('is_synced').notNull().default(false),
  variant: text(),
  sequence: integer().notNull().default(0),
  principalType: text('principal_type'),
  principalId: text('principal_id'),
});

@model()
export class CommerceMetaLink extends ModelFactory.defineEntity({
  table: commerceMetaLinkTable,
}) {}

export type TCommerceAssetOptions = TStaticAssetComponentOptions<typeof commerceMetaLinkTable>;
```

### Custom MetaLink creation

Provide `metaLink.createMetaLink` to replace the default insert:

```ts
import { StorageTypes } from '@venizia/ignis-helpers';
import type { BaseMetaLinkRepository, TMetaLinkConfig } from '@venizia/ignis/static-asset';

export const buildMetaLink = (opts: {
  repository: BaseMetaLinkRepository;
}): { use: true } & TMetaLinkConfig => {
  return {
    use: true,
    repository: opts.repository,
    createMetaLink: ({ uploadResult, fileStat, labels }) => {
      return opts.repository.create({
        data: {
          bucketName: uploadResult.bucket.name,
          objectName: uploadResult.object.key,
          link: uploadResult.link,
          mimetype: fileStat.metadata?.mimetype ?? uploadResult.object.contentType,
          size: fileStat.size,
          etag: fileStat.etag,
          storageType: StorageTypes.BUN_S3,
          isSynced: true,
          principalId: labels.principalId,
          principalType: labels.principalType,
          variant: labels.variant,
          sequence: labels.sequence,
        },
      });
    },
  };
};
```

### Query MetaLink records

Always pass a `limit` to `repository.find`:

```ts
import type { BaseMetaLinkRepository } from '@venizia/ignis/static-asset';

export const findUserFiles = async (opts: {
  repository: BaseMetaLinkRepository;
  principalId: string;
}) => {
  return opts.repository.find({
    filter: {
      where: { principalType: 'user', principalId: opts.principalId },
      limit: 50,
    },
  });
};
```

## Share one bucket between entries

Set `keyPrefix` on each entry to isolate folders in one bucket, and disable individual routes with `routes.<key>: { use: false }`:

```ts
import { Authentication } from '@venizia/ignis';
import type { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const buildTenants = (opts: { storage: BunS3Helper }): TStaticAssetComponentOptions => {
  const auth = { authenticate: { strategies: [Authentication.STRATEGY_JWT] } };

  return {
    tenantA: {
      basePath: '/tenant-a/assets',
      helper: opts.storage,
      bucket: 'shared-uploads',
      keyPrefix: 'tenant-a',
      auth,
      serverUpload: { use: true },
      directUpload: { use: false },
      metaLink: { use: false },
      routes: { deleteObject: { use: false } },
    },
    tenantB: {
      basePath: '/tenant-b/assets',
      helper: opts.storage,
      bucket: 'shared-uploads',
      keyPrefix: 'tenant-b',
      auth,
      serverUpload: { use: true },
      directUpload: { use: false },
      metaLink: { use: false },
    },
  };
};
```

- Keys outside `tenant-a/` return `404` before calling storage (indistinguishable from missing keys), and `listObjects` stays inside the prefix.
- Default uploads land under `tenant-a/` automatically; a custom `objectKey` outside scope returns `400 core.static_asset.object_key_out_of_scope` (never rewritten). Without `objectKey`, original filenames stay one segment (no `/`).
- Entries on one bucket can share `pendingPrefix` for `directUpload` when their `keyPrefix` values are distinct and disjoint from `pendingPrefix` ([`keyPrefix`](./api#keyprefix)).

## See also

- [Server upload](./server-upload) - upload files through your app.
- [Direct upload](./direct-upload) - upload straight to S3 with validation and commit.
- [Configuration reference](./api) - full route table, options, and storage helper contract.
