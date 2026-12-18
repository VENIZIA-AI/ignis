# Mail - Error Reference & Troubleshooting

> Complete error code reference and troubleshooting guide for the Mail component.

## Error reference

All errors are created via `getError()`. Only errors that carry a status and a code reach you as an `ApplicationError` with those fields; the rows marked `--` throw a plain error with only a `message`. Read an error's code at `error.normalized.code` - there is no flat `error.messageCode`.

The 4xx rows below come from the `MailErrors` catalog, which holds the status and the code together so two throw sites cannot disagree. The 5xx rows stay codeless by design - a delivery failure is not something a caller can act on.

### `MailService` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| `to` is missing or an empty array | 400 | `core.mail.invalid_recipient` | `Recipient email address is required` |
| `subject` is falsy | 400 | `core.mail.invalid_configuration` | `Email subject is required` |
| Both `text` and `html` are falsy | 400 | `core.mail.invalid_configuration` | `Email must have either text or html content` |
| An address, subject or header value is not a clean string, or a header name is invalid | 400 | `core.mail.invalid_header` | `Invalid mail header \| ...` |
| `text` or `html` is not a string | 400 | `core.mail.body_source_refused` | `Mail body refused \| text and html must be strings; ...` |
| An attachment `path` with no `attachmentRoot` set | 400 | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.path is read only under attachmentRoot, which is not set \| ...` |
| An attachment `path` outside `attachmentRoot`, missing, a directory, a FIFO or unreadable (one message for all) | 400 | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.path must name a readable file inside attachmentRoot \| ...` |
| An attachment `content` that is not bytes, text or a stream | 400 | `core.mail.invalid_configuration` | `Invalid mail attachment \| attachment.content must be a Buffer, a Uint8Array, a string or a stream` |
| An attachment with `href` or `raw` | 400 | `core.mail.attachment_path_refused` | `Mail attachment path refused \| attachment.href and attachment.raw are not supported \| ...` |
| A message's attachments over `maxAttachmentSize` | 413 | `core.mail.attachment_too_large` | `Mail attachments are over maxAttachmentSize (<n> bytes per message) \| ...` |
| Transport throws during `send()` | 500 | `core.mail.send_failed` | `Failed to send email` (the original error is logged and rides in `cause`) |
| Batch operation fails | 500 | `core.mail.batch_send_failed` | `Failed to send batch emails` (original in `cause`) |
| Template engine not configured for `sendTemplate()` | 500 | `core.mail.invalid_configuration` | `Template engine not configured` |
| Transport throws during `verify()` | 500 | `core.mail.verification_failed` | `Mail transport verification failed` (original in `cause`) |

The `invalid_header` row fires when an address, the subject or a header value holds a line break, CR or NUL, or is not a string. It also fires when a header name is not printable ASCII without a colon.

> [!NOTE]
> "Transport throws during `send()`/`verify()`" only fires for a **custom** transport. The built-in `NodemailerTransportHelper`, `MailgunTransportHelper` and `AmazonSESTransportHelper` never throw from `send()` or `verify()`. They catch internally and return `{ success: false, error }` (or `false` for `verify()`). A 400 validation error raised by `validateMessage()` is re-thrown unchanged, not wrapped as `SEND_FAILED`.

### `MailComponent` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| `MAIL_OPTIONS` still unbound when `binding()` runs | -- | -- | `Mail options not configured` |
| `maxAttachmentSize` is not a positive size | 500 | `core.mail.invalid_configuration` | `Invalid mail options \| maxAttachmentSize must be a positive size { value, unit }` |
| `attachmentRoot` is not an absolute path | 500 | `core.mail.invalid_configuration` | `Invalid mail options \| attachmentRoot must be an absolute path` |
| `attachmentRoot` is missing or not a directory | 500 | `core.mail.invalid_configuration` | `Invalid mail options \| attachmentRoot must be an existing directory` |

### `MailTransportProvider` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| Unsupported provider string | 500 | `core.mail.invalid_configuration` | `Unsupported mail provider: <provider>` |
| Nodemailer options fail the type guard | 500 | `core.mail.invalid_configuration` | `Invalid Nodemailer configuration` |
| Mailgun options fail the type guard | 500 | `core.mail.invalid_configuration` | `Invalid Mailgun configuration` |
| Amazon SES options fail the type guard | 500 | `core.mail.invalid_configuration` | `Invalid Amazon SES configuration` |
| Custom options fail the type guard | 500 | `core.mail.invalid_configuration` | `Invalid custom mail provider configuration` |
| Custom config missing `send`/`verify` | 500 | `core.mail.invalid_configuration` | `Custom mail provider must implement IMailTransport interface. Missing methods: <methods>` |

### `MailgunTransportHelper` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| `config` is missing `username`, `key`, or `domain` | 500 | `core.mail.invalid_configuration` | `Invalid Mailgun configuration \| Missing required keys: <keys>` |

### `AmazonSESTransportHelper` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| `config.region` is missing | 500 | `core.mail.invalid_configuration` | `Invalid Amazon SES Configuration \| Missing region` |

Both helper checks run on `configure()`, one layer deeper than `MailTransportProvider`'s type guard. A `config` object that passes the provider's guard - it merely has *a* `config` property - can still fail these if it is missing the specific keys the client needs.

### `MailQueueExecutorProvider` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| Unknown executor type (plain JavaScript only: the types require a known `type`) | -- | -- | `Unknown mail queue executor type: <type>` |

### `TemplateEngineService` errors

| Condition | Status | Error code | Message |
|-----------|--------|-----------|---------|
| Neither `templateName` nor `templateData` provided | -- | -- | `Either templateName or templateData must be provided` |
| Template name not found in registry | 404 | `core.mail.template_not_found` | `Template not found: <name>` |
| Missing template data keys (with `requireValidate: true` or `missing: 'throw'`) | 400 | `core.mail.invalid_configuration` | `Missing template data for keys: <keys>` |
| A section left open, a closing tag that does not match, an unsupported tag (a partial, a comment, a delimiter change), a function or an object where text goes | 400 | `core.mail.template_invalid` | A message that names the section, the tag or the key |

### Queue executor errors

| Condition | Executor | Message |
|-----------|----------|---------|
| Processor not set before enqueue | Direct, Internal Queue -- always | `Processor not set. Call setProcessor() first.` |
| Processor not set before enqueue | BullMQ -- only outside `'queue-only'` mode | `Processor not set. Call setProcessor() first.` |
| Processor not set before adding a worker | BullMQ | `Processor not set. Call setProcessor() first.` |
| Enqueue attempted in `worker-only` mode | BullMQ | `Cannot enqueue jobs in worker-only mode. Set mode to "queue-only" or "both".` |
| `enqueueVerificationEmail()` after `close()` | Internal Queue | `The executor is closed and takes no more jobs.` (`MailExecutorErrors.CLOSED`) |
| Queue helper unexpectedly `null` | BullMQ | `Queue helper not initialized. This should not happen in queue-enabled mode.` |

## Troubleshooting

### "Mail options not configured"

- **Cause.** Nothing supplied `MailKeys.MAIL_OPTIONS`. `binding()` checks `isBound()` and throws immediately. This is not an ordering problem - `binding()` runs at the `registerComponents` boot step, long after `preConfigure()` returns, so any `this.bind()` in `preConfigure()` would have landed in time.
- **Fix.** Pass the options at the call site:

```typescript
this.component(MailComponent, {
  options: {
    provider: MailProviders.NODEMAILER,
    from: 'noreply@example.com',
    config: { host: 'smtp.example.com', port: 587, secure: false, auth: { user: '...', pass: '...' } },
  },
});
```

Or bind the key yourself, anywhere in `preConfigure()`:

```typescript
this.bind({ key: MailKeys.MAIL_OPTIONS }).toValue({
  provider: MailProviders.NODEMAILER,
  from: 'noreply@example.com',
  config: { host: 'smtp.example.com', port: 587, secure: false, auth: { user: '...', pass: '...' } },
});

this.component(MailComponent);
```

### "Invalid Mailgun configuration | Missing required keys: ..."

- **Cause.** The Mailgun `config` object is missing `username`, `key`, or `domain`. A common mistake is naming the field `apiKey` instead of `key`.
- **Fix.** Use the exact field names `mailgun.js` expects:

```typescript
config: { username: 'api', key: AppEnvs.get('MAILGUN_API_KEY'), domain: 'mg.example.com' }
```

### `core.mail.template_not_found` from `sendTemplate()`

- **Cause.** The template name was never registered via `templateEngine.registerTemplate()`. This often happens because a database-backed sync runs after the first `sendTemplate()` call, not before it.
- **Fix.** Register the template first:

```typescript
this.templateEngine.registerTemplate({
  name: 'welcome-email',
  content: '<h1>Welcome {{userName}}</h1>',
});
```

### `core.mail.attachment_path_refused` from `send()`

- **Cause.** An attachment names a `path`, and either the mail options set no `attachmentRoot`, or the path resolves outside it. A missing file, a directory, a FIFO and an unreadable file answer the same way, so a caller cannot probe which files exist. `href` and `raw` sources are refused too.
- **Fix.** Pass the bytes as `content` (a `Buffer`, a string, or a stream). Or set `attachmentRoot` and keep the files under it:

```typescript
this.component(MailComponent, {
  options: { provider: MailProviders.NODEMAILER, config, attachmentRoot: '/srv/app/mail-assets' },
});
```

In `development`, the error's `cause` carries the filesystem reason (`ENOENT`, `ELOOP`); other environments hide it.

### `core.mail.body_source_refused` from `send()`

- **Cause.** `text` or `html` is an object - typically `{ path }` or `{ href }` copied from a request body. Nodemailer would read that file or URL into the email.
- **Fix.** Pass the body itself as a string. To send a file's contents as the body, read it yourself first.

### `core.mail.attachment_too_large` from `send()`

- **Cause.** The attachments of one message add up to more than `maxAttachmentSize` (default 25 MB).
- **Fix.** Send smaller attachments, or raise `maxAttachmentSize` on the mail options. The limit counts decoded bytes; base64 adds about 37% on the wire, so stay well under your provider's own message limit - `{ value: 18, unit: SizeUnits.MEGABYTE }` for the 25 MB cap of Gmail and Mailgun.

### Emails silently fail with `success: false`

- **Cause.** The transport connection is misconfigured: wrong credentials, a blocked port, or an expired OAuth2 token. `MailService.send()` never throws for a built-in transport's connection failure - it returns `{ success: false, error }`.
- **Fix.** Check `result.error` for the underlying transport error, and verify the connection at startup:

```typescript
const isConnected = await this.mailService.verify();
if (!isConnected) {
  this.logger.error('Mail transport verification failed');
}
```

### BullMQ executor is not processing jobs

- **Cause.** Either `mode` is `'queue-only'` (enqueues but never starts a worker), or the Redis connection is unreachable.
- **Fix.** Run `mode: 'both'` or `'worker-only'` on the instance meant to process jobs, and confirm Redis connectivity:

```typescript
{
  type: MailQueueExecutorTypes.BULLMQ,
  options: {
    redis: redisHelper, // a ready, connected Redis helper
    queue: { identifier: 'mail-queue', name: 'mail-queue' },
    mode: BullMQExecutorModes.BOTH, // must be BOTH or WORKER_ONLY to process
  },
}
```

### A template renders an empty value where I expected text

- **Cause.** The `data` passed to `render()`/`sendTemplate()` has no value for a <code v-pre>{{key}}</code> the template uses. By default a missing value renders as an empty string (`missing: 'empty'`).
- **Fix.** Find what is missing, or fail loudly:

```typescript
const validation = this.templateEngine.validateTemplateData({ template, data });
if (!validation.isValid) {
  console.error('Missing keys:', validation.missingKeys);
}
```

```typescript
const html = this.templateEngine.render({
  templateName: 'welcome-email',
  data,
  missing: 'throw', // or requireValidate: true to list every missing key at once
});
```

### `core.mail.template_invalid`

- **Cause.** The template is malformed (a <code v-pre>{{#list}}</code> with no <code v-pre>{{/list}}</code>), uses a tag the renderer does not have, or a <code v-pre>{{key}}</code> holds an object, a list, a date or a function.
- **Fix.** Close every section; drop partials and delimiter changes; resolve a locale object (`{ en, vi }`) to a string, and format a date, before rendering.

### "Cannot enqueue jobs in worker-only mode"

- **Cause.** The BullMQ executor is running with `mode: 'worker-only'`, which never creates a queue and therefore cannot accept new jobs.
- **Fix.** Use `'both'` or `'queue-only'` on any instance that needs to enqueue. Reserve `'worker-only'` for dedicated worker processes that only consume.

### Startup logs and credentials

`MailComponent.createAndBindInstances()` logs only `mailOptions.provider` and `queueExecutorConfig.type`, at `info` level. It never logs the full config object, by design. That keeps SMTP passwords, OAuth2 secrets, Mailgun API keys, AWS secret access keys, and Redis passwords out of the log - at least through the component itself.

> [!WARNING]
> That guarantee is scoped to `MailComponent`'s own logging. If your wrapper component or any other code logs the `TMailOptions`/`TMailQueueExecutorConfig` object directly - for example, `logger.info('%j', mailOptions)` while debugging - you reintroduce the leak yourself. Log individual safe fields instead of the whole object.

## See also

- [Overview](./) -- quick start, imports, common configuration tasks
- [Usage & Examples](./usage) -- sending emails, templates, queue executors, verification generators
- [API Reference](./api) -- architecture, binding keys, interfaces, and internals
