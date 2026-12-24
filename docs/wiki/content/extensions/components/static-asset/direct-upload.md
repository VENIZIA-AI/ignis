---
title: Static Asset Component - Direct Upload
description: Upload files straight from the browser to S3 with signed POST policies, optional pinned validation, and single-use commits from a route or service.
---

# Direct Upload

**How do users upload large files or unverified imports without buffering every byte in your application server?** `directUpload` signs a one-key S3 POST policy so the browser uploads straight to storage, optionally validates the pinned bytes once, and commits the object to its final key.

Picture a warehouse loading dock: the office signs a gate pass for one staging bay, the truck unloads straight into staging, an inspector checks the cargo, and only accepted freight moves into inventory. Your app signs the pass and checks the result, while file bytes bypass your process.

```ts
import { Authentication } from '@venizia/ignis';
import { AppEnvs, SizeUnits } from '@venizia/ignis-helpers';
import type { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const buildUploads = (opts: { storage: BunS3Helper }): TStaticAssetComponentOptions => {
  return {
    uploads: {
      basePath: '/uploads',
      bucket: 'uploads',
      keyPrefix: 'files/',
      helper: opts.storage,
      auth: { authenticate: { strategies: [Authentication.STRATEGY_JWT] } },
      serverUpload: { use: false },
      metaLink: { use: false },
      directUpload: {
        use: true,
        secretKey: AppEnvs.getRequired('APP_ENV_UPLOAD_SECRET'),
        maxSize: { value: 100, unit: SizeUnits.MEGABYTE },
        validation: { use: false },
        resolvers: {
          owner: ({ context }) => {
            return String(context.get(Authentication.CURRENT_USER).userId);
          },
        },
      },
    },
  };
};
```

> [!WARNING]
> Object routes stay **open** until you set `auth` on the entry. Direct upload refuses to start unless either `auth` guards routes or you provide `directUpload.authorize`.

Four requirements are enforced at compile time and startup:

- **`BunS3Helper`:** Signed POST policies are S3-only; `DiskHelper` is refused.
- **`bucket`:** Every policy binds one bucket; callers never choose buckets in URLs.
- **`keyPrefix`:** Keeps pending objects outside served routes ([The pending prefix](./security#the-pending-prefix)).
- **`resolvers.owner`:** Signs each commit token to one owner and rejects any other caller.

Direct upload registers `POST /upload-policy`, `POST /upload-validate` (when `validation` is enabled), and `POST /upload-commit`, each removable via `routes`. Multipart/resumable uploads are not built in; run malware scanning inside `validation.handler` with bucket versioning enabled.

## The flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Your app
  participant S as S3 storage
  B->>A: POST /upload-policy
  A-->>B: postURL, formData, objectName, commitToken (issued)
  B->>S: POST postURL (formData + file)
  B->>A: POST /upload-validate (issued token)
  A->>S: stat pending object, pin, stream once
  A-->>B: isValid, issues, commitToken (validated)
  B->>A: POST /upload-commit (validated token)
  A->>S: conditional copy to final key, remove pending
  A-->>B: object, owner, metadata, link, metaLink
```

1. **Policy:** Returns one signed POST policy and `issued` `commitToken` per file targeting `<pendingPrefix><keyPrefix><uuid>/<fileName>`.
2. **Post to S3:** Browser uploads directly to storage; zero bytes touch your server.
3. **Validate (optional):** Streams the pinned pending file once. Valid files receive a new `validated` `commitToken`; invalid files get no token (fix and request a **new policy**).
4. **Commit:** Storage never notifies your backend, so commit copies the pending object to its final key (`<keyPrefix><uuid>/<fileName>`) and writes MetaLink if enabled. With `validation` on, commit rejects `issued` tokens (`422 core.static_asset.upload_not_validated`).

## The browser, step by step

```ts
import { HTTP } from '@venizia/ignis-helpers/common';
import { z } from 'zod';

const uploadPolicySchema = z.object({
  postURL: z.string(),
  formData: z.record(z.string(), z.string()),
  objectName: z.string(),
  commitToken: z.string(),
  expiresAt: z.string(),
});

const validateAnswerSchema = z.object({
  isValid: z.boolean(),
  issues: z.array(z.unknown()),
  commitToken: z.string().optional(),
});

type TUploadPolicy = z.infer<typeof uploadPolicySchema>;

export const requestPolicy = async (opts: {
  basePath: string;
  file: File;
  token: string;
}): Promise<TUploadPolicy> => {
  const response = await fetch(`${opts.basePath}/upload-policy`, {
    method: HTTP.Methods.POST,
    headers: {
      [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_JSON,
      [HTTP.Headers.AUTHORIZATION]: `Bearer ${opts.token}`,
    },
    body: JSON.stringify({
      files: [{ fileName: opts.file.name, contentType: opts.file.type, size: opts.file.size }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Policy request failed: ${response.status}`);
  }

  const [policy] = z.array(uploadPolicySchema).min(1).parse(await response.json());

  return policy;
};

export const postToStorage = async (opts: { policy: TUploadPolicy; file: File }): Promise<void> => {
  const form = new FormData();

  for (const [fieldName, fieldValue] of Object.entries(opts.policy.formData)) {
    form.append(fieldName, fieldValue);
  }

  // Must be last: S3 ignores form fields after `file`.
  form.append('file', opts.file);

  const response = await fetch(opts.policy.postURL, { method: HTTP.Methods.POST, body: form });

  if (!response.ok) {
    throw new Error(`Storage refused upload: ${response.status}`);
  }
};

export const validateAndCommit = async (opts: {
  basePath: string;
  policyToken: string;
  token: string;
  productId: string;
}): Promise<Response | undefined> => {
  const headers = {
    [HTTP.Headers.CONTENT_TYPE]: HTTP.HeaderValues.APPLICATION_JSON,
    [HTTP.Headers.AUTHORIZATION]: `Bearer ${opts.token}`,
  };

  const validateResponse = await fetch(`${opts.basePath}/upload-validate`, {
    method: HTTP.Methods.POST,
    headers,
    body: JSON.stringify({ commitToken: opts.policyToken }),
  });

  if (!validateResponse.ok) {
    throw new Error(`Validate request failed: ${validateResponse.status}`);
  }

  const answer = validateAnswerSchema.parse(await validateResponse.json());

  if (!answer.isValid || answer.commitToken === undefined) {
    return undefined;
  }

  return fetch(`${opts.basePath}/upload-commit`, {
    method: HTTP.Methods.POST,
    headers,
    body: JSON.stringify({
      commitToken: answer.commitToken,
      principalType: 'Product',
      principalId: opts.productId,
      sequence: 0,
    }),
  });
};
```

- **`fileName`:** Must be one valid key segment (no `/`, `\`, `..`, leading dot, shell/control characters, max 255 UTF-8 bytes; invalid names fail with `400 core.static_asset.object_name_invalid` and are never sanitized).
- **Form rules:** Append `file` last and never edit `formData.key`.
- **Commit labels:** `principalType`, `principalId`, `variant`, and integer `sequence` ride the JSON body (query strings are ignored; `folderPath` is not accepted because the key is fixed at policy time). Try the runnable demo at [`/direct-upload-demo.html`](/direct-upload-demo.html).

> [!WARNING]
> Commit labels are untrusted client input: a caller can send another user's `principalId`. Never authorize from labels; use `owner` and signed `metadata` returned by `commit`.

## Validation

Build `directUpload.validation` with `StaticAssetValidation.define`. You supply `issueSchema` (shape of one issue for TypeScript and OpenAPI) and `handler`; the component owns `POST /upload-validate`, auth, pinning, and commit enforcement.

```ts
import { z } from '@hono/zod-openapi';
import { StaticAssetValidation } from '@venizia/ignis/static-asset';

const CellIssueSchema = z.object({
  sheet: z.string(),
  row: z.number().int(),
  column: z.string(),
  code: z.string(),
  message: z.string(),
});

export const buildWorkbookValidation = (opts: {
  checkWorkbook: (opts: {
    key: string;
    size: number;
    stream: ReadableStream<Uint8Array>;
    owner: string;
    metadata: Record<string, string>;
  }) => Promise<Array<z.infer<typeof CellIssueSchema>>>;
}) => {
  return StaticAssetValidation.define({
    issueSchema: CellIssueSchema,
    handler: async ({ file, owner, metadata }) => {
      const stream = await file.stream();
      const issues = await opts.checkWorkbook({
        key: file.key,
        size: file.size,
        stream,
        owner,
        metadata,
      });

      return { isValid: issues.length === 0, issues };
    },
  });
};
```

`handler` receives `{ file, owner, metadata }`, where `file` is a `StaticAssetPinnedFile` exposing `key`, `size`, and `stream({ range? })` (inclusive `end`).

**Pinning:** `validate` stats the pending object and pins `versionId` (when bucket versioning is active and non-`null`) or `etag` (storage reporting no ETag fails validate). Every `file.stream()` read and the final `commit` copy verify that pin; overwriting or deleting the pending object in between fails with `409 core.static_asset.upload_changed` and copies nothing ([The pin binds the token to the content](./security#the-pin-binds-the-token-to-the-content)).

Contract highlights ([full status table](./errors#the-statuses-of-upload-validate)):

- Invalid files return `200` with `{ isValid: false, issues }` and no `commitToken`; valid files return `{ isValid: true, issues: [], commitToken }` keeping the incoming expiry.
- `upload-validate` does not consume the token or move the object; re-validating pins current content, while re-uploading requires a new policy.
- Batch `upload-policy` returns one token per file; validate and commit one token at a time.
- Commit never re-runs validation; with `validation` on, an `issued` token fails with `422 core.static_asset.upload_not_validated`.

## Who commits, and with which token

| `directUpload.validation` | `routes.uploadCommit` | Routes registered | Token `commit` accepts | Who commits |
|---|---|---|---|---|
| `{ use: false }` | On (default) | `upload-policy`, `upload-commit` | `issued` | Browser |
| `{ use: true, ... }` | On (default) | `upload-policy`, `upload-validate`, `upload-commit` | `validated` | Browser |
| `{ use: true, ... }` | `{ use: false }` | `upload-policy`, `upload-validate` | `validated` | Your service |
| `{ use: false }` | `{ use: false }` | `upload-policy` | `issued` | Your service |

- **`routes.uploadValidate: { use: false }` with `validation` on:** No HTTP route mints a `validated` token, so call `commitService.validate({ token, owner })` then `commitService.commit({ token: validatedToken, owner })` from your service.
- **Missing pending object:** A `validated` token returns `409 core.static_asset.upload_changed`; an unpinned `issued` token returns `404 core.storage.object_not_found`.
- **Uncommitted uploads:** Remain under `pendingPrefix` (even after `upload-validate`) with no MetaLink row until your bucket lifecycle rule deletes them ([Clean up the pending prefix](./security#clean-up-the-pending-prefix)).

## Use from a service

For every entry with `directUpload` enabled, `StaticAssetComponent` binds the same service instances its routes use:

- `StaticAssetUploadPolicyService` at `StaticAssetBindingKeys.policyService({ name })` -> `issuePolicies({ files, owner, context? })`
- `StaticAssetUploadCommitService` at `StaticAssetBindingKeys.commitService({ name })` -> `verify({ token, owner })`, `validate({ token, owner })`, `commit({ token, owner, labels?, destination? })`

`name` is the entry key in `TStaticAssetComponentOptions` (`'orderImport'`), not the controller name. The HTTP body field is `commitToken`, while the service parameter is `token` ([full service reference](./api#binding-keys-and-services)).

> [!WARNING]
> `policyService.issuePolicies` does **not** run `directUpload.authorize`, `resolvers.metadata`, or `directUpload.maxFiles` - those belong to `POST /upload-policy`. Direct callers enforce their own authorization, file count limits, and metadata checks, and must pass `context` when `maxSize` is a resolver. `verify`, `validate`, and `commit` always check signature, expiry, owner, bucket, and pending scope.

Disable `routes: { uploadCommit: { use: false } }` when your server decides acceptance. Because `commit` moves the file outside `pending/`, delete the final key if your downstream database save fails:

```ts
import { BaseService, BindingKey, inject } from '@venizia/ignis';
import type { IStorageHelper } from '@venizia/ignis-helpers';
import { StaticAssetBindingKeys } from '@venizia/ignis/static-asset';
import type { StaticAssetUploadCommitService } from '@venizia/ignis/static-asset';

export abstract class OrderImportService extends BaseService {
  constructor(
    @inject({ key: StaticAssetBindingKeys.commitService({ name: 'orderImport' }) })
    private assetCommit: StaticAssetUploadCommitService,
    // Replace 'helpers.AssetStorage' with the key your app bound the helper under.
    @inject({ key: BindingKey.build<IStorageHelper>({ key: 'helpers.AssetStorage' }) })
    private storage: IStorageHelper,
  ) {
    super({ scope: OrderImportService.name });
  }

  protected abstract saveImport(opts: { link: string; userId: string }): Promise<void>;

  async accept(opts: { commitToken: string; userId: string }): Promise<void> {
    const committed = await this.assetCommit.commit({
      token: opts.commitToken,
      owner: opts.userId,
      labels: { principalType: 'OrderImport', principalId: opts.userId },
    });

    try {
      await this.saveImport({ link: committed.link, userId: opts.userId });
    } catch (error) {
      // File now lives at its final key, outside the pending lifecycle rule.
      try {
        await this.storage.removeObject({ bucket: committed.bucket, object: committed.object });
      } catch (cleanupError) {
        this.logger
          .for('accept')
          .warn(
            'Failed to clean up committed object | key: %s | error: %s',
            committed.object.key,
            cleanupError,
          );
      }

      throw error;
    }
  }
}
```

If MetaLink row creation fails inside `commit`, `commit` still resolves with `metaLink: { error: 'META_LINK_CREATE_FAILED' }` because the object is already committed and pending cleanup has run.

## Resolvers

`directUpload.resolvers` configures required `owner` (every direct-upload route), optional `metadata` (policy route, per file), and optional `commit.destination` (commit time):

```ts
import { Authentication } from '@venizia/ignis';
import { AppEnvs, SizeUnits } from '@venizia/ignis-helpers';
import { HTTP } from '@venizia/ignis-helpers/common';
import { getError } from '@venizia/ignis-helpers/core';
import type { TStaticAssetDirectUploadOptions } from '@venizia/ignis/static-asset';

export const buildDirectUpload = (opts: {
  findOrderOwner: (opts: { orderId: string }) => Promise<string | undefined>;
}): { use: true } & TStaticAssetDirectUploadOptions => {
  return {
    use: true,
    secretKey: AppEnvs.getRequired('APP_ENV_UPLOAD_SECRET'),
    maxSize: { value: 100, unit: SizeUnits.MEGABYTE },
    validation: { use: false },
    resolvers: {
      owner: ({ context }) => {
        return String(context.get(Authentication.CURRENT_USER).userId);
      },
      // Verify untrusted client hints before signing them into the token.
      metadata: async ({ context, file }) => {
        const orderId = file.metadata?.orderId ?? '';
        const ownerId = await opts.findOrderOwner({ orderId });
        const callerId = String(context.get(Authentication.CURRENT_USER).userId);

        if (ownerId !== callerId) {
          throw getError({
            message: 'Not your order',
            statusCode: HTTP.ResultCodes.RS_4.Forbidden,
          });
        }

        return { orderId };
      },
      commit: {
        destination: ({ metadata, file }) => {
          return { key: `files/${metadata.orderId}/${file.fileName}` };
        },
      },
    },
  };
};
```

### Who owns an upload

`resolvers.owner` signs the caller at policy time and checks the caller at validate and commit. Any mismatch returns `400 core.static_asset.invalid_commit_token` - the same error as a forged token - leaking nothing about other users' uploads.

### Signed metadata

`resolvers.metadata` returns `Record<string, string>` (max 1024 bytes of JSON; exceeding it returns `400 core.static_asset.upload_metadata_invalid`). Client `files[].metadata` is untrusted input; only the resolver's return value is signed, and sending `metadata` when no resolver is configured fails with `400 core.static_asset.upload_metadata_invalid`. Signed metadata appears on `verify`, `validation.handler`, `commit`, and inside MetaLink `metadata.app`.

> [!WARNING]
> Commit tokens are signed, not encrypted. Clients can read every field in `metadata`; never store secrets in it.

### Final key

Default commit strips `pendingPrefix` (`<keyPrefix><uuid>/<fileName>`). Override via `resolvers.commit.destination` or `commit({ destination })` (the service parameter wins). Out-of-scope keys fail with `400 core.static_asset.object_key_out_of_scope`; invalid keys fail with `400 core.static_asset.object_name_invalid`.

### A commit is single-use

Commit runs `HEAD` (`getStat`) on the destination before copying. If an object exists, commit fails with `409 core.static_asset.upload_already_committed` and returns `extra: { object, link }` so retries after a lost response recover the link.

Because a POST policy stays valid until `expires.upload`, this blocks re-posting to the pending key to overwrite a committed object.

The `HEAD` check is not atomic with the copy. Two commits at the same moment, of different tokens whose `resolvers.commit.destination` names the same key, can both succeed, and the last one wins. Keep something unique in the key, as the default does with its UUID folder.

## Options

See [Configuration reference - `directUpload`](./api#directupload) for the full option table. Key defaults:

- **Lifetimes:** `expires.upload` defaults to 15 minutes; `expires.commit` defaults to `expires.upload` (shared by `issued` and `validated` tokens). Set your bucket's `pendingPrefix` lifecycle rule **longer** than `expires.commit`.
- **Dynamic limits:** `maxSize` (required) and `maxFiles` (default `20`) support the same plain value, `Promise`, or per-request resolver forms as [Server upload](./server-upload#a-limit-that-follows-the-request). Resolvers run once per `upload-policy` request after `authorize`; exceeding `maxFiles` returns `422 core.static_asset.upload_too_many_files`.
- **Pending prefix:** `pendingPrefix` defaults to `'pending/'` and must be disjoint from `keyPrefix` ([The pending prefix](./security#the-pending-prefix)).

## Why a policy and not a presigned PUT

A presigned `PUT` binds headers to exact values: `content-length` fixes one byte count and cannot express a ceiling. It is also reusable until expiry and silently overwrites existing keys.

A POST policy signs a JSON document with `["content-length-range", 0, maxBytes]` and an exact pending `key`. The final key never appears in any browser-facing policy, so an intercepted policy cannot replace committed objects.

## Behind a private endpoint

`Host` is inside every AWS SigV4 signature, so a `postURL` signed for an internal host cannot be rewritten for browsers later. Configure both endpoints on `BunS3Helper`:

```ts
import { AppEnvs } from '@venizia/ignis-helpers';
import { BunS3Helper } from '@venizia/ignis-helpers/bun-s3';

export const storage = new BunS3Helper({
  accessKey: AppEnvs.getRequired('APP_ENV_S3_ACCESS_KEY'),
  secretKey: AppEnvs.getRequired('APP_ENV_S3_SECRET_KEY'),
  endpoint: {
    default: AppEnvs.getRequired('APP_ENV_S3_INTERNAL_ENDPOINT'),
    public: AppEnvs.getRequired('APP_ENV_S3_PUBLIC_ENDPOINT'),
  },
});
```

If step 2 (browser `POST` to S3) returns `403`, check in order: bucket CORS rules allowing cross-origin `POST`, file size over `maxSize` (`content-length-range`), modified or reused `formData.key`, or expired `expiresAt`.

## See also

- [Security](./security) - commit tokens, pinning, bucket versioning, rate limiting, and pending cleanup.
- [Configuration reference](./api) - full `directUpload` options and service signatures.
- [Error reference](./errors) - all direct-upload error codes and `upload-validate` statuses.
