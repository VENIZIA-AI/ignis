---
title: Mail - Error Reference & Troubleshooting
description: Error codes, HTTP statuses, messages, and concise troubleshooting for the Mail component.
difficulty: intermediate
---

# Mail - Error Reference & Troubleshooting

Every thrown error in `@venizia/ignis/mail` is an `ApplicationError` created with `getError()`. Read the code on `error.normalized.code`.

- **4xx caller errors** come from the `MailErrors` catalog, whose literal code strings register on `IErrorKeyRegistry` for autocomplete.
- **5xx server errors** use `MailErrorCodes` (`SEND_FAILED`, `BATCH_SEND_FAILED`, `VERIFICATION_FAILED`), `MailErrors.INVALID_CONFIGURATION` with `statusCode: 500`, or codeless `500` errors from `NumericUIDHelper` / `TokenUIDHelper` (rows marked `-`).
- **Rows marked `-` for code** pass no `error` or `messageCode` to `getError()`, so `error.normalized.code` is `undefined` and `statusCode` is `400` unless the row says otherwise.
- **Built-in transport delivery failures do not throw.** `NodemailerTransportHelper`, `MailgunTransportHelper`, and `AmazonSESTransportHelper` catch errors and return `{ success: false, error }` from `send()` or `false` from `verify()`.

## `MailService` errors

| Condition | Status | Code (`error.normalized.code`) | Message |
|---|---|---|---|
| `to` is missing or empty array | `400` | `core.mail.invalid_recipient` | `Recipient email address is required` |
| `subject` is empty or missing | `400` | `core.mail.invalid_configuration` | `Email subject is required` |
| Both `text` and `html` are missing | `400` | `core.mail.invalid_configuration` | `Email must have either text or html content` |
| Address, subject, or header value has CR/LF/NUL or is not a string; header name is not printable ASCII without `:` | `400` | `core.mail.invalid_header` | `Invalid mail header \| ...` |
| `text` or `html` is not a string (`null` counts as absent) | `400` | `core.mail.body_source_refused` | `Mail body refused \| text and html must be strings; ...` |
| Attachment `path` used when `attachmentRoot` is unset | `400` | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.path is read only under attachmentRoot, which is not set \| ...` |
| Attachment `path` outside `attachmentRoot`, missing, directory, FIFO, or unreadable | `400` | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.path must name a readable file inside attachmentRoot \| ...` |
| Attachment `href` or `raw` provided | `400` | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.href and attachment.raw are not supported \| ...` |
| Attachment `content` is not `Buffer`, `Uint8Array`, `string`, or stream | `400` | `core.mail.invalid_configuration` | `Invalid mail attachment \| attachment.content must be a Buffer, a Uint8Array, a string or a stream` |
| Combined message attachments exceed `maxAttachmentSize` | `413` | `core.mail.attachment_too_large` | `Mail attachments are over maxAttachmentSize (<n> bytes per message) \| ...` |
| Custom transport throws during `send()` | `500` | `core.mail.send_failed` | `Failed to send email` (original error in `cause`) |
| Batch operation fails in `sendBatch()` | `500` | `core.mail.batch_send_failed` | `Failed to send batch emails` (original error in `cause`) |
| `sendTemplate()` called without `MAIL_TEMPLATE_ENGINE` bound | `500` | `core.mail.invalid_configuration` | `Template engine not configured` |
| Custom transport throws during `verify()` | `500` | `core.mail.verification_failed` | `Mail transport verification failed` (original error in `cause`) |

Validation errors thrown before `transport.send()` re-throw unchanged and are never wrapped as `core.mail.send_failed`.

## Setup and transport errors

| Source | Condition | Status | Code | Message |
|---|---|---|---|---|
| `MailComponent` | `MAIL_OPTIONS` unbound when `binding()` runs | `400` | - | `Mail options not configured` |
| `MailComponent` | `maxAttachmentSize` is not a positive `{ value, unit }` | `500` | `core.mail.invalid_configuration` | `Invalid mail options \| maxAttachmentSize must be a positive size { value, unit } \| ...` |
| `MailComponent` | `attachmentRoot` is not an absolute path | `500` | `core.mail.invalid_configuration` | `Invalid mail options \| attachmentRoot must be an absolute path` |
| `MailComponent` | `attachmentRoot` does not exist or is not a directory | `500` | `core.mail.invalid_configuration` | `Invalid mail options \| attachmentRoot must be an existing directory` |
| `MailTransportProvider` | Unknown `provider` string | `500` | `core.mail.invalid_configuration` | `Unsupported mail provider: <provider>` |
| `MailTransportProvider` | Missing `config` for `nodemailer`, `mailgun`, `amazon-ses`, or `custom` | `500` | `core.mail.invalid_configuration` | `Invalid <Provider> configuration` (`Invalid custom mail provider configuration` for `custom`) |
| `MailTransportProvider` | `custom` transport fails `MailGuard.isTransport()` | `500` | `core.mail.invalid_configuration` | `Custom mail provider must implement IMailTransport interface. Missing methods: <methods>` (empty after `:` when `close` is present but not a function) |
| `MailgunTransportHelper` | `config` missing `username`, `key`, or `domain` | `500` | `core.mail.invalid_configuration` | `Invalid Mailgun configuration \| Missing required keys: <keys>` |
| `AmazonSESTransportHelper` | `config` missing `region` | `500` | `core.mail.invalid_configuration` | `Invalid Amazon SES Configuration \| Missing region` |
| `MailQueueExecutorProvider` | Unknown executor `type` (untyped JS) | `400` | - | `Unknown mail queue executor type: <type>` |

## Template, queue executor, and generator errors

| Source | Condition | Status | Code | Message |
|---|---|---|---|---|
| `TemplateEngineService` | Neither `templateName` nor `templateData` given | `400` | - | `Either templateName or templateData must be provided` |
| `TemplateEngineService` | `templateName` not registered | `404` | `core.mail.template_not_found` | `Template not found: <name>` |
| `TemplateEngineService` | Registered template has `content === undefined` | `400` | `core.mail.invalid_configuration` | `Template has no content: <name>` |
| `TemplateEngineService` | Missing keys with `requireValidate: true` or `missing: 'throw'` | `400` | `core.mail.invalid_configuration` | `Missing template data for keys: <keys>` |
| `MailTemplateRenderer` | Unclosed/mismatched section, depth `> 64`, unsupported tag, or object/array/date/function value | `400` | `core.mail.template_invalid` | Names the section, tag, or key |
| All executors | `enqueueVerificationEmail()` called before `setProcessor()` (except BullMQ `queue-only`), or `BullMQ.addWorker()` before `setProcessor()` | `400` | - | `Processor not set. Call setProcessor() first.` (`MailExecutorErrors.PROCESSOR_NOT_SET`) |
| `InternalQueueMailExecutorHelper` | `enqueueVerificationEmail()` called after `close()` | `400` | - | `The executor is closed and takes no more jobs.` (`MailExecutorErrors.CLOSED`) |
| `InternalQueueMailExecutorHelper` / `BullMQMailExecutorHelper` | Processor returns `{ success: false }` (internal retry trigger) | `400` | `core.mail.send_failed` | `[processJob\|onWorkerData] Processor reported failure \| jobId: <id> \| reason: <message>` |
| `BullMQMailExecutorHelper` | `enqueueVerificationEmail()` called in `worker-only` mode | `400` | - | `Cannot enqueue jobs in worker-only mode. Set mode to "queue-only" or "both".` |
| `BullMQMailExecutorHelper` | `queueHelper` missing in queue-enabled mode | `400` | - | `Queue helper not initialized. This should not happen in queue-enabled mode.` |
| `BullMQMailExecutorHelper` | One or more workers or queue fail during `close()` | `400` | - | `[close] Incomplete BullMQ mail executor teardown \| failures: ...` |
| `NumericCodeGenerator` | `length` outside `1..14` (`10 ** length > 2 ** 48`) | `500` | - | `[NumericUIDHelper] Invalid length \| ...` |
| `RandomTokenGenerator` | `bytes` is not a number or `< 16` | `400` / `500` | - | `[RandomTokenGenerator][generateToken] Invalid bytes ...` or `[TokenUIDHelper] bytes must be an integer of at least 16 ...` |

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Mail options not configured` | Nothing supplied `MailKeys.MAIL_OPTIONS` before component registration | Pass `{ options }` to `this.component(MailComponent, { options })` or bind `MailKeys.MAIL_OPTIONS` in `preConfigure()` |
| `Invalid Mailgun configuration \| Missing required keys: ...` | `config` is missing `username`, `key`, or `domain` (commonly using `apiKey` instead of `key`) | Pass exact keys `{ username: 'api', key, domain }` |
| `core.mail.template_not_found` | `sendTemplate()` ran before `registerTemplate()` | Register all templates at startup before serving traffic |
| `core.mail.attachment_path_refused` | `attachmentRoot` is unset, `path` escapes it, file is missing/unreadable/not a regular file, or `href`/`raw` was passed | Pass bytes as `content`, or configure `attachmentRoot` and keep files inside it; in development, inspect `error.cause` for the filesystem reason |
| `core.mail.body_source_refused` | `text` or `html` is not a string (for example `{ path }` or `{ href }`) | Read any file yourself and pass a string body |
| `core.mail.attachment_too_large` | Combined decoded attachment bytes exceed `maxAttachmentSize` (default 25 MB) | Reduce attachment size or raise `maxAttachmentSize`; keep it at `18` MB or lower for providers with a 25 MB wire cap |
| `send()` returns `{ success: false, error }` without throwing | Built-in transport connection, auth, or provider API error | Inspect `result.error` and call `await mailService.verify()` during startup health checks |
| Template renders blank values | `data` is missing keys and `missing` defaults to `'empty'` | Call `validateTemplateData()` or pass `requireValidate: true` / `missing: MailTemplateMissingModes.THROW` |
| `core.mail.template_invalid` | Unclosed/mismatched section, depth `> 64`, unsupported tag, or non-primitive placeholder value | Close every section, remove unsupported tags, and format dates or objects into strings before rendering |
| BullMQ jobs stay queued | `mode` is `QUEUE_ONLY`, or Redis stopped reconnecting after default `maxRetry: 5` | Run `BOTH` or `WORKER_ONLY` on worker processes, and pass `maxRetry: RedisDefaults.RETRY_FOREVER` (`-1`) on the Redis helper |
| `Cannot enqueue jobs in worker-only mode` | Producer called `enqueueVerificationEmail()` on a `WORKER_ONLY` executor | Use `QUEUE_ONLY` or `BOTH` on processes that enqueue jobs |

## See also

- [Overview](./) - quick start, transport selection, and component architecture
- [Usage & Examples](./usage) - sending, attachments, templates, queue executors, and verification flows
- [API Reference](./api) - binding keys, options tables, interfaces, and helper methods
