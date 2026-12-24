---
title: Mail Component - API Reference
description: Binding keys, configuration options, constants, interfaces, transports, queue executors, and utility classes of @venizia/ignis/mail.
difficulty: intermediate
---

# Mail Component - API Reference

Complete reference for `@venizia/ignis/mail` (requires Bun `>=1.5`). For task walkthroughs, see [Usage & Examples](./usage). For every error code and message, see [Error Reference](./errors).

## Exports

Import all mail symbols from `@venizia/ignis/mail`:

| Group | Exports |
|---|---|
| Component & keys | `MailComponent`, `MailKeys` |
| Services | `MailService`, `TemplateEngineService` |
| Providers | `MailTransportProvider`, `MailQueueExecutorProvider` |
| Transports | `NodemailerTransportHelper`, `MailgunTransportHelper`, `AmazonSESTransportHelper` |
| Queue executors | `DirectMailExecutorHelper`, `InternalQueueMailExecutorHelper`, `BullMQMailExecutorHelper` |
| Verification generators | `NumericCodeGenerator`, `RandomTokenGenerator`, `DefaultVerificationDataGenerator` |
| Constants & errors | `MailDefaults`, `MailProviders`, `MailTemplateFormats`, `MailTemplateMissingModes`, `MailQueueExecutorTypes`, `BullMQExecutorModes`, `MailBackoffTypes`, `MailQueueJobNames`, `MailExecutorErrors`, `MailErrors`, `MailErrorCodes` |
| Utilities | `MailGuard`, `MailMessage`, `MailMIME`, `MailTemplateRenderer` |
| Types | Every option, message, transport, executor and generator type named on this page |

## Binding keys (`MailKeys`)

| Constant | Key | Bound type | Scope | Default |
|---|---|---|---|---|
| `MAIL_OPTIONS` | `@app/components/mail/options` | `TMailOptions` | value | required |
| `MAIL_QUEUE_EXECUTOR_CONFIG` | `@app/components/mail/queue/executor-config` | `TMailQueueExecutorConfig` | value | `{ type: MailQueueExecutorTypes.DIRECT }` |
| `MAIL_SERVICE` | `@app/components/mail/service` | `MailService` | singleton | `MailService` |
| `MAIL_TEMPLATE_ENGINE` | `@app/components/mail/services/template-engine` | `TemplateEngineService` | singleton | `TemplateEngineService` |
| `MAIL_TRANSPORT_PROVIDER` | `@app/components/mail/transport-provider` | `TGetMailTransportFn` | singleton | `MailTransportProvider` |
| `MAIL_TRANSPORT_INSTANCE` | `@app/components/mail/transport-instance` | `IMailTransport` | value | Built from `MAIL_OPTIONS` |
| `MAIL_QUEUE_EXECUTOR_PROVIDER` | `@app/components/mail/queue-executor-provider` | `TGetMailQueueExecutorFn` | singleton | `MailQueueExecutorProvider` |
| `MAIL_QUEUE_EXECUTOR_INSTANCE` | `@app/components/mail/queue-executor-instance` | `IMailQueueExecutor` | value | Built from `MAIL_QUEUE_EXECUTOR_CONFIG` |
| `MAIL_VERIFICATION_CODE_GENERATOR` | `@app/components/mail/verification/code-generator` | `IVerificationCodeGenerator` | transient | `NumericCodeGenerator` |
| `MAIL_VERIFICATION_TOKEN_GENERATOR` | `@app/components/mail/verification/token-generator` | `IVerificationTokenGenerator` | transient | `RandomTokenGenerator` |
| `MAIL_VERIFICATION_DATA_GENERATOR` | `@app/components/mail/verification/data-generator` | `IVerificationDataGenerator` | transient | `DefaultVerificationDataGenerator` |

`this.component(MailComponent, { options })` binds `MAIL_OPTIONS` inside `configure()` at component registration, overriding any earlier manual binding of `MAIL_OPTIONS`. `MailComponent` registers post-stop hooks `mail.queue-executor.close` and then `mail.transport.close`; transports or executors without `close()` are skipped.

## Configuration

### Transport options (`TMailOptions`)

`TMailOptions` is a discriminated union on `provider`. Every variant extends `IBaseMailOptions`:

| Option | Type | Default | Description |
|---|---|---|---|
| `from` | `string` | `MailDefaults.FALLBACK_FROM` (`'noreply@example.com'`) | Default sender when `message.from` is unset |
| `fromName` | `string` | `undefined` | Display name formatted as `"fromName" <from>`; ignored when `from` is unset |
| `attachmentRoot` | `string` | `undefined` | Absolute path to an existing directory for `attachment.path`; unset refuses all `path` attachments |
| `maxAttachmentSize` | `ISize` | `{ value: 25, unit: SizeUnits.MEGABYTE }` | Positive decoded byte cap shared by all attachments on one message (`maxAttachmentBytes` is refused at compile time) |

`attachmentRoot` and `maxAttachmentSize` are validated at component boot. Provider variants:

| Variant | `provider` | `config` | Optional `module` | Notes |
|---|---|---|---|---|
| `INodemailerMailOptions` | `'nodemailer'` | `SMTPTransport \| SMTPTransport.Options \| string` | `TNodemailerModule` | Optional peer `nodemailer` (`^10.1.7`) |
| `IMailgunMailOptions` | `'mailgun'` | `{ username: string; key: string; domain: string; url?: string; [option: string]: unknown }` | `TMailgunModule` | Optional peer `mailgun.js` (`^14.1.0`); `username`, `key`, and `domain` are required by type and checked on construction |
| `IAmazonSESMailOptions` | `'amazon-ses'` | `{ region: string; credentials?: { accessKeyId: string; secretAccessKey: string; sessionToken?: string }; endpoint?: string }` | `TAmazonSESModule` | Optional peer `@aws-sdk/client-sesv2` (`^3.1154.0`); omit `credentials` to use the ambient AWS credential chain |
| `ICustomMailOptions` | `'custom'` | `IMailTransport` | - | Validated via `MailGuard.isTransport()` |
| `IGenericMailOptions` | `string` | `Record<string, unknown>` | - | Built-in `MailTransportProvider` throws `Unsupported mail provider`; bind a custom provider to handle it |

### Peer dependency loading (`module`)

Optional peers (`nodemailer`, `mailgun.js`, `@aws-sdk/client-sesv2`, `bullmq`) load lazily via `Modular.loadSync()` only when the matching provider or executor is instantiated. A `bun build --compile` binary has no `node_modules` at runtime, so pass the imported peer explicitly through `module`:

```typescript
import * as nodemailer from 'nodemailer';
import { BaseApplication } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
import { MailComponent, MailProviders } from '@venizia/ignis/mail';

export abstract class Application extends BaseApplication {
  override preConfigure(): void {
    this.component(MailComponent, {
      options: {
        provider: MailProviders.NODEMAILER,
        from: AppEnvs.getRequired('APP_ENV_MAIL_FROM'),
        config: {
          host: AppEnvs.getRequired('APP_ENV_MAIL_HOST'),
          port: 465,
          secure: true,
          auth: {
            user: AppEnvs.getRequired('APP_ENV_MAIL_USER'),
            pass: AppEnvs.getRequired('APP_ENV_MAIL_PASS'),
          },
        },
        module: nodemailer,
      },
    });
  }
}
```

For BullMQ in a compiled binary, pass `module: bullmq` on `IBullMQMailExecutorOpts` and `module: ioredis` on the Redis helper (or register both once via `Modular.register` - see [Module utility](/references/utilities/module#compiled-binaries)).

### Queue executor options (`TMailQueueExecutorConfig`)

| `type` (`MailQueueExecutorTypes`) | `options` | Default |
|---|---|---|
| `DIRECT` (`'direct'`) | `never` (omit) | Implicit default when `MAIL_QUEUE_EXECUTOR_CONFIG` is unbound |
| `INTERNAL_QUEUE` (`'internal-queue'`) | `IInternalQueueMailExecutorOpts` | required |
| `BULLMQ` (`'bullmq'`) | `IBullMQMailExecutorOpts` | required |

`IInternalQueueMailExecutorOpts`:

| Option | Type | Default | Description |
|---|---|---|---|
| `identifier` | `string` | required | Identifier passed to `SequentialQueueHelper` |

`IBullMQMailExecutorOpts`:

| Option | Type | Default | Description |
|---|---|---|---|
| `redis` | `IRedisHelper` | required | Ready single, sentinel, or cluster helper (`ioredis ^6.0.0`); duplicated by BullMQ and closed by your app |
| `queue.identifier` | `string` | required | Helper identifier prefix for queue and workers |
| `queue.name` | `string` | required | BullMQ queue name (auto-wrapped in `{...}` on Redis Cluster unless it already starts with `{`) |
| `queue.prefix` | `string` | `undefined` (BullMQ's `'bull'`) | Redis key prefix for queue and workers |
| `mode` | `TConstValue<typeof BullMQExecutorModes>` | required | `'queue-only'`, `'worker-only'`, or `'both'` |
| `module` | `typeof import('bullmq')` | `undefined` | `bullmq` (`^6.4.0`) module for compiled binaries |

`IMailQueueOptions` (passed to `enqueueVerificationEmail(email, options?)`):

| Option | Type | Default | Description |
|---|---|---|---|
| `priority` | `number` | `undefined` | BullMQ job priority; ignored by `direct` and `internal-queue` |
| `delay` | `IDuration` | `undefined` | Delay before enqueue/execution (capped at `2147483647ms` on `internal-queue`); ignored by `direct` |
| `attempts` | `number` | `MailDefaults.ATTEMPTS` (`3`) | Total attempts including the first; ignored by `direct` |
| `backoff` | `{ type: TMailBackoffType; delay: IDuration }` | `internal-queue`: 1s fixed; `bullmq`: 1s exponential | Retry delay strategy (`'fixed'` or `'exponential'`); ignored by `direct` |

## Constants

For `MailErrors` and `MailErrorCodes`, see [Error Reference](./errors).

| Constant | Value | Meaning |
|---|---|---|
| `MailDefaults.BATCH_CONCURRENCY` | `5` | Default `sendBatch()` concurrency |
| `MailDefaults.FALLBACK_FROM` | `'noreply@example.com'` | Fallback `from` when unset |
| `MailDefaults.MAX_ATTACHMENT_SIZE` | `{ value: 25, unit: SizeUnits.MEGABYTE }` | Default combined attachment limit |
| `MailDefaults.SUBJECT` | `'No Subject'` | Fallback subject in `sendTemplate()` |
| `MailDefaults.ATTEMPTS` | `3` | Default queue attempts |
| `MailDefaults.BACKOFF_DELAY` | `{ value: 1, unit: DurationUnits.SECOND }` | Default queue retry delay |
| `MailDefaults.FAILED_JOB_RETENTION` | `{ age: 604800, count: 1000 }` | Failed BullMQ job retention (7 days, max 1000 jobs) |
| `MailProviders` | `NODEMAILER`, `MAILGUN`, `AMAZON_SES`, `CUSTOM` | `'nodemailer'`, `'mailgun'`, `'amazon-ses'`, `'custom'` |
| `MailTemplateFormats` | `HTML`, `TEXT` | `'html'`, `'text'` |
| `MailTemplateMissingModes` | `EMPTY`, `KEEP`, `THROW` | `'empty'`, `'keep'`, `'throw'` |
| `MailQueueExecutorTypes` | `DIRECT`, `INTERNAL_QUEUE`, `BULLMQ` | `'direct'`, `'internal-queue'`, `'bullmq'` |
| `BullMQExecutorModes` | `QUEUE_ONLY`, `WORKER_ONLY`, `BOTH` | `'queue-only'`, `'worker-only'`, `'both'` |
| `MailBackoffTypes` | `FIXED`, `EXPONENTIAL` | `'fixed'`, `'exponential'` |
| `MailQueueJobNames.SEND_VERIFICATION_EMAIL` | `'send-verification-email'` | BullMQ job name |
| `MailExecutorErrors.PROCESSOR_NOT_SET` | `'Processor not set. Call setProcessor() first.'` | Missing processor error message |
| `MailExecutorErrors.CLOSED` | `'The executor is closed and takes no more jobs.'` | Internal queue closed error message |

## `MailService` and message types

### `IMailService` methods

| Method | Signature | Behavior |
|---|---|---|
| `send` | `(message: IMailMessage) => Promise<IMailSendResult>` | Validates message, applies default `from`, resolves attachments to bytes, calls `transport.send()`. Re-throws `ApplicationError` unchanged; wraps other throws as `500` `SEND_FAILED` and releases attachment streams. |
| `sendBatch` | `(messages: IMailMessage[], options?: { concurrency?: number }) => Promise<IMailSendResult[]>` | Runs `send()` with `Execution.withLimit()` (default concurrency `5`). Per-message throws become `{ success: false, error }`; batch-level failures throw `500` `BATCH_SEND_FAILED`. |
| `sendTemplate` | `(opts: { templateName: string; data: Record<string, unknown>; recipients: string \| string[]; options?: Partial<IMailMessage> }) => Promise<IMailSendResult>` | Renders template body and template subject (`TEXT` format) unconditionally before applying `options.subject` verbatim if set (missing keys in the template subject still fail under `requireValidate: true` or `missing: 'throw'`), then calls `send()`. Throws `500` `INVALID_CONFIGURATION` if `templateEngine` was not injected. |
| `verify` | `() => Promise<boolean>` | Calls `transport.verify()`; wraps throws as `500` `VERIFICATION_FAILED`. |

### Protected methods (`MailService`)

- **`validateMessage(message: IMailMessage): void`** - Checks non-empty `to`, truthy `subject`, truthy `text` or `html`, then runs `MailMessage.assertText({ message })` and `MailMessage.assertHeaders({ message })`. Throws `400` `MailErrors.*` before calling the transport (see [Error Reference](./errors)).
- **`getDefaultFrom(): string`** - Returns `MailDefaults.FALLBACK_FROM` if `options.from` is unset, `options.from` if `options.fromName` is unset, or `"${escapedFromName}" <${from}>` using `MailMIME.escapeQuotedString()`.

### `IMailMessage`

| Field | Type | Default | Notes |
|---|---|---|---|
| `from` | `string` | `getDefaultFrom()` | Optional per-message override |
| `to` | `string \| string[]` | required | Must be non-empty |
| `cc` | `string \| string[]` | `undefined` | Carbon copy recipients |
| `bcc` | `string \| string[]` | `undefined` | Blind carbon copy recipients |
| `replyTo` | `string` | `undefined` | Reply-To address |
| `subject` | `string` | required | Must be non-empty; `options.subject` in `sendTemplate()` is sent verbatim |
| `text` | `string` | `undefined` | Plain-text body; must be a string (at least one of `text` or `html` required) |
| `html` | `string` | `undefined` | HTML body; must be a string |
| `attachments` | `IMailAttachment[]` | `undefined` | Resolved to `content` bytes by `MailService.send()` |
| `headers` | `Record<string, string>` | `undefined` | Printable ASCII names without `:`; values without CR/LF/NUL |
| `requireValidate` | `boolean` | `false` | Consumed by `sendTemplate()` for template rendering; stripped before transport |
| `missing` | `TMailTemplateMissing` | `MailTemplateMissingModes.EMPTY` | Consumed by `sendTemplate()` for template rendering; stripped before transport |
| `[key: string]` | `unknown` | `undefined` | Forwarded only to `custom` transports; built-in transports ignore unknown keys |

### `IMailAttachment` and `IMailSendResult`

| `IMailAttachment` field | Type | Default | Notes |
|---|---|---|---|
| `content` | `string \| Buffer \| Uint8Array \| Readable \| ReadableStream<Uint8Array>` | `undefined` | Takes precedence over `path` when both are set |
| `path` | `string` | `undefined` | Read only inside `attachmentRoot`; dropped after resolution |
| `encoding` | `BufferEncoding` | `'utf-8'` | Decoding for string `content`; dropped after resolution |
| `filename` | `string` | `basename(path)` when read from `path` | Attachment filename |
| `contentType` | `string` | Inferred from filename extension when read from `path` | MIME type |
| `cid` | `string` | `undefined` | Marks attachment inline (`cid:<value>`) |

`IMailSendResult`: `{ success: boolean; messageId?: string; response?: unknown; error?: string }`.

## `TemplateEngineService` (`IMailTemplateEngine`)

| Method | Signature | Behavior |
|---|---|---|
| `registerTemplate` | `(opts: { name: string; content: string; options?: Partial<ITemplate> }) => void` | Registers or overwrites an in-memory template. Note: `IMailTemplateEngine` declares only `{ name, content }`; pass `options` (`subject`, `description`) via `TemplateEngineService`. |
| `render` | `(opts: { templateData?: string; templateName?: string; data: Record<string, unknown>; requireValidate?: boolean; missing?: TMailTemplateMissing; format?: TMailTemplateFormat }) => string` | Renders raw `templateData` or registered `templateName`. Defaults: `format = 'html'`, `missing = 'empty'`, `requireValidate = false`. |
| `validateTemplateData` | `(opts: { template: string; data: Record<string, unknown> }) => { isValid: boolean; missingKeys: string[]; allKeys: string[] }` | Checks own-property lookup for every top-level placeholder outside sections. |
| `getTemplate` | `(name: string) => ITemplate \| undefined` | Returns the registered `ITemplate` or `undefined`. |
| `listTemplates` | `() => ITemplate[]` | Returns all registered templates. |
| `hasTemplate` | `(name: string) => boolean` | Returns whether `name` is registered. |
| `removeTemplate` | `(name: string) => boolean` | Deletes `name` and returns whether it existed. |
| `clearTemplates` | `() => void` | Empties the registry (`TemplateEngineService` class only; not on `IMailTemplateEngine`). |
| `renderSimpleTemplate` | `(template: string, data: Record<string, unknown>, opts?: { requireValidate?: boolean; missing?: TMailTemplateMissing; format?: TMailTemplateFormat }) => string` | Direct render helper called by `render()` (`TemplateEngineService` class only). |

`ITemplate`: `{ name: string; content?: string; subject?: string; description?: string }`.

## Transports (`IMailTransport`)

`IMailTransport`: `{ send(message: IMailMessage): Promise<IMailSendResult>; verify(): Promise<boolean>; close?(): Promise<void> }`.

| Transport | `send()` mapping | `verify()` | `close()` |
|---|---|---|---|
| `NodemailerTransportHelper` | Joins `to` arrays with `', '`; passes `cc`/`bcc` through; sets `disableFileAccess: true` and `disableUrlAccess: true`; catches errors into `{ success: false, error }` | `transporter.verify()` -> `boolean` | `transporter.close()` |
| `MailgunTransportHelper` | Coerces `to` to an array; maps `replyTo` to `h:Reply-To` and `headers` to `h:<key>`; sends `cid` attachments in `inline` (named by `cid`) and others in `attachment`; catches errors | Test-mode send to `verify@<domain>` with `o:testmode: 'yes'` -> `boolean` | None |
| `AmazonSESTransportHelper` | Builds raw MIME via `MailMIME.buildRawMessage()`, RFC 2047-encodes `FromEmailAddress`, splits `to`/`cc`/`bcc`, issues `SendEmailCommand` (`Content.Raw`); catches errors | `GetAccountCommand` -> `SendingEnabled === true` | `client.destroy?.()` |

Calling a built-in transport directly (bypassing `MailService`) skips `MailMessage.assertHeaders()` and `maxAttachmentSize` (no size cap). Built-in transports still refuse `attachment.path` because they have no `attachmentRoot`.

## Queue executors (`IMailQueueExecutor`)

`IMailQueueExecutor`: `{ enqueueVerificationEmail(email: string, options?: IMailQueueOptions): Promise<IMailQueueResult>; setProcessor(processor: (email: string) => Promise<IMailProcessorResult>): TValueOrPromise<void>; close?(): Promise<void> }`.

| Executor | Extra methods / options | `close()` behavior |
|---|---|---|
| `DirectMailExecutorHelper` | None (`enqueueVerificationEmail` returns `{ queued: false, message, result }`) | No `close()` |
| `InternalQueueMailExecutorHelper` | None (`jobId`: `job_<counter>_<timestamp>`) | Sets closed flag and clears pending `setTimeout` timers; does not call `SequentialQueueHelper.close()` or drain in-flight jobs before `mail.transport.close` runs |
| `BullMQMailExecutorHelper` | `setProcessor(fn, opts?)` (`numberOfWorkers` default `1`, `concurrencyPerWorker` default `5`, `lockDuration` default `30s`), `addWorker({ workerIdentifier, concurrency?, lockDuration? })` (does not enforce `mode !== 'queue-only'`), `removeWorker(index)`, `clearWorkers()` (logs close errors instead of throwing), `getWorkerCount()`, `getMode()` | Closes every worker, then closes queue; throws combined error if any step fails; leaves the caller's Redis helper open |

Result and payload types:

- `IMailQueueResult`: `{ jobId?: string; queued: boolean; message: string; result?: IMailProcessorResult }`
- `IMailProcessorResult`: `{ success: boolean; message: string; expiresIn: IDuration; nextResendAt?: string }` (`expiresInMinutes` is refused at compile time)
- `IQueueJobPayload`: `{ id: string; email: string; options?: IMailQueueOptions; attempts: number; scheduledAt: number }`

## Verification generators and utilities

`IVerificationGenerationOptions` (all four fields required; `tokenBytes`, `codeExpiryMinutes`, and `tokenExpiryHours` are refused at compile time):

| Option | Type | Default | Bounds |
|---|---|---|---|
| `codeLength` | `number` | required | `1` to `14` (`10 ** length <= 2 ** 48`) |
| `tokenLength` | `number` | required | Integer `>= 16` (bytes of randomness) |
| `codeExpiry` | `IDuration` | required | Non-negative duration (`0` allowed) |
| `tokenExpiry` | `IDuration` | required | Non-negative duration (`0` allowed) |

`IVerificationData`: `{ verificationCode: string; codeGeneratedAt: string; codeExpiresAt: string; codeAttempts: number; verificationToken: string; tokenGeneratedAt: string; tokenExpiresAt: string; lastCodeSentAt: string }`.

Utility classes:

| Class | Static methods |
|---|---|
| `MailGuard` | `isTransport(value: unknown): value is IMailTransport`, `isValidOptions(options: unknown): options is TMailOptions` |
| `MailMessage` | `assertHeaderValue({ field, value })`, `assertHeaders({ message })`, `assertText({ message })`, `splitAddresses({ value })` |
| `MailMIME` | `escapeQuotedString({ value })`, `formatAddressHeader({ value })`, `buildRawMessage({ message })` |
| `MailTemplateRenderer` | `render({ template, data, format?, missing?, onEmpty? })`, `readKeys({ template })`, `read({ data, key })` |

## See also

- [Overview](./) - quick start, transport selection, and component architecture
- [Usage & Examples](./usage) - sending, attachments, templates, queue executors, and verification flows
- [Error Reference](./errors) - error codes and troubleshooting
