---
title: Request
description: Multipart form parsing, cached form reads, and RFC 5987 Content-Disposition helpers
difficulty: beginner
---

# Request

`Multipart` and `RequestReader` parse `multipart/form-data` requests safely and build RFC 5987 `Content-Disposition` headers.

`Multipart` is server-side (`@venizia/ignis-helpers`). `RequestReader` is on `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`. `ContentDispositionTypes` is on `@venizia/ignis-helpers` and `@venizia/ignis-helpers/common`.

## Quick Example

```typescript
import { z } from '@hono/zod-openapi';
import { BaseRESTController, controller } from '@venizia/ignis';
import { ContentDispositionTypes, HTTP, Multipart, MultipartStorages } from '@venizia/ignis-helpers';

@controller({ path: '/files' })
export class FileController extends BaseRESTController {
  constructor() {
    super({ scope: FileController.name });
  }

  override binding() {
    this.bindRoute({
      configs: { path: '/upload', method: HTTP.Methods.POST, responses: {} },
    }).to({
      handler: async (context) => {
        const { files, fields } = await Multipart.read({
          context,
          storage: MultipartStorages.DISK,
          uploadDir: './uploads',
          maxFiles: 5,
        });

        return context.json(
          {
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
        method: HTTP.Methods.GET,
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

> [!WARNING] Defaults leave uploads open and routes public
> These routes have no auth or ownership check, so any caller can upload or download. `Multipart.read` defaults to `storage: 'memory'` and imposes no `maxFiles` limit unless you pass one. Always set `maxFiles`, validate MIME type and size, and authorize every route.

## Methods

| Method | Signature | Default | Behavior |
| --- | --- | --- | --- |
| `Multipart.read` | `read(opts): Promise<IParsedMultipartBody>` | see options table | Parses `multipart/form-data` via `RequestReader.readForm` into `{ files, fields }`. |
| `RequestReader.readForm` | `readForm(opts: { req: { formData: () => Promise<FormData> } }): Promise<FormData>` | required | Reads cached `FormData`; turns parse failures into HTTP `400`. |
| `Multipart.sanitizeFilename` | `sanitizeFilename(opts: { filename: string }): string` | required | Strips paths and leading dots, replaces non-ASCII/unsafe chars with `'_'`, and collapses repeated dots; returns `'download'` if empty, `'.'`, or containing `'..'`. |
| `Multipart.contentDisposition` | `contentDisposition(opts: { filename: string; type: TContentDispositionType }): string` | required | Emits ASCII `filename="..."` and UTF-8 `filename*=UTF-8''...`. |

The client-side counterpart `HTTPResponseReader.parseContentDisposition({ header })` (on `@venizia/ignis-helpers` and `@venizia/ignis-helpers/core`) prefers `filename*` (`UTF-8` or `ISO-8859-1`) over quoted or bare `filename`.

## `Multipart.read` Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `context` | `{ req: { formData: () => Promise<FormData> } }` | required | Context with `req.formData()`. |
| `storage` | `TMultipartStorage` (`'memory' \| 'disk'`) | `'memory'` | Keeps files in `Buffer` or spools them to `uploadDir`. |
| `uploadDir` | `string` | `'./uploads'` | Target folder for `'disk'`; created recursively before parsing starts. |
| `maxFiles` | `number` | `undefined` | Max file parts allowed (`0` rejects any file). Checked before spooling. Unset means unlimited. |

`Multipart.read` returns `{ files, fields }`. Repeated text fields keep the last value. Each file has `fieldname`, `originalname`, `encoding` (hardcoded `'utf8'`), `mimetype`, `size`, plus `buffer` (`memory`) or `filename` (`<timestamp>-<16-byte-hex>-<sanitized>`) and `path` (`disk`).

## Errors

| Condition | Status | Error |
| --- | --- | --- |
| Malformed form body (`RequestReader.readForm`) | `400` | `RequestBodyErrors.BODY_MALFORMED` (`core.request.body_malformed`, message `'Malformed Body Payload'`, original error in `cause`). |
| Negative or non-integer `maxFiles` | `400` | `[Multipart.read] maxFiles must be a non-negative integer \| received: <value>`. |
| File count exceeds `maxFiles` | `413` | `RequestBodyErrors.TOO_MANY_FILES` (`core.request.too_many_files`, `[Multipart.read] Too many files in one request \| received: <n> \| max: <max>`). |
| Invalid `storage` value | `400` | `[Multipart.read] storage: <value> \| Invalid storage type \| Valids: ['memory', 'disk']`. |

`RequestBodyErrors` is exported from `@venizia/ignis-helpers/core` only. On `@venizia/ignis` and `@venizia/ignis-kernel`, `RequestErrors.BODY_MALFORMED` references the same object (`TOO_MANY_FILES` is not on `RequestErrors`).

## Notes

- **Always read form bodies with `RequestReader.readForm`.** Routes using `multipart/form-data` or `application/x-www-form-urlencoded` already install `FormBodyMiddleware.read`, which caches `FormData` via `RequestReader.readForm`. Earlier middleware must call `RequestReader.readForm({ req: context.req })` too so the stream is reused and malformed bodies return `400` instead of `500`.
- **Silent edge case on `storage`:** `storage` is validated inside the file loop, so a request with zero file parts does not throw for an invalid `storage` string. In `'disk'` mode, `uploadDir` is created before `readForm()` and `maxFiles` run.
- **Disk cleanup on failure.** If writing a later file or reading parts fails, `Multipart.read` deletes files already written for that request and the partial failing file. Cleanup errors are ignored so the original error propagates.
- **Do not double-sanitize.** `Multipart.contentDisposition` calls `Multipart.sanitizeFilename` internally. It always emits both `filename="..."` (printable ASCII fallback) and `filename*=UTF-8''...` (preserves Unicode, ZWJ U+200D, and ZWNJ U+200C; replaces control, format/bidi, and lone surrogate chars with `_`; strips leading dots).
- **`IRequestedRemark`.** Exported helper type `{ id: string; url: string; method: string; [extra: string | symbol]: unknown }` for tagging requests; `Multipart.read` does not read it.

## See also

- [Middlewares Reference](/references/base/middlewares.md) - `FormBodyMiddleware` and body size limits.
- [Static Asset Component](/extensions/components/static-asset/) - Upload and download flows built on these helpers.
- [Utilities Overview](/references/utilities/) - All utility classes.
