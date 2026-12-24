---
title: Static Asset Component - Security
description: Default open surfaces of StaticAssetComponent and how to lock them down - entry auth, publicRead, direct-upload policies, pinned validation, pending prefix isolation, and served content headers.
---

# Security

What stays open when you add a `StaticAssetComponent` entry, and which controls close each gap? Leaving file routes unguarded turns your API into a public file server - like unlocking a warehouse door and hoping nobody walks in.

## What is open by default

| Surface | Default | Close it with |
|---|---|---|
| Every built-in route | **Open** to anyone | [`auth`](#authentication-and-authorization) on the entry |
| `listObjects` under `publicRead` | **Private** | No action needed |
| Commit token | Commits only for its owner | [`resolvers.owner`](#the-owner-in-the-token) (required) |
| Pending objects from direct upload | Remain until deleted | A bucket [lifecycle rule](#clean-up-the-pending-prefix) |
| Validated file on an unversioned bucket | Pinned by ETag (MD5 for plain uploads) | [Bucket versioning](#the-pin-binds-the-token-to-the-content) |

Each entry serves one bucket. No route lists, creates, or deletes buckets, so bucket management is never exposed.

## Authentication and authorization

Set `auth` on the entry to guard **every** built-in route, including direct-upload and validation routes.

```ts
import { Authentication, AuthorizationActions } from '@venizia/ignis';
import { DiskHelper } from '@venizia/ignis-helpers';
import type { TStaticAssetComponentOptions } from '@venizia/ignis/static-asset';

export const options: TStaticAssetComponentOptions = {
  documents: {
    basePath: '/documents',
    bucket: 'documents',
    helper: new DiskHelper({ basePath: './app_data' }),
    auth: {
      authenticate: { strategies: [Authentication.STRATEGY_JWT] },
      authorize: { action: AuthorizationActions.READ, resource: 'document' },
    },
    serverUpload: { use: true },
    directUpload: { use: false },
    metaLink: { use: false },
    routes: {
      deleteObject: {
        use: true,
        authorize: { action: AuthorizationActions.DELETE, resource: 'document' },
      },
      downloadObjectByName: { use: true, authenticate: { skip: true } },
    },
  },
};
```

- `auth.authenticate` takes `{ strategies, mode }`; `auth.authorize` takes one authorization spec or a list.
- A route's own `authenticate` or `authorize` in `routes.<key>` **replaces** the entry's value field by field.
- `{ skip: true }` opens that route: `authenticate: { skip: true }` drops both authentication and authorization, while `authorize: { skip: true }` drops authorization only. Do not set `authenticate: { skip: true }` on direct-upload routes when relying on `auth` instead of `directUpload.authorize`.
- Without `auth`, routes have no authentication. The component never guesses a strategy.
- Register an authorization enforcer before using `authorize`: a route that declares a spec with no registered enforcer refuses requests unless the authorization component sets `defaultDecision` to `allow`.

### `publicRead`

`auth.publicRead: { use: true }` leaves reading a single object unauthenticated so browsers can render images without a token.

| Route | With `publicRead: { use: true }` |
|---|---|
| `getObjectByName` | Open |
| `downloadObjectByName` | Open |
| `listObjects` | **Still guarded** (listing a bucket is not reading one object) |
| All other routes | Still guarded |

`publicRead` is a default. Any route that sets its own `authenticate` or `authorize` keeps its override.

## Direct upload

### One key per policy

A POST policy signs the exact pending key (`<pendingPrefix><keyPrefix><uuid>/<fileName>`) and includes it in `formData`. A client cannot reuse one policy for a second object, regardless of policy lifetime. Final keys never appear in any policy, so clients cannot overwrite committed objects.

### The commit token

The token is a Base64URL-encoded JSON payload plus an HMAC-SHA256 signature separated by `.` over `{ bucket, object, expiresAt, owner, metadata, stage, pin? }`. It is signed, not encrypted: clients can decode it, so `metadata` must hold no secrets.

Verification runs before any storage call and checks that the object key sits under this entry's `pendingPrefix + keyPrefix` and `bucket`. A forged or wrong-scope token fails without a storage round trip, preventing name probing and timing leaks.

| The token proves | The token does **not** prove |
|---|---|
| A policy was issued for this key to this owner | That the holder is still allowed to use direct upload |
| The grant has not expired | That the bytes are safe (only that your check passed) |
| Nobody modified the key, bucket, owner, metadata, or pin | That the file passed validation (unless `stage` is `'validated'`) |
| When validated: the read content matches what commits | |

### The owner in the token

`directUpload.resolvers.owner` is required. The policy route signs the resolved owner into the token; `upload-validate` and `upload-commit` reject any other caller with `400` `core.static_asset.invalid_commit_token`, the same response a forged token receives.

### A token commits once

A POST policy remains valid until `expires.upload` passes, so a client can post to the pending key again after committing. `commit` checks whether the destination key already exists and rejects overwrites with `409` `core.static_asset.upload_already_committed`.

### `authorize` guards every direct-upload route

`upload-policy`, `upload-validate`, and `upload-commit` call `directUpload.authorize` before anything else and return `403` `core.static_asset.upload_not_authorized` on `false`. You may omit `directUpload.authorize` only when `auth` authenticates or authorizes; otherwise startup throws.

The route's JSON schema validator runs before `authorize`, so malformed request bodies return `422` before unauthorized callers receive `403`.

### An unvalidated file never commits

When `directUpload.validation` is on, `commit` accepts only the validated token returned by `upload-validate`. Passing the policy's issued token fails with `422` `core.static_asset.upload_not_validated`. `commit` never runs your validation handler.

### The pin binds the token to the content

Checking a pending object and copying whatever exists later leaves a TOCTOU gap where an uploader can swap the file between validation and commit. The validated token closes this gap: `validate` stats the object, builds a pin, reads the file through that pin, and signs the pin into the returned `commitToken`.

- **What the pin contains:** the exact `versionId` when the bucket returns a real version (not missing, empty, or `'null'`), otherwise the `etag`.
- **Where the pin is checked:** every `file.stream()` read during validation and the server-side copy during `commit` send `versionId`/`sourceVersionId` or `ifMatch`. If the object changed or vanished, the call fails with `409` `core.static_asset.upload_changed` and copies nothing.
- **Re-validating:** validating an issued or validated token pins whatever exists at that moment and runs the handler on it.

> [!WARNING]
> On a bucket without versioning, the pin is the ETag (an MD5 hash for a plain single-part upload). A crafted MD5 collision is a theoretical bypass. If validation acts as a malware gate, enable bucket versioning so the pin binds to an exact version ID.

With bucket versioning enabled, overwritten or deleted pending objects remain as noncurrent versions. Add a bucket lifecycle rule that expires noncurrent versions and delete markers under `pendingPrefix` alongside the [pending expiry rule](#clean-up-the-pending-prefix).

### The pending prefix

Direct uploads land under `pendingPrefix` (default `pending/`) and move to their final key at commit. Routes must never serve unchecked pending objects. Two startup-enforced rules isolate them:

- `keyPrefix` is **required** with `directUpload`. Every route rejects keys outside it.
- `directUpload.pendingPrefix` must be **disjoint** from `keyPrefix`: neither may start with the other.

For example, `keyPrefix: 'products/'` with `pendingPrefix: 'products/pending/'` fails startup because pending objects would sit inside the served scope. Likewise, `keyPrefix: 'pending/imports/'` collides with the default `pending/`.

This check runs within a single entry. When multiple entries share one bucket, keep every entry's `keyPrefix` disjoint from every other entry's `pendingPrefix`.

| `pendingPrefix` rule | Start-up error |
|---|---|
| Non-empty, ends with `/`, every segment passes `isValidSegment()` | `directUpload.pendingPrefix must be one or more valid key segments, each followed by a slash` |
| Neither `pendingPrefix` nor `keyPrefix` starts with the other | `directUpload.pendingPrefix and keyPrefix must not contain one another` |

Each error is prefixed with the entry's controller name and includes the offending values. A commit token signed by another entry with the same `secretKey` is still refused because `commit` verifies both `bucket` and `pendingPrefix + keyPrefix`.

## Served content

The component derives the response `Content-Type` from the object key name, never from the uploader or storage metadata:

- Only types in `StaticAssetContentTypes.RENDERABLE` render inline: common images, video, audio, `application/pdf`, `text/plain`, and `text/csv` (full list in [Served content type](./api#served-content-type)). Everything else is served as `application/octet-stream` with `Content-Disposition: attachment`.
- `image/svg+xml` is excluded because SVG executes script on the API origin (stored XSS).
- Every streamed response includes `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
- No storage metadata headers are copied to the response. `ETag` and `Last-Modified` come from `helper.getStat()`.
- `downloadObjectByName` always sends `Content-Disposition: attachment`. Disable `getObjectByName` (`routes.getObjectByName: { use: false }`) to force all reads as attachments.

## Rate-limit `upload-policy`

A policy is a write credential. Attach rate-limit middleware to `routes.uploadPolicy` - route middleware runs before the handler and before `directUpload.authorize`.

```ts
import type { TStaticAssetRoutes } from '@venizia/ignis/static-asset';
import type { MiddlewareHandler } from 'hono';

export const buildRoutes = (opts: { rateLimit: MiddlewareHandler }): TStaticAssetRoutes => {
  return {
    uploadPolicy: { use: true, middleware: [opts.rateLimit] },
  };
};
```

Share the rate-limit store across instances if you run more than one server process.

## Clean up the pending prefix

Abandoned uploads, replaced files, and uncommitted objects stay under `pendingPrefix` (`pending/` by default). Configure a bucket lifecycle rule to expire objects under that prefix (for example, after one day).

- Set the lifecycle rule **longer** than `expires.commit` (or `expires.upload` when `expires.commit` is unset) so objects do not expire while a commit token is still valid.
- Keep `expires.upload` short (only the time to post bytes) and give users more time with `expires.commit`.
- Because `keyPrefix` and `pendingPrefix` are disjoint, the rule never touches committed objects. Multiple entries on one bucket can share `pending/` and one lifecycle rule because each entry's pending keys nest under `<pendingPrefix><keyPrefix>`.
- If your post-commit work fails after `commit` succeeds, remove the final object in your service (see [Use from a service](./direct-upload#use-from-a-service)).

## Private storage endpoints

SigV4 includes `host` in the signature, so signed URLs cannot be rewritten after signing. When the server reaches S3 over an internal address, set both `endpoint.default` (internal) and `endpoint.public` (browser-reachable) on `BunS3Helper`.

## Scope a shared bucket

`keyPrefix` confines an entry to one prefix of a shared bucket. Object routes return `404` for keys outside it before calling storage, `listObjects` narrows or returns `[]` without calling storage, and commit tokens from another entry using the same `secretKey` cannot cross into it.

## See also

- [Configuration reference](./api) - every option, route, and header
- [Error reference](./errors) - catalogued error codes and start-up refusals
- [Direct upload](./direct-upload) - end-to-end flow, validation, and service usage
