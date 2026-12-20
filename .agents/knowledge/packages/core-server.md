---
type: Package
title: core-server
description: "The main IGNIS framework package - the server layer on top of the browser-pure kernel: application lifecycle, connectors, and the built-in components."
resource: packages/core-server
tags: [packages, core-server, framework]
---

<!-- okf:generated:contents start -->
**Contents**

- [Core and the kernel](#core-and-the-kernel)
- [Application lifecycle](#application-lifecycle)
- [Controllers](#controllers)
- [Repository hierarchy](#repository-hierarchy)
- [DataSources and connectors](#datasources-and-connectors)
- [Components](#components)
- [Gotchas](#gotchas)
- [Related](#related)
<!-- okf:generated:contents end -->

`@venizia/ignis` is the main framework package - the top of the dependency chain
(`dev-configs -> inversion -> {filter, helpers} -> kernel -> connectors -> core`). `filter` is
isomorphic and depends on `inversion` only; `kernel` is the browser-pure tree; `boot` is a leaf beside
`kernel` that core does not depend on (an application declares it itself for `AutoArtifacts`). Core is built on Hono for HTTP and
Drizzle ORM for SQL access, with `hono`, `drizzle-orm`, `zod`, `@hono/zod-openapi`, and `jose` as
required peers.

`jose` is required but never loaded at import: the token services reach it through `JoseLoader`
(`components/auth/authenticate/services/jose-loader.ts`, internal, not exported), a string-literal
`import()` cached once per process, so `jose` loads on first use, not at import. The literal keeps `jose` in a compiled binary;
`Modular.load` would not. A failed load is not cached. `AuthenticateComponent` preloads `jose`
at boot when JWT or service options are set, so a missing `jose` fails the boot instead of turning
every token check into a 401. Tests reach the private `importer` seam by bracket
access.

Database clients (`pg`, `postgres`, `@libsql/client`, `typesense`, `meilisearch`)
and `socket.io` are optional peers installed only by apps that need them.

## Core and the kernel

The engine-neutral, browser-pure half of the framework lives in `@venizia/ignis-kernel`: the DI
`Container`, `AbstractApplication` / `RESTApplication`, the base component, controller, datasource,
model, provider, repository and service classes, the `@controller` / `@repository` / `@datasource` /
`@model` decorator layer, `MetadataRegistry`, the binding-key namespaces, and the authentication and
authorization seams. `packages/core-server/src/index.ts` re-exports the kernel barrel wholesale, so
`@venizia/ignis` keeps its published name and its full public surface - no consumer import changed.

Core keeps only what needs node or a server peer: `ServerApplication` and `BaseApplication`, the
gRPC controller tier, the connectors, the built-in components, and the app-error and request-spy
middlewares.

## Application lifecycle

`BaseApplication` (`src/applications/base.ts`) extends `ServerApplication`, which extends the
kernel's `RESTApplication` and `AbstractApplication`. It runs twelve ordered phases:
`staticConfigure`, `preConfigure`, `hydrateSecrets`, `registerDataSources`, `registerComponents`,
`wireSecretRotatables`, `registerControllers`, `postConfigure`, `verifyBindings` (opt-in through
`configs.bootChecks.binding.doVerify`), `setupMiddlewares`, `start`, `executePostStartHooks`.
The full server boot sequence is 16 named steps, ending `postConfigure -> verifyBindings ->
validateScopeFilterSupport`. See [Application lifecycle](/architecture/application-lifecycle.md) for the
full contract.

`IServerApplicationConfigs` adds `host`, `port`, `projectRoot` and `server` on top of the kernel's shape.
`projectRoot` is read by `getProjectRoot()` inside the base constructor (before `preConfigure`), default
`process.cwd()`; an override of the method still wins. The value has real readers since 0.2.0-21:
`getProjectRoot()` calls `Modular.setRoot()`, so optional-peer lookups and the gRPC
adapter's `@connectrpc/connect` resolution happen under `<projectRoot>/node_modules`.
`configs.server` (`idleTimeout` an `IDuration`, read as whole seconds, `maxRequestBodySize` an `ISize`) is spread into
`Bun.serve` by `startBunModule`; unset keys keep Bun's defaults. Override `getServerRuntimeOptions()` for anything beyond those two
keys instead of re-implementing `startBunModule`.

`EnvironmentKeys` (`src/common/environments.ts`) is the env vocabulary, split into what the
framework reads (`APP_ENV_APPLICATION_NAME`, `APP_ENV_APPLICATION_TIMEZONE`,
`APP_ENV_LOGGER_FOLDER_PATH`, `APP_ENV_SERVER_HOST`, `APP_ENV_SERVER_PORT`) and what is a
convention an application reads for itself (the rest - setting them changes nothing).
`APP_ENV_APPLICATION_TIMEZONE` feeds the startup banner line and nothing else (unset, the banner prints `UTC`; the preset `.env.example` sets `UTC` too): no date operation
reads it, since `@venizia/ignis-helpers` stopped setting a dayjs default zone from it (dates take
their zone from `TemporalHelper`'s `timeZone` - see [helpers](/packages/helpers.md)).
`printStartUpInfo` reads every value through those constants at CALL time, not at module load, so
a `.env` the entrypoint loads after importing `base.ts` is still seen. The `APP_ENV_*_DS_*` names
were deleted on 2026-09-11: they fed one log line and selected no datasource.

## Controllers

`BaseRESTController` (`packages/kernel/src/controllers/rest/`) wraps an `OpenAPIHono` router.
Routes can be defined three ways in the same controller: fluent, the preferred form
(`this.bindRoute({ configs }).to({ handler })`), imperative (`this.defineRoute({ configs, handler })`),
or decorator (`@get`, `@post`, `@put`, `@patch`, `@del`). A bindRoute or defineRoute handler infers its
context from the config; a decorated method types it `TContextOf<typeof RouteConfigs.KEY>`. `CRUDControllerFactory.build()`
(`packages/kernel/src/controllers/factory/`) generates a full CRUD controller from an entity and
repository. gRPC controllers (ConnectRPC) are the one controller tier left in core
(`src/controllers/grpc/`) and register through the same `@controller` decorator with
`transport: 'grpc'`. The application port serves Connect and gRPC-Web. Native gRPC is an optional `node:http2`
listener (`GRPCComponent` options `native: { use: true, port }`, peer `@connectrpc/connect-node`): it passes each call
through the application's `fetch` with a `GRPCNativeCallStore` as env, and the RPC route writes the answer on the node
stream. See [Controller system](/architecture/controller-system.md) and [gRPC native port](/architecture/grpc-native-port.md).

## Repository hierarchy

One engine-neutral `AbstractRepository` (`packages/kernel/src/repositories/core/`) extends
`BaseHelper` and resolves the datasource/entity lazily; every verb is abstract. Above it sits one
shared chain per connector paradigm, not per engine. The SQL chain lives in `src/connectors/relational`:
`RelationalBaseRepository -> ReadableRelationalRepository -> PersistableRelationalRepository ->
DefaultRelationalRepository -> SoftDeletableRelationalRepository`. Postgres and SQLite each subclass
that chain one-for-one, rebinding only the two engine-facing type parameters - the postgres binding
is `PostgresBaseRepository -> ReadableRepository -> PersistableRepository -> DefaultCRUDRepository ->
SoftDeletableRepository` (the recommended default is `PersistableRepository` or above). The search
chain in `src/connectors/search` mirrors the shape as `SearchBaseRepository ->
ReadableSearchRepository -> PersistableSearchRepository -> DefaultSearchRepository` and has no
transaction support; `typesense` and `meilisearch` add no repository classes at all, only query
dialects. See [Repository hierarchy](/architecture/repository-hierarchy.md).

Hidden fields (`@model` `properties.hidden`) and default filters (`@model` `query.filter`, e.g. soft
delete) are applied at the SQL/query level by each connector's base repository, not by post-processing
the result.

## DataSources and connectors

The engine-neutral bases live in the kernel; every engine-specific implementation lives under
`src/connectors/`, as two paradigm layers plus four engines: `relational` (engine-neutral SQL) with
`postgres` (drivers node-postgres, postgres-js, PGlite, plus Supabase) and `sqlite` (libsql driver)
on top of it, and `search` (engine-neutral) with `typesense` and `meilisearch` on top of it. The root
barrel re-exports only the `postgres` connector, because it never value-imports a client library;
`relational`, `sqlite`, `search`, `typesense` and `meilisearch` are sub-path exports only
(`@venizia/ignis-connectors/relational`, `/sqlite`, `/search`, `/typesense`, `/meilisearch`), which is what keeps
their client packages optional peers. A datasource's driver is named by passing the driver CLASS to
`@datasource({ driver })`, not a string - a class reference is what actually pulls an optional peer
into a consumer's bundle. `/search` and `/typesense` no longer carry the search controllers - they
come from `@venizia/ignis-connectors/search/controllers` or `/typesense/controllers` - and `RecursiveTreeSQL`
moved from `kernel` to `connectors`; the root still exports it through the postgres alias (see
[connectors](/packages/connectors.md)). DataSources auto-discover their schema from every `@repository` binding that
references them; no manual schema wiring is needed.

## Components

Built-in components live in `src/components/`: `HealthCheckComponent`, `APIReferenceComponent`
(interactive OpenAPI UI, Scalar or Swagger UI - the successor to `SwaggerComponent`, whose deprecated
`Swagger*` aliases are all REMOVED), `AuthenticateComponent` (JWT + Basic strategies), `AuthorizeComponent` (Casbin
RBAC), `RequestTrackerComponent`, `GRPCComponent`, `StaticAssetComponent`, `MailComponent`,
`SocketIOComponent`, and `WebSocketComponent`. The root barrel carries `AuthenticateComponent`,
`AuthorizeComponent`, `HealthCheckComponent`, `RequestTrackerComponent`, `APIReferenceComponent`,
and - through the wholesale kernel re-export, not from `src/components/` - `RESTComponent`;
`GRPCComponent`, `MailComponent`, `SocketIOComponent`, `StaticAssetComponent`, and
`WebSocketComponent` are excluded from the barrel and must be imported from their sub-path
(`@venizia/ignis/grpc`, `/mail`, `/socket-io`, `/static-asset`, `/websocket`).
The mail template engine is a SELF-WRITTEN renderer (`MailTemplateRenderer`, `components/mail/template/renderer.ts`), not Mustache: Mustache resolves keys with `in` (it reaches the prototype), and its partials, lambdas and delimiter changes are attack surface. It reads own properties only, refuses a function value, an object or a list in a text slot (`core.mail.template_invalid`, never `[object Object]`), a malformed template and any partial/comment/delimiter/`&` tag; it has the sections `{{#list}}`, `{{#flag}}`, `{{^flag}}` (item keys resolve against the item, then the outer data) and `missing: 'empty' | 'keep' | 'throw'` (default `'empty'`). `requireValidate` checks the keys outside the sections and names them all; a section key is reported by `validateTemplateData` but never missing. `/mail` needs `bullmq` only when its BullMQ queue executor is used: `BullMQHelper` loads the peer
when it builds a queue or worker, not at import. A compiled binary using that executor passes both
peers - `module` (bullmq) in `IBullMQMailExecutorOpts` and `module` (ioredis) in the Redis helper's own
options - or registers them with `Modular.register({ modules: { ioredis, bullmq } })`. The
executor's `redis` is a READY `IRedisHelper` (single, sentinel or cluster, never options): `BullMQHelper`
duplicates its client per queue and worker and wraps a cluster queue name in a `{hash tag}`, and the
executor never constructs, disconnects or closes the helper - the application owns it. The in-process
executor caps both `options.delay` and its retry delay at the timer maximum (2147483647 ms).
Mail attachments are resolved in ONE place, `MailService.send()` via `MailAttachment.resolve`
(`mail/message/attachment.ts`, internal - not in the `/mail` barrel): every attachment
becomes `content` bytes and loses `path`/`href`/`raw`/`encoding` before any transport sees it.
Nodemailer would otherwise read a `path`, an `href` URL or `raw.path` itself; the old Mailgun
mapping forwarded the `path` string as `data`.
- `path` is read only under the `attachmentRoot` option: both sides go through realpath, the file
  opens with `O_NOFOLLOW | O_NONBLOCK` (a FIFO cannot hang the open), then fstat must say regular
  file. Unset root = every `path` refused. Missing, directory, FIFO, unreadable and escape answer
  ONE message and `400 core.mail.attachment_path_refused` - no existence oracle; the fs reason rides
  in `cause` (development responses only). `href`/`raw` are refused.
- Known limit, documented not fixed: an intermediate directory swapped for a symlink between
  realpath and open is followed. It needs write access inside the root; a portable fix does not exist
  (fd-to-path is `/proc`-only).
- A path attachment defaults `filename` to `basename(path)` and `contentType` to
  `ContentTypeTable.resolve` - nodemailer used to derive both from `path`.
- `maxAttachmentSize` (an `ISize`, default `MailDefaults.MAX_ATTACHMENT_SIZE`, 25 MB, decoded bytes) is ONE
  budget per message (`413 core.mail.attachment_too_large`). A file is sized by fstat, then read
  through the same per-chunk counter with `end` one byte past the budget, so a file grown after
  fstat is still capped. Streams (Node `Readable` or web `ReadableStream`) are counted per chunk;
  the `for await` exit destroys/cancels them - never call `.destroy()` directly, a web stream has none.
  `Uint8Array` is bytes; any other `content` is `400 core.mail.invalid_configuration`.
- A refused send releases EVERY attachment stream (`MailAttachment.release`, in the
  `MailService.send()` catch and in each transport's catch) - otherwise an unread stream keeps its fd.
- `attachmentRoot` (absolute, existing directory) and `maxAttachmentSize` (a positive `ISize`)
  are validated in `MailComponent.createAndBindInstances()`; a bad value fails the boot (500).
- `text`/`html` must be a string, or `null`/`undefined` (absent): `MailMessage.assertText`
  (`mail/message/message.ts`) runs in `MailService.validateMessage()` and in the nodemailer
  transport; `400 core.mail.body_source_refused`. The nodemailer transport also sets nodemailer's
  `disableFileAccess`/`disableUrlAccess` on every send.
- The nodemailer and mailgun transports resolve again with no root and no limit, and the SES MIME
  builder reads with no root: a direct transport call refuses `path` too, but has no size cap. Do
  not give the transports a default limit - a second, smaller cap would reject what the configured
  one allowed.
- `SEND_FAILED`/`BATCH_SEND_FAILED`/`VERIFICATION_FAILED` carry a fixed message; the original
  error goes to `cause` (S-03 - the envelope sends a 4xx ApplicationError's message in production).
`StaticAssetComponent` turns each key of `TStaticAssetComponentOptions` into one generated controller on ONE bucket.
An entry is `{ basePath, name?, bucket, helper, keyPrefix?, rawObjectPath?, link?, auth?, serverUpload,
directUpload, metaLink, routes?, extend? }`. Every switch is a `TToggle<Options>`: `{ use: false }` or
`{ use: true, ...options }`. `serverUpload`, `directUpload`, `metaLink` and `directUpload.validation` are
REQUIRED (a missing one is a type error); `routes`, `auth.publicRead` and `extend` are optional. The only
place `use` is read is `Toggle.isUsed`, which throws on anything but a plain object with its own
boolean `use` (a route entry is read whenever it is not `undefined`). `TToggle` and `Toggle` live in helpers
(`/core`, shared by components and controllers); static-asset re-exports the type only.
`StaticAssetEntry.resolve({ key, entry })` (`component/entry.ts`) is the one place that reads
the toggles, applies the defaults and makes the cross-checks the types cannot (plain JavaScript, a cast, a
custom helper); every boot error is thrown with the entry's name; a refused toggle names the entry and the field
(`[<name>] <field>`, passed to `isUsed`/`pick`). `name` is optional and derived from the
key (`staticAsset` -> `StaticAssetController`). The helper declares its backend: `helper.storageType`
(`StorageTypes.DISK` or `BUN_S3`, from helpers; optional on `IStorageHelper`) replaces the old `storage`
field, and the entry refuses a helper that declares neither. `StaticAssetControllerFactory.build<Schema>({
key, entry, policyService?, commitService? })` resolves the entry itself.
Types and boot both require: `directUpload` on needs a `BunS3Helper` (a POST policy is an S3 feature) AND a
`keyPrefix`, and needs `authorize` unless `auth` authenticates or authorizes. `bucket` is required and never
in a URL (`TValueOrAsyncResolver<string>`, read per request); the four bucket-management routes and
bucket-in-URL mode are gone, and the component never creates a bucket. `rawObjectPath` widens the object
segment to the `{objectName}{.+}` catch-all, and the percent-encoded form keeps working. Routes are strict
(no `isStrict`).
The route table is `controller/routes/table.ts`: each route names a feature (`object`, `serverUpload`,
`directUpload`, `validation`, `metaLink`), `registerRoutes` binds it only when the feature is on and its
`routes.<key>` toggle is not `{ use: false }`. Paths: `POST|GET /objects`, `GET|DELETE /objects/{objectName}`,
`GET /download/{objectName}` (both reads honour `Range`), `PUT /meta-links/{objectName}`,
`POST /upload-policy|/upload-validate|/upload-commit`. A `routes.<key>` override is `{ use: true, ...config }`;
`StaticAssetRouteOptions.readRoute` resolves the auth and hands the rest to `createRoute`.
Every upload limit (`serverUpload.maxSize`, `serverUpload.maxFiles`, `directUpload.maxSize`, `directUpload.maxFiles`) is a `TStaticAssetLimit`: a value, a `Promise`, or a resolver `({ context }) => ...` run once per request before the body (`StaticAssetLimit`, `common/limits.ts`). A resolver that throws sends its own error and nothing is read or stored. More files than `directUpload.maxFiles` is `422 core.static_asset.upload_too_many_files`.
`extend.before` registers before every built-in route (a literal path then wins over the `rawObjectPath`
catch-all; Hono matches in registration order), `extend.after` after every one; they replace
`defineRoutesBefore` and `defineExtraRoutes`.
`serverUpload` takes `maxSize` (an `ISize`), `maxFiles` and ONE naming hook, `objectKey({ bucket, file,
defaultKey })`, which replaces `resolveObjectName` and `extra.normalizeNameFn`; `link` replaces
`extra.normalizeLinkFn`. There is no spool: the multipart body is parsed whole into memory before the first
file is written, so spooling to disk saved nothing. `maxSize` answers `413` with
`core.static_asset.upload_too_large` - one code for both upload paths. The route's body limit (`maxFiles` x
`maxSize` plus framing, `BodyLimits.route`) is route middleware
(`StaticAssetRouteOptions.appendBodyLimit({ middleware, resolve })`, built on `BodyLimits.route` with a resolver), appended AFTER the application's own
`routes.upload` middleware: `@hono/zod-openapi`'s form validator reads the whole body before any handler runs,
so a check in the handler saved no memory. The per-file `buffer.length` check - the authoritative one - stays
in the handler. The handler does not check folders: `BaseStorageHelper.upload` does, and throws
`StorageErrors.FOLDER_PATH_INVALID` / `FOLDER_DEPTH_EXCEEDED` (`core.storage.folder_*`); the old
`core.static_asset.folder_*`, `labels_in_query` and `max_keys_invalid` codes are gone. `listObjects`' `maxKeys`
is parsed by the route schema (a bad value is the standard validation error).
The server upload's default key is `<keyPrefix><folderPath>/<uuid>/<name>` (`objectKeyMaxDepth` is `maxFolderDepth` plus
the scope depth plus one for that uuid folder, so `maxFolderDepth` keeps meaning the caller's folders). The serve routes send `ETag` and `Last-Modified` from `getStat` and answer `304`
before the read (`StaticAssetServe.applyValidators({ ctx, stat })`, public); they set no `Cache-Control`.
The upload labels - `principalType`, `principalId`, `variant`, `sequence` - travel in the BODY (form fields on
`POST /objects`, beside the commit token on `upload-commit`) and are parsed by ONE schema
(`StaticAssetLabel.parse`, type `TStaticAssetUploadLabels`; `folderPath` is not a label). A label in the
URL is ignored, not refused. A bad one is the standard validation error (422) on both paths. `metaLink` is `{ use: true, repository, createMetaLink? }` (no `model`); the hook
receives `labels`.
Auth is entry-level: `auth: { authenticate?, authorize?, publicRead? }` applies to EVERY built-in route, a
route's own `authenticate`/`authorize` replaces it (`{ skip: true }` opens it), and the resolution is the
kernel's `RouteConfigResolver.resolveAuthenticate` / `resolveAuthorize`, which the CRUD factory calls too -
never a second copy. `publicRead: { use: true }` opens `getObjectByName` and `downloadObjectByName` only
(`listObjects` is not public) and loses to a route's own auth. With no `auth` a route is open.
Direct upload pins what it validates. The commit token is a small state machine: `upload-policy` issues an
`ISSUED` token (`StaticAssetTokenStages`, no pin). `StaticAssetUploadCommitService.validate` takes either stage
(a `VALIDATED` one re-validates and re-pins), `getStat`s the pending object, pins it (`StaticAssetPinnedFile.pinOf`:
the version id when `StorageResult.realVersionId` finds a real one, else the ETag; no ETag is an error), runs
`validation.handler({ file, owner })` ONCE and, when valid, answers `{ isValid, issues, commitToken }` - a
`VALIDATED` token carrying the pin, the incoming `expiresAt` and owner. Invalid answers no token. With no
`validation` it still pins and answers a `VALIDATED` token. `commit` never runs the handler: with `validation` on, a
token that is not `VALIDATED` throws `UPLOAD_NOT_VALIDATED` (422); with a pin the copy is conditional
(`copyObject` `ifMatch`, or `sourceVersionId`) and a 412 becomes `UPLOAD_CHANGED` (409), nothing copied or removed.
With `validation` off an `ISSUED` token commits with an unconditional copy. `StaticAssetPinnedFile` (`key`, `size`,
`stream({ range? })`) makes every handler read conditional on the pin; a failed
condition or a missing object throws `UPLOAD_CHANGED`. The handler no longer gets `helper`, `bucket` or `object`.
On a bucket without versioning the pin is the ETag (an MD5 for a plain upload): a crafted collision is a
theoretical bypass, so a malware gate needs bucket versioning, and then a lifecycle rule that expires noncurrent
versions and delete markers under `pendingPrefix`.
Who commits is two switches. `directUpload.validation` on: `upload-validate` exists and `commit` takes only a
`VALIDATED` token; off: no validate route and `commit` takes the `ISSUED` token. `routes.uploadCommit` `{ use: false }`:
no `upload-commit`, the app commits through the commit service (`StaticAssetBindingKeys.commitService({ name })`,
`name` = the entry's key). `routes.uploadValidate` `{ use: false }` with a validation on leaves no HTTP way to a
`VALIDATED` token, so the app calls the service's `validate` and `commit` itself. Nobody commits: the object stays
under `pendingPrefix` for the lifecycle rule, with no MetaLink row. A pinned object deleted after validate fails
`commit` with `UPLOAD_CHANGED`; a missing pending object with an `ISSUED` token is the storage's `OBJECT_NOT_FOUND`
(`BunS3Helper.copyObject` of a missing source throws it). Proof: `__tests__/components/static-asset/commit-cases.test.ts`.
`keyPrefix` scopes an entry inside a shared bucket: a key outside the prefix answers `404
core.storage.object_not_found` before any storage call; `listObjects` clamps to the prefix and lists `[]` for a
disjoint one; the component's own default upload name lands under the prefix, and an `objectKey` key outside it
is refused (`400 core.static_asset.object_key_out_of_scope`), never rewritten - the application may have
recorded that key elsewhere; the entry's own `maxFolderDepth` (not a `serverUpload` option: it bounds every route) counts folders below the prefix. With `keyPrefix` set and no
`objectKey`, the component's own default naming keeps the original file name to one segment - a `/` in it is
still `400 [upload] Invalid original file name`; an `objectKey` hook relaxes it.
`recreateMetaLink`'s refresh, in `objects/meta-link.ts`: with `metaLink.createMetaLink` configured,
one `updateBy` writes only `mimetype`/`size`/`etag`/`isSynced` and leaves `link`/`metadata` to the hook;
without one, that same statement also writes `link`, and one `updateById` per returned row then
merges `metadata: { ...row.metadata, ...fileStat.metadata }` (skipped when the stat carries none) -
a read-then-write, so a concurrent write to that row's `metadata` between the two statements is
lost. `action` in the OpenAPI response is `z.enum([...REFRESHED, ...CREATED])`, not a bare `string`.
`deleteObject` is idempotent (a missing object is `200`) and awaits the MetaLink row delete.
Direct upload's routes are wrappers over two services in `services/`:
`StaticAssetUploadPolicyService({ scope, helper, bucket, keyPrefix, directUpload: { maxSize, expires?,
secretKey, pendingPrefix? } })` (`issuePolicies({ files, owner, context? })`, the policy body without `authorize`; a resolver limit with no `context` is refused) and
`StaticAssetUploadCommitService({ scope, helper, keyPrefix, directUpload: { secretKey, pendingPrefix?,
validation? }, storage, metaLink?, link })` (`verify({ token, owner? })`, `validate`, and
`commit({ token, owner?, labels? })`, answering `{ bucket, object, link, metaLink? }`; generic over the MetaLink
`Schema` like the component). There is NO `onCommit`: check the file with `validation`, and do work after a
commit in the caller. The HTTP field stays `commitToken`; only the service parameter is `token`. `verify` is
the checks a commit starts with (signature, expiry, owner, `keyPrefix` scope) and returns the PENDING `{
bucket, object }` with no storage call; `commit` calls it, so the checks live in one place.
`StaticAssetBindingKeys.policyService({ name })` / `.commitService({ name })` (`name` = the entry's key in the
options object, not the controller name) bind one of each per entry with `directUpload` on, built by
`StaticAssetEntry.buildDirectUploadServices({ resolved })`; the factory receives the same instances.
That is the ONLY construction path: the factory throws when `directUpload` is on without them.

The pending prefix: a policy signs `pendingPrefix + keyPrefix + <uuid>/<name>` and the commit strips
`pendingPrefix`, so the final key is `keyPrefix + <uuid>/<name>`. Both prefixes come from one place,
`StaticAssetKeyScope.resolveDirectUploadPrefixes`. `pendingPrefix` (default `pending/`) must be
non-empty, end with `/`, be valid key segments, and be DISJOINT from `keyPrefix` (neither starts with the
other), else boot throws with the entry's name. Why: with `keyPrefix: 'products/'` and `pendingPrefix:
'products/pending/'` the routes would serve pending objects; because `keyPrefix` is required with
`directUpload`, the pending prefix is outside everything the routes serve by construction. The lifecycle
rule that collects abandoned uploads must target the configured `pendingPrefix`. An entry with no `keyPrefix`
that adds one moves its committed keys, and tokens signed for the old pending key are refused.

A policy signs ONE key (`presignPost({ bucket, object, ... })`; `formData` carries `key`). The token
payload is `{ bucket: IBucketRef, object: IObjectRef, expiresAt, owner, metadata, stage, pin? }` (`pin` required
from `VALIDATED` on); `read` refuses any other shape (a token without `stage`, a non-string metadata value, a third
`.` part). `directUpload.resolvers` is required: `owner` runs on every direct-upload route and a token commits
only for its owner; `metadata({ context, file })` runs per file at policy time and is the only thing the token
signs for the file (the client's `files[].metadata` is a hint to it; capped at `MAX_TOKEN_METADATA_BYTES`);
`commit.destination({ owner, metadata, file, defaultKey })` picks the final key (same bucket, inside `keyPrefix`,
valid key). `readPayload` also refuses a token whose bucket is not the entry's or whose key does not start with
`policyKeyPrefix`; all refusals are `INVALID_COMMIT_TOKEN`, the forged-token error. `commit` stats the destination
first (a given `commit({ destination })` wins over the resolver; both are checked): an object there is `UPLOAD_ALREADY_COMMITTED` (409, `extra: { object, link }`; not atomic with the copy). The commit writes the token
metadata into the MetaLink row's `metadata` under `app`. `verify` is async.
`directUpload.expires.upload` is the policy's lifetime, `expires.commit` the token's (default `upload`). Every
direct-upload route calls `directUpload.authorize` first; the services never do, so a caller that reaches them
directly owns that decision.

`directUpload.validation` is `{ use: false }` or `StaticAssetValidation.define({ issueSchema, handler })`
(which returns it `{ use: true, ... }`; typed as `IStaticAssetValidation<z.ZodType>` so no `any` is needed -
the handler's answer is covariant, and `define` is what types it from the schema). It adds the app's check of
the PENDING object. The commit service's `validate({ token, owner })` is `verify`, the pin, then the handler
(valid when none is configured) and answers the `VALIDATED` token; `commit` never runs the handler. The route
`uploadValidate` (`POST /upload-validate`) exists only when `validation` is on: its response is documented with
`issueSchema`, plus `commitToken` when valid; the handler is `authorize`, `resolvers.owner`, `validate`.
Link building lives in `objects/object-link.ts` so the services and the factory share it without importing
each other.
See [object storage](/architecture/object-storage.md) for the signing model behind the second path.
See [component model](/architecture/component-model.md) and the
[components catalog](/reference/components.md).

## Gotchas

- Every constructor parameter of a container-instantiated class (controller, service, repository) must carry `@inject` - mixing decorated and undecorated parameters is refused at boot.
- The kernel is browser-pure and the boundary is machine-checked by `make purity`: it reaches Drizzle only through `import type` and must never value-import a client library. In core, only `src/connectors/<engine>/` may.
- Core API queries (`this.dataSource.getConnector()`) are faster but skip relation loading; use the query API (`this.dataSource.getConnector().query`) when `include` is needed.

## Related

- [Repository hierarchy](/architecture/repository-hierarchy.md)
- [Controller system](/architecture/controller-system.md)
- [Application lifecycle](/architecture/application-lifecycle.md)
- [boot](/packages/boot.md)
