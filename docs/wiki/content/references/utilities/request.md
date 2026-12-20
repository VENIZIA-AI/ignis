---
title: Request
description: Multipart form parsing and safe Content-Disposition header helpers for file uploads and downloads
difficulty: beginner
---

# Request

`Multipart` and `RequestReader` handle HTTP form bodies and file download headers: parsing `multipart/form-data` payloads safely and building RFC 5987-compliant `Content-Disposition` headers.

## Quick Example

```typescript
import { z } from '@hono/zod-openapi';
import { BaseRESTController, controller } from '@venizia/ignis';
import { ContentDispositionTypes, HTTP, Multipart, MultipartStorages } from '@venizia/ignis-helpers';

@controller({ path: '/files' })
export class FileController extends BaseRESTController {
  constructor() {
    super({ scope: FileController.name, path: '/files' });
  }

  override binding() {
    this.bindRoute({ configs: { path: '/upload', method: 'post', responses: {} } }).to({
      handler: async (context) => {
        const { files, fields } = await Multipart.read({
          context,
          storage: MultipartStorages.DISK,
          uploadDir: './uploads',
        });

        return context.json(
          {
            message: 'Uploaded',
            folder: fields.folderPath,
            files: files.map((file) => {
              return { name: file.originalname, size: file.size };
            }),
          },
          HTTP.ResultCodes.RS_2.Ok,
        );
      },
    });

    this.bindRoute({
      configs: {
        path: '/{filename}',
        method: 'get',
        request: { params: z.object({ filename: z.string() }) },
        responses: {},
      },
    }).to({
      handler: (context) => {
        const { filename } = context.req.valid('param');
        context.header(
          'content-disposition',
          Multipart.contentDisposition({
            filename,
            type: ContentDispositionTypes.ATTACHMENT,
          }),
        );

        return context.text('file content');
      },
    });
  }
}
```

`Multipart` is server-side (`node:fs`, `node:path`) and exported from `@venizia/ignis-helpers`. `RequestReader` is exported from `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`; `ContentDispositionTypes` is exported from `@venizia/ignis-helpers` and `@venizia/ignis-helpers/common`.

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Multipart.read` | `read(opts): Promise<IParsedMultipartBody>` | see options table | Parses a `multipart/form-data` body through `RequestReader.readForm` into `{ files, fields }`. |
| `RequestReader.readForm` | `readForm(opts: { req: { formData: () => Promise<FormData> } }): Promise<FormData>` | required | Reads a form body through the request's own cache; converts parse failures into HTTP `400`. |
| `Multipart.sanitizeFilename` | `sanitizeFilename(opts: { filename: string }): string` | required | Strips path components and unsafe characters; returns `'download'` when empty, `'.'`, or containing `'..'`. |
| `Multipart.contentDisposition` | `contentDisposition(opts: { filename: string; type: TContentDispositionType }): string` | required | Emits both ASCII `filename="..."` and UTF-8 `filename*=UTF-8''...` forms. |

`HTTPResponseReader.parseContentDisposition({ header })` (browser-safe, in `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`) is the client-side counterpart: it parses `{ type?, filename? }` out of a `Content-Disposition` header, preferring `filename*` over `filename`.

## `Multipart.read` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `context` | `{ req: { formData: () => Promise<FormData> } }` | required | Request context holding `req.formData()` (a Hono context satisfies this). |
| `storage` | `'memory' \| 'disk'` (`MultipartStorages`) | `'memory'` | Keeps uploaded files in memory buffers or spools them to `uploadDir`. |
| `uploadDir` | `string` | `'./uploads'` | Target folder when `storage` is `'disk'`; created recursively if missing. |
| `maxFiles` | `number` | `undefined` | Maximum number of file parts allowed; checked before spooling any file. Unset means no limit. |

## Parsed Body Shape

`Multipart.read` returns `IParsedMultipartBody`: `{ files, fields }`. `fields` is `Record<string, string>` (repeated text field names keep the last value). Each element of `files` has the following shape:

| Field | Type | Present when |
| --- | --- | --- |
| `fieldname` | `string` | Always. |
| `originalname` | `string` | Always. |
| `encoding` | `string` | Always (hardcoded `'utf8'`). |
| `mimetype` | `string` | Always. |
| `size` | `number` | Always. |
| `buffer` | `Buffer` | `storage: 'memory'`. |
| `filename` | `string` | `storage: 'disk'`, formatted as `<timestamp>-<randomHex>-<sanitizedOriginalName>` (16-byte hex token). |
| `path` | `string` | `storage: 'disk'`. |

## Errors

| Condition | Status | Error / Message |
| --- | --- | --- |
| Malformed form body in `RequestReader.readForm` | `400` | `RequestBodyErrors.BODY_MALFORMED` (`core.request.body_malformed`, message `'Malformed Body Payload'`, original error kept as `cause`). |
| Negative or non-integer `maxFiles` | `400` | `[Multipart.read] maxFiles must be a non-negative integer \| received: <value>`. |
| File count exceeds `maxFiles` | `413` | `RequestBodyErrors.TOO_MANY_FILES` (`core.request.too_many_files`, `[Multipart.read] Too many files in one request \| received: <n> \| max: <max>`). |
| Invalid `storage` value | `400` | `[Multipart.read] storage: <value> \| Invalid storage type \| Valids: ['memory', 'disk']`. |

`RequestBodyErrors` is exported from `@venizia/ignis-helpers/core` only; on `@venizia/ignis` and `@venizia/ignis-kernel`, `RequestErrors.BODY_MALFORMED` references the same object.

## Notes

- **Always read form bodies with `RequestReader.readForm`.** Routes declaring `multipart/form-data` or `application/x-www-form-urlencoded` already install `FormBodyMiddleware.read`, which parses and caches the `FormData` via `RequestReader.readForm`. Earlier middleware (such as an upload guard) should call `RequestReader.readForm({ req: context.req })` too so the cached `FormData` is reused and malformed bodies return `400 core.request.body_malformed` instead of an uncaught runtime error rendered as `500`.
- **Disk cleanup on failure.** If a later file fails to write or an error occurs while reading parts, `Multipart.read` removes any files already written for that request as well as any partial file from the failing write. Cleanup errors are ignored so the original failure is preserved.
- **Filename sanitization in `Multipart.contentDisposition`.** `Multipart.sanitizeFilename` runs automatically inside `Multipart.contentDisposition`; do not sanitize twice. It strips directory paths via `path.basename`, replaces characters outside `[\w .-]` with `_`, removes leading dots, collapses repeated dots, and falls back to `'download'`.
- **Dual header form for non-ASCII filenames.** `Multipart.contentDisposition` always emits `${type}; filename="${sanitized}"; filename*=UTF-8''${encoded}` (for example, `Kiểm kê.xlsx` keeps its real name in `filename*` and falls back to `Ki_m k_.xlsx` in `filename`). `filename*` preserves Unicode names (and keeps U+200D zero-width joiner and U+200C zero-width non-joiner for emoji sequences and scripts such as Persian) while replacing control characters, bidi/format overrides, and lone surrogates with `_`, and stripping leading dots. `filename` is the printable-ASCII fallback.
- **`IRequestedRemark`.** Separately exported interface `{ id: string; url: string; method: string; [extra: string | symbol]: unknown }` for tagging a request in application code. It is not consumed by `Multipart.read`.

## See Also

- [Utilities Overview](/references/utilities/) - All utility classes.
- [Middlewares Reference](/references/base/middlewares.md) - `FormBodyMiddleware` and body size limits.
- [Static Asset Component](/extensions/components/static-asset/) - Upload and download CRUD built on these helpers.
- [Request Tracker Component](/extensions/components/request-tracker) - `x-request-id` header and request tracking.
