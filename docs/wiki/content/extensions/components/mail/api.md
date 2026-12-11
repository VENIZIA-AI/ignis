---
title: Mail Component - Full Reference
description: Binding keys, configuration options, interfaces, and internal implementation of the Mail component
difficulty: intermediate
---

# Mail Component Reference

Every binding key, configuration variant, interface, and internal mechanism of `MailComponent`. For the task-oriented walkthrough, see [Usage & Examples](./usage).

**Files:**

- [`packages/core-server/src/components/mail/component/component.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/component/component.ts)
- [`packages/core-server/src/components/mail/common/types/`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/core-server/src/components/mail/common/types)
- [`packages/core-server/src/components/mail/common/constants.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/common/constants.ts)
- [`packages/core-server/src/components/mail/common/keys.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/common/keys.ts)
- [`packages/core-server/src/components/mail/services/mail.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/services/mail.service.ts)
- [`packages/core-server/src/components/mail/services/template.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/services/template.service.ts)
- [`packages/core-server/src/components/mail/services/generators/`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/core-server/src/components/mail/services/generators)
- [`packages/core-server/src/components/mail/providers/mail-transporter.provider.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/providers/mail-transporter.provider.ts)
- [`packages/core-server/src/components/mail/providers/mail-queue-executor.provider.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/providers/mail-queue-executor.provider.ts)
- [`packages/core-server/src/components/mail/helpers/transporters/nodemail-transporter.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/transporters/nodemail-transporter.helper.ts)
- [`packages/core-server/src/components/mail/helpers/transporters/mailgun-transporter.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/transporters/mailgun-transporter.helper.ts)
- [`packages/core-server/src/components/mail/helpers/transporters/amazon-ses-transporter.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/transporters/amazon-ses-transporter.helper.ts)
- [`packages/core-server/src/components/mail/helpers/executors/direct-executor.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/executors/direct-executor.helper.ts)
- [`packages/core-server/src/components/mail/helpers/executors/internal-queue-executor.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/executors/internal-queue-executor.helper.ts)
- [`packages/core-server/src/components/mail/helpers/executors/bull-mq-executor.helper.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/executors/bull-mq-executor.helper.ts)
- [`packages/core-server/src/components/mail/utilities/type.utility.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/utilities/type.utility.ts)
- [`packages/core-server/src/components/mail/utilities/verification.utility.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/utilities/verification.utility.ts)

## Quick reference

| Item | Value |
|------|-------|
| Package | `@venizia/ignis` |
| Subpath | `@venizia/ignis/mail` |
| Component class | `MailComponent` |
| Runtime | Bun |

| Component | Purpose |
|-----------|---------|
| `MailComponent` | Registers mail services, transporters, generators, and the queue executor |
| `MailService` | `send()`, `sendBatch()`, `sendTemplate()`, `verify()` |
| `TemplateEngineService` | <code v-pre>{{variable}}</code> and section (<code v-pre>{{#list}}</code>) renderer, in-memory template registry |
| `NodemailerTransportHelper` | SMTP transport via `nodemailer` |
| `MailgunTransportHelper` | Mailgun HTTP API transport via `mailgun.js` |
| `AmazonSesTransportHelper` | Amazon SES HTTPS API transport via `@aws-sdk/client-sesv2` |
| `DirectMailExecutorHelper` | Runs the processor immediately, no queue |
| `InternalQueueMailExecutorHelper` | In-memory queue (`SequentialQueueHelper`) |
| `BullMQMailExecutorHelper` | Redis-backed queue, distributed workers |
| `MailTransportProvider` | Factory: `TMailOptions` -> `IMailTransport` |
| `MailQueueExecutorProvider` | Factory: `TMailQueueExecutorConfig` -> `IMailQueueExecutor` |
| `NumericCodeGenerator` | Cryptographically random numeric codes |
| `RandomTokenGenerator` | Cryptographically random base64url tokens |
| `DefaultVerificationDataGenerator` | Composes both generators into an `IVerificationData` |

## Import paths

```typescript
import {
  MailComponent,
  MailKeys,
  MailProviders,
  MailErrorCodes,
  MailErrors,
  MailDefaults,
  MailExecutorErrors,
  MailQueueExecutorTypes,
  BullMQExecutorModes,
  MailTemplateFormats,
  MailBackoffTypes,
  MailService,
  TemplateEngineService,
  NumericCodeGenerator,
  RandomTokenGenerator,
  DefaultVerificationDataGenerator,
  MailTransportProvider,
  MailQueueExecutorProvider,
} from '@venizia/ignis/mail';

import type {
  TMailOptions,
  IBaseMailOptions,
  INodemailerMailOptions,
  IMailgunMailOptions,
  IAmazonSesMailOptions,
  ICustomMailOptions,
  IGenericMailOptions,
  IMailService,
  IMailTemplateEngine,
  TMailTemplateFormat,
  IMailMessage,
  IMailSendResult,
  IMailTransport,
  IMailAttachment,
  IMailQueueExecutor,
  TMailQueueExecutorConfig,
  IMailQueueOptions,
  IMailQueueResult,
  IMailProcessorResult,
  ITemplate,
  IVerificationCodeGenerator,
  IVerificationTokenGenerator,
  IVerificationDataGenerator,
  IVerificationData,
  IVerificationGenerationOptions,
  TMailProvider,
  TNodemailerConfig,
  TNodemailerModule,
  TMailgunConfig,
  TMailgunModule,
  TAmazonSesConfig,
  TAmazonSesModule,
} from '@venizia/ignis/mail';
```

## Architecture

```
  ┌─────────────────────────────────────────────────┐
  │               Your Application                   │
  │                                                   │
  │  preConfigure()                                   │
  │    ├── this.component(MailComponent, { options }) │
  │    │     or binds MailKeys.MAIL_OPTIONS by hand   │
  │    └── binds MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG │
  │          (optional -- defaults to `direct`)       │
  └───────────────────────┬─────────────────────────┘
                          │
                          ▼
  ┌─────────────────────────────────────────────────┐
  │        MailComponent.configure(opts?)             │
  │    binds MAIL_OPTIONS from the call site,         │
  │    then calls binding() -- at registerComponents  │
  └───────────────────────┬─────────────────────────┘
                          │
                          ▼
  ┌─────────────────────────────────────────────────┐
  │               MailComponent.binding()             │
  │                                                   │
  │    ├── initGenerators()   (transient bindings)    │
  │    │     ├── NumericCodeGenerator                 │
  │    │     ├── RandomTokenGenerator                 │
  │    │     └── DefaultVerificationDataGenerator     │
  │    │                                               │
  │    ├── initProviders()    (singleton bindings)     │
  │    │     ├── MailTransportProvider                 │
  │    │     └── MailQueueExecutorProvider              │
  │    │                                               │
  │    ├── initServices()     (singleton bindings)     │
  │    │     ├── MailService                            │
  │    │     └── TemplateEngineService                  │
  │    │                                               │
  │    └── createAndBindInstances()                   │
  │          ├── Transport Instance  ◄── MAIL_OPTIONS  │
  │          ├── Queue Executor      ◄── QUEUE_CONFIG  │
  │          │                          (or the direct   │
  │          │                           default)        │
  │          └── stop hooks: executor, then transport  │
  └─────────────────────────────────────────────────┘
```

On application stop, two post-stop hooks run: `mail.queue-executor.close` (the executor's `close()`: workers, queue, timers) and then `mail.transport.close` (the transport's `close()`: the SMTP pool, the SES client). An executor or transport without a `close()` is skipped. The Redis helper of a BullMQ executor stays yours to close.

`MailService` and the queue executor are **independent** consumers of the transport/config. `IMailQueueExecutor` never calls `MailService`. See [How it works](./#how-it-works) on the Overview for that distinction.

**Source:** [`component.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/component/component.ts)

## Binding keys

| Key | Constant | Type | Required | Default |
|-----|----------|------|----------|---------|
| `@app/components/mail/options` | `MailKeys.MAIL_OPTIONS` | `TMailOptions` | **Yes** | -- |
| `@app/components/mail/queue/executor-config` | `MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG` | `TMailQueueExecutorConfig` | No | `{ type: MailQueueExecutorTypes.DIRECT }` |
| `@app/components/mail/service` | `MailKeys.MAIL_SERVICE` | `IMailService` | No | `MailService` (singleton) |
| `@app/components/mail/services/template-engine` | `MailKeys.MAIL_TEMPLATE_ENGINE` | `IMailTemplateEngine` | No | `TemplateEngineService` (singleton) |
| `@app/components/mail/transport-provider` | `MailKeys.MAIL_TRANSPORT_PROVIDER` | `TGetMailTransportFn` | No | `MailTransportProvider` (singleton) |
| `@app/components/mail/transport-instance` | `MailKeys.MAIL_TRANSPORT_INSTANCE` | `IMailTransport` | No | Created by the component |
| `@app/components/mail/queue-executor-provider` | `MailKeys.MAIL_QUEUE_EXECUTOR_PROVIDER` | `TGetMailQueueExecutorFn` | No | `MailQueueExecutorProvider` (singleton) |
| `@app/components/mail/queue-executor-instance` | `MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE` | `IMailQueueExecutor` | No | Created by the component |
| `@app/components/mail/verification/code-generator` | `MailKeys.MAIL_VERIFICATION_CODE_GENERATOR` | `IVerificationCodeGenerator` | No | `NumericCodeGenerator` (transient) |
| `@app/components/mail/verification/token-generator` | `MailKeys.MAIL_VERIFICATION_TOKEN_GENERATOR` | `IVerificationTokenGenerator` | No | `RandomTokenGenerator` (transient) |
| `@app/components/mail/verification/data-generator` | `MailKeys.MAIL_VERIFICATION_DATA_GENERATOR` | `IVerificationDataGenerator` | No | `DefaultVerificationDataGenerator` (transient) |

> [!IMPORTANT]
> `MailKeys.MAIL_OPTIONS` is the only value `MailComponent` requires. It throws `Mail options not configured` in `binding()` if the key is still unbound by then. `MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG` is read with `isOptional: true` -- when it is not bound, `createAndBindInstances()` falls back to `{ type: MailQueueExecutorTypes.DIRECT }` rather than failing startup.

There are two ways to supply `MAIL_OPTIONS`, and neither imposes an ordering rule:

| How | What happens |
|---|---|
| `this.component(MailComponent, { options })` | `configure()` binds `MAIL_OPTIONS`, then runs `binding()` |
| `this.bind({ key: MailKeys.MAIL_OPTIONS }).toValue(...)` | The key is already bound when `binding()` reads it |

With `this.component(MailComponent, { options })`, the application stores the options against the component's binding key. `MailComponent.configure(opts)` then binds `MAIL_OPTIONS` itself and runs `binding()`.

`configure()` runs at the `registerComponents` boot step, four steps after `preConfigure()` returns. A `this.bind()` placed anywhere in `preConfigure()` therefore lands in time, before or after `this.component(...)`. Supply both and the call-site options win - `configure()` rebinds the key.

**Source:** [`common/keys.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/common/keys.ts)

## Configuration

### Transport options (`TMailOptions`)

A discriminated union on `provider`, extending `IBaseMailOptions`:

<!-- docs-code: off -->
```typescript
interface IBaseMailOptions {
  from?: string;
  fromName?: string;
  attachmentRoot?: string;
  maxAttachmentBytes?: number;
}

interface INodemailerMailOptions extends IBaseMailOptions {
  provider: 'nodemailer';
  config: TNodemailerConfig; // SMTPTransport | SMTPTransport.Options | string
  module?: TNodemailerModule; // the peer itself; see "Peer dependency loading"
}

interface IMailgunMailOptions extends IBaseMailOptions {
  provider: 'mailgun';
  config: TMailgunConfig; // { username, key, domain, url? } plus other mailgun.js client options
  module?: TMailgunModule; // the peer itself; see "Peer dependency loading"
}

interface IAmazonSesMailOptions extends IBaseMailOptions {
  provider: 'amazon-ses';
  config: TAmazonSesConfig; // { region, credentials?, endpoint? }
  module?: TAmazonSesModule; // the peer itself; see "Peer dependency loading"
}

interface ICustomMailOptions extends IBaseMailOptions {
  provider: 'custom';
  config: IMailTransport; // Must implement send() and verify()
}

interface IGenericMailOptions extends IBaseMailOptions {
  provider: string;
  config: Record<string, unknown>;
}

type TMailOptions =
  | INodemailerMailOptions
  | IAmazonSesMailOptions
  | IMailgunMailOptions
  | ICustomMailOptions
  | IGenericMailOptions;
```
<!-- docs-code: on -->

Every provider shares the `IBaseMailOptions` fields:

| Option | Type | Default | Meaning |
|---|---|---|---|
| `from` | `string` | - | Default sender when a message sets no `from` |
| `fromName` | `string` | - | Display name rendered around `from` as `"fromName" <from>` |
| `attachmentRoot` | `string` | - | The only directory an `attachment.path` is read from |
| `maxAttachmentBytes` | `number` | `26214400` (25 MB) | Decoded bytes of attachment content one message may carry |

`attachmentRoot` must be an absolute path to an existing directory; unset, every `path` is refused. `maxAttachmentBytes` counts all attachments of one message together and must be a positive integer.

Both are checked when the component starts; a bad value fails the boot with `Invalid mail options | <option> ...` (`INVALID_CONFIGURATION`, 500).

See [Attachments](./usage#attachments) for how both apply.

**Nodemailer (SMTP with basic auth):**

```typescript
{
  provider: MailProviders.NODEMAILER,
  from: 'noreply@example.com',
  fromName: 'Example App',
  config: {
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: 'your-email@gmail.com', pass: 'your-app-password' },
  },
}
```

**Nodemailer (OAuth2):**

```typescript
{
  provider: MailProviders.NODEMAILER,
  from: AppEnvs.get('APP_ENV_MAIL_FROM', { defaultValue: 'noreply@example.com' }),
  fromName: AppEnvs.get('APP_ENV_MAIL_FROM_NAME', { defaultValue: 'Example App' }),
  config: {
    host: AppEnvs.get('APP_ENV_MAIL_HOST', { defaultValue: 'smtp.gmail.com' }),
    port: AppEnvs.get('APP_ENV_MAIL_PORT', {
      transform: raw => Parser.toNumber({ input: raw }),
      defaultValue: 465,
    }),
    secure: AppEnvs.get('APP_ENV_MAIL_SECURE', {
      transform: raw =>
        raw === undefined
          ? undefined
          : Parser.toBoolean({ input: raw, name: 'APP_ENV_MAIL_SECURE' }),
      defaultValue: true,
    }),
    auth: {
      type: 'oauth2',
      user: AppEnvs.get('APP_ENV_MAIL_USER'),
      clientId: AppEnvs.get('APP_ENV_MAIL_CLIENT_ID'),
      clientSecret: AppEnvs.get('APP_ENV_MAIL_CLIENT_SECRET'),
      refreshToken: AppEnvs.get('APP_ENV_MAIL_REFRESH_TOKEN'),
    },
  },
}
```

`APP_ENV_MAIL_*` is an app-level convention, not a framework-defined env var. `AppEnvs.get()` reads whatever variables your wrapper component chooses to look up. A matching `.env`:

```
APP_ENV_MAIL_HOST=smtp.gmail.com
APP_ENV_MAIL_PORT=465
APP_ENV_MAIL_SECURE=true
APP_ENV_MAIL_USER=your-email@gmail.com
APP_ENV_MAIL_CLIENT_ID=your-oauth2-client-id
APP_ENV_MAIL_CLIENT_SECRET=your-oauth2-client-secret
APP_ENV_MAIL_REFRESH_TOKEN=your-oauth2-refresh-token
```

> [!TIP]
> For Gmail OAuth2, follow [Google's OAuth2 setup guide](https://developers.google.com/gmail/api/auth/web-server) to obtain the client ID, secret, and refresh token.

**Mailgun:**

```typescript
{
  provider: MailProviders.MAILGUN,
  from: 'noreply@example.com',
  fromName: 'Example App',
  config: {
    username: 'api',                        // required -- mailgun.js client username
    key: AppEnvs.get('MAILGUN_API_KEY'),        // required -- Mailgun API key
    domain: 'mg.example.com',                // required
    host: 'api.eu.mailgun.net',              // optional -- EU region
  },
}
```

> [!IMPORTANT]
> `MailgunTransportHelper` validates `username`, `key`, and `domain` on construction. It throws `Invalid Mailgun configuration | Missing required keys: <keys>` if any is missing. This check runs even though `TMailgunConfig`'s only *typed* requirement is `domain` - `username` and `key` are checked at runtime, not by the type.

**Amazon SES:**

```typescript
{
  provider: MailProviders.AMAZON_SES,
  from: 'noreply@example.com',
  fromName: 'Example App',
  config: {
    region: 'ap-southeast-1',                 // required
    credentials: {                            // optional -- omit to use the ambient AWS credential chain
      accessKeyId: AppEnvs.get('AWS_ACCESS_KEY_ID'),
      secretAccessKey: AppEnvs.get('AWS_SECRET_ACCESS_KEY'),
    },
    endpoint: 'https://email.ap-southeast-1.amazonaws.com', // optional
  },
}
```

> [!NOTE]
> This provider is the SES **HTTPS API** path, through the optional peer `@aws-sdk/client-sesv2`. SES over SMTP goes through `MailProviders.NODEMAILER` instead, with SES's SMTP host and credentials.

**Custom transport:**

```typescript
{
  provider: MailProviders.CUSTOM,
  from: 'noreply@example.com',
  config: myTransportImplementingIMailTransport, // must have send() and verify()
}
```

**Generic provider (extensibility escape hatch):**

```typescript
{
  provider: 'sendgrid',
  from: 'noreply@example.com',
  config: { apiKey: AppEnvs.get('SENDGRID_API_KEY') },
}
```

> [!WARNING]
> `IGenericMailOptions` falls through to the `default` case in `MailTransportProvider` and throws `Unsupported mail provider: <provider>`. The framework's built-in provider does not handle it. `IGenericMailOptions` exists only so you can bind a **custom** `MailTransportProvider` that recognizes the provider string.

### Queue executor options (`TMailQueueExecutorConfig`)

```typescript
type TMailQueueExecutorConfig =
  | { type: typeof MailQueueExecutorTypes.DIRECT; options?: never }
  | { type: typeof MailQueueExecutorTypes.INTERNAL_QUEUE; options: IInternalQueueMailExecutorOpts }
  | { type: typeof MailQueueExecutorTypes.BULLMQ; options: IBullMQMailExecutorOpts };

interface IInternalQueueMailExecutorOpts {
  identifier: string;
}

interface IBullMQMailExecutorOpts {
  redis: IRedisHelper; // a ready single, cluster or sentinel helper; the application closes it, and sets maxRetry: -1 so it keeps reconnecting
  queue: { identifier: string; name: string };
  mode: TConstValue<typeof BullMQExecutorModes>; // REQUIRED -- no default
  module?: typeof import('bullmq'); // bullmq itself, for a compiled binary
}
```

`type` picks the executor, and the types require the `options` that executor needs. The direct executor takes none (`options?: never`), so every variant reads `config.options` the same way.

```typescript
// Direct (also the implicit default when MAIL_QUEUE_EXECUTOR_CONFIG is unbound)
{ type: MailQueueExecutorTypes.DIRECT }

// Internal queue (in-memory)
{ type: MailQueueExecutorTypes.INTERNAL_QUEUE, options: { identifier: 'mail-internal-queue' } }

// BullMQ (Redis-backed)
{
  type: MailQueueExecutorTypes.BULLMQ,
  options: {
    redis: new RedisSingleHelper({
      name: 'mail-redis',
      host: 'localhost',
      port: 6379,
      password: 'your-redis-password',
    }), // or a RedisSentinelHelper / RedisClusterHelper
    queue: { identifier: 'mail-queue', name: 'mail-queue' },
    mode: BullMQExecutorModes.BOTH, // QUEUE_ONLY | WORKER_ONLY | BOTH -- required, no default
  },
}
```

**Choosing an executor:**

| Executor | Use when | Why |
|---|---|---|
| `direct` | Development or low-volume apps | No queueing overhead |
| `internal-queue` | Single-instance apps, moderate volume | In-memory, with retry |
| `bullmq` | Distributed or high-volume systems | Redis-backed, configurable concurrency/priority/backoff |

**Source:** [`common/types/`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/core-server/src/components/mail/common/types)

### Constants

| Constant | Value | Description |
|----------|-------|-------------|
| `MailDefaults.BATCH_CONCURRENCY` | `5` | Default concurrent sends in `sendBatch()` |
| `MailDefaults.FALLBACK_FROM` | `'noreply@example.com'` | Used by `getDefaultFrom()` when `options.from` is unset |
| `MailDefaults.MAX_ATTACHMENT_BYTES` | `25 * 1024 * 1024` | Default `maxAttachmentBytes` |
| `MailDefaults.SUBJECT` | `'No Subject'` | The subject of a template mail that has none |
| `MailDefaults.ATTEMPTS` | `3` | Tries per queued mail, the first included |
| `MailDefaults.BACKOFF_DELAY_MS` | `1000` | Default retry delay of both queue executors |
| `MailDefaults.FAILED_JOB_RETENTION` | `{ age: 604800, count: 1000 }` | How long (seconds) and how many failed BullMQ mail jobs stay in Redis |
| `MailTemplateFormats.HTML` / `TEXT` | `'html'` / `'text'` | Whether <code v-pre>{{key}}</code> is HTML-escaped (`HTML`, the default) or inserted as it is (`TEXT`) |
| `MailQueueJobNames.SEND_VERIFICATION_EMAIL` | `'send-verification-email'` | The BullMQ job name |
| `MailExecutorErrors.PROCESSOR_NOT_SET` | `'Processor not set. Call setProcessor() first.'` | Thrown by all three queue executors |
| `MailExecutorErrors.CLOSED` | `'The executor is closed and takes no more jobs.'` | Thrown by the internal queue executor after `close()` |
| `MailQueueExecutorTypes.DIRECT` | `'direct'` | Immediate execution |
| `MailQueueExecutorTypes.INTERNAL_QUEUE` | `'internal-queue'` | In-memory queue |
| `MailQueueExecutorTypes.BULLMQ` | `'bullmq'` | Redis-backed queue |
| `BullMQExecutorModes.QUEUE_ONLY` | `'queue-only'` | Producer only (enqueue) |
| `BullMQExecutorModes.WORKER_ONLY` | `'worker-only'` | Consumer only (process) |
| `BullMQExecutorModes.BOTH` | `'both'` | Full duplex (produce + consume) |

#### `MailErrorCodes` and `MailErrors`

The codes of the 4xx errors a client can fix are the **literal** strings of the `MailErrors` catalog, so a consumer gets autocomplete on them: `MailErrors.TEMPLATE_NOT_FOUND.message.code` is typed `'core.mail.template_not_found'`. Raise one with `getError({ error: MailErrors.X })`.

| `MailErrors` entry | Code | Status | Description |
|---|---|---|---|
| `INVALID_CONFIGURATION` | `'core.mail.invalid_configuration'` | 400 (500 where the setup, not the caller, is wrong) | Invalid or missing configuration (transport, template engine, subject, body) |
| `INVALID_RECIPIENT` | `'core.mail.invalid_recipient'` | 400 | Missing or empty recipient address |
| `INVALID_HEADER` | `'core.mail.invalid_header'` | 400 | A line break or control character in an address, the subject or a header, or a bad header name |
| `TEMPLATE_NOT_FOUND` | `'core.mail.template_not_found'` | 404 | Template name not found in registry |
| `TEMPLATE_INVALID` | `'core.mail.template_invalid'` | 400 | A malformed template, an unsupported tag, or a function or an object where text goes |
| `ATTACHMENT_PATH_REFUSED` | `'core.mail.attachment_path_refused'` | 400 | An attachment `path` outside `attachmentRoot`, with no root set, or an `href`/`raw` source |
| `BODY_SOURCE_REFUSED` | `'core.mail.body_source_refused'` | 400 | `text` or `html` is not a string |
| `ATTACHMENT_TOO_LARGE` | `'core.mail.attachment_too_large'` | 413 | A message's attachments are over `maxAttachmentBytes` |

`MailErrorCodes` holds only the codes of the server-side failures, which are not in the catalog. Built through `MessageCode.build()`, so every value is lower-case:

| Constant | Value | Description |
|----------|-------|-------------|
| `MailErrorCodes.SEND_FAILED` | `'core.mail.send_failed'` | Single email send failed |
| `MailErrorCodes.VERIFICATION_FAILED` | `'core.mail.verification_failed'` | Transport connection verification failed |
| `MailErrorCodes.BATCH_SEND_FAILED` | `'core.mail.batch_send_failed'` | Batch email operation failed |

**Source:** [`common/constants.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/common/constants.ts)

## `IMailService` interface

```typescript
interface IMailService {
  send(message: IMailMessage): Promise<IMailSendResult>;

  sendBatch(
    messages: IMailMessage[],
    options?: { concurrency?: number },
  ): Promise<IMailSendResult[]>;

  sendTemplate(opts: {
    templateName: string;
    data: Record<string, unknown>;
    recipients: string | string[];
    options?: Partial<IMailMessage>;
  }): Promise<IMailSendResult>;

  verify(): Promise<boolean>;
}
```

**`send(message)`**

1. `validateMessage()` throws for missing `to`, missing `subject`, missing both `text`/`html`, a non-string body, or a header problem (400, see below).
2. Merges `message.from` with `getDefaultFrom()` if unset.
3. Delegates to `transport.send()`.
4. Returns `{ success, messageId, error? }`.
5. If the transport throws, and the error is **not** already an `ApplicationError`, it is caught and re-thrown as `MailErrorCodes.SEND_FAILED` (500).
6. An `ApplicationError` thrown earlier in the same `try` block - for example, from `validateMessage()` - is re-thrown as-is, unchanged.

**`sendBatch(messages, options?)`**

Sends every message via `send()` with concurrency bounded by `Execution.withLimit()`, default `MailDefaults.BATCH_CONCURRENCY` (`5`). A `send()` that throws is caught per-message and downgraded to `{ success: false, error }`; a failure in the batch operation itself throws `MailErrorCodes.BATCH_SEND_FAILED`.

**`sendTemplate(opts)`**

Renders a registered template and sends it. Subject resolution order: `options.subject` -> the template's own `subject` (rendered as `MailTemplateFormats.TEXT`, so never HTML-escaped) -> `MailDefaults.SUBJECT` (`'No Subject'`). The message is `{ ...rest, to: recipients, subject, html }`: `options.to` and `options.html` do not replace the recipients or the rendered body, and `options.requireValidate` is a render switch that is not sent. Throws `MailErrors.INVALID_CONFIGURATION` ("Template engine not configured") if `templateEngine` was not injected. Re-throws any other error unchanged, including `TEMPLATE_NOT_FOUND` from the template engine.

**`verify()`**

Delegates to `transport.verify()`. If the transport throws, wraps it as `MailErrorCodes.VERIFICATION_FAILED` (500).

### Protected methods (`MailService`)

**`validateMessage(message)`**

| Check | Error code | Status | Message |
|-------|-----------|--------|---------|
| `to` is falsy or an empty array | `INVALID_RECIPIENT` | 400 | `Recipient email address is required` |
| `subject` is falsy | `INVALID_CONFIGURATION` | 400 | `Email subject is required` |
| Both `text` and `html` are falsy | `INVALID_CONFIGURATION` | 400 | `Email must have either text or html content` |
| `text` or `html` is not a string (`null` counts as absent) | `BODY_SOURCE_REFUSED` | 400 | `Mail body refused ...` |
| A header or an address fails the header check (see below) | `INVALID_HEADER` | 400 | `Invalid mail header ...` |

The header check fails when an address, the subject or a header value holds a line break, CR or NUL, or is not a string, or when a header name is not printable ASCII without a colon.

`MailHeaderUtility.assert({ message })` is the one header check. It runs here, so Nodemailer, Mailgun and SES all get it. A transport called directly, without `MailService`, skips it.

**`getDefaultFrom()`**

- If `options.from` is unset, returns `MailDefaults.FALLBACK_FROM` (`'noreply@example.com'`).
- Else if `options.fromName` is unset, returns `options.from` as-is.
- Else returns `"${fromName}" <${from}>`, with `\` and `"` in `fromName` escaped.

**Source:** [`services/mail.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/services/mail.service.ts)

## `IMailMessage` interface

```typescript
interface IMailMessage {
  from?: string;                  // Uses getDefaultFrom() if not provided
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  replyTo?: string;
  subject: string;
  text?: string;
  html?: string;
  attachments?: IMailAttachment[];
  headers?: Record<string, string>;
  requireValidate?: boolean;      // Passed through to sendTemplate()'s render() call
  missing?: 'empty' | 'keep' | 'throw'; // What a missing placeholder renders (default 'empty')
  [key: string]: unknown;             // Open-ended -- provider-specific fields pass through
}
```

| Field | Notes |
|-------|-------|
| `from` | Falls back to `getDefaultFrom()`. Can be overridden per message (multi-tenant scenarios). |
| `to`, `cc`, `bcc` | Single string or array; each provider adapts it (see below the table) |
| `replyTo` | Nodemailer passes it directly; Mailgun maps it to `h:Reply-To`. |
| `subject` | Rendered through the template engine when set via `sendTemplate()`. |
| `text`, `html` | At least one is required (`validateMessage()`); each must be a string |
| `attachments` | See `IMailAttachment` below. |
| `headers` | Nodemailer passes them directly; Mailgun prefixes every key with `h:`. |
| `requireValidate` | `true` checks every key outside the sections first and throws, naming all the missing ones; default `false` |
| `missing` | What a missing placeholder renders: `'empty'` (default), `'keep'` or `'throw'` |

Nodemailer joins `to`, `cc` and `bcc` arrays with `', '`. Mailgun coerces `to` to an array and passes `cc`/`bcc` through unmodified. A `text` or `html` that is an object such as `{ path }` is refused with `core.mail.body_source_refused`, because Nodemailer would read it as a file or URL. With `requireValidate` unset or `false`, a missing placeholder renders as `missing` says (empty by default).

```typescript
interface IMailAttachment {
  filename?: string;
  contentType?: string;
  path?: string;                        // Read only under attachmentRoot
  content?: string | Buffer | Uint8Array | Readable | ReadableStream<Uint8Array>;
  encoding?: BufferEncoding;            // How a string content decodes; default utf-8
  cid?: string;
  [key: string]: unknown;
}
```

- Buffer: `{ filename: 'data.txt', content: Buffer.from('...') }`
- File under `attachmentRoot`: `{ filename: 'doc.pdf', path: 'invoices/doc.pdf' }`
- Inline image: `{ filename: 'logo.png', path: 'logo.png', cid: 'logo' }`

`send()` resolves every attachment to `content` bytes before the transport sees it, and drops `path`, `href`, `raw` and `encoding`. The other fields pass through. An attachment read from `path` keeps the file's name as `filename` and gets a `contentType` from its extension, when neither is set. A `content` that is not bytes, text or a stream is refused with `core.mail.invalid_configuration` (400). A `path` without `attachmentRoot`, or one resolving outside it, is refused with `core.mail.attachment_path_refused`; attachments over `maxAttachmentBytes` are refused with `core.mail.attachment_too_large`. See [Attachments](./usage#attachments).

> [!WARNING]
> `path` names a file on your server. Never copy `attachments` from a request body - map an upload to `content` yourself.

**Source:** [`common/types/`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/core-server/src/components/mail/common/types)

## `IMailTemplateEngine` interface

```typescript
interface IMailTemplateEngine {
  render(opts: {
    templateData?: string;
    templateName?: string;
    data: Record<string, unknown>;
    requireValidate?: boolean;
    format?: TMailTemplateFormat;
  }): string;

  registerTemplate(opts: { name: string; content: string }): void;

  validateTemplateData(opts: { template: string; data: Record<string, unknown> }): {
    isValid: boolean;
    missingKeys: string[];
    allKeys: string[];
  };

  getTemplate(name: string): ITemplate | undefined;
  listTemplates(): ITemplate[];
  hasTemplate(name: string): boolean;
  removeTemplate(name: string): boolean;
}
```

`TemplateEngineService` also exposes `clearTemplates(): void`. It resets the registry, but it is **not** part of the `IMailTemplateEngine` interface - you can only reach it when you hold the concrete class, not the interface type.

| Method | Behavior |
|--------|----------|
| `render(opts)` | Renders by `templateName` (registry lookup) or raw `templateData` |
| `registerTemplate(opts)` | Registers a template; overwrites one with the same name |
| `validateTemplateData(opts)` | Returns `isValid`, `missingKeys`, `allKeys` for the data |
| `getTemplate(name)` | Returns `undefined` if not registered. |
| `listTemplates()` | All templates, as an array of `ITemplate`. |
| `hasTemplate(name)` | Registry membership check. |
| `removeTemplate(name)` | Logs the removal, returns `true`/`false`. |

`render()` throws if neither `templateName` nor `templateData` is given, and throws `TEMPLATE_NOT_FOUND` (404) if `templateName` is not registered. `format` is `MailTemplateFormats.HTML` (default: <code v-pre>{{key}}</code> is HTML-escaped) or `TEXT` (nothing is escaped); <code v-pre>{{{key}}}</code> is raw in both. It delegates to `renderSimpleTemplate()`.

`registerTemplate()` accepts `subject` and `description` (`Partial<ITemplate>`) through `options` on the class.

`validateTemplateData()` extracts every unique <code v-pre>{{key}}</code> and <code v-pre>{{{key}}}</code> with the same placeholder pattern `render()` uses, deduplicates them, and resolves nested dot-notation values (own properties only).

```typescript
interface ITemplate {
  name: string;
  content?: string;
  subject?: string;
  description?: string;
}
```

**Source:** [`services/template.service.ts`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/services/template.service.ts)

## Transport layer

`MailTransportProvider.value()` returns a factory function that switches on `TMailOptions.provider`:

| Provider | Result |
|----------|--------|
| `'nodemailer'` | `NodemailerTransportHelper`, backed by `nodemailer` |
| `'mailgun'` | `MailgunTransportHelper`, backed by the Mailgun HTTP API (`mailgun.js`) |
| `'amazon-ses'` | `AmazonSesTransportHelper`, backed by the SES v2 HTTPS API (`@aws-sdk/client-sesv2`) |
| `'custom'` | The `config` value itself, validated to implement `IMailTransport` |
| Any other string | Throws `Unsupported mail provider: <provider>` (`INVALID_CONFIGURATION`, 500) |

Type narrowing uses four private guards, each checking `provider === X && 'config' in options`:

```typescript
private isNodemailerOptions(options: TMailOptions): options is INodemailerMailOptions
private isMailgunOptions(options: TMailOptions): options is IMailgunMailOptions
private isAmazonSesOptions(options: TMailOptions): options is IAmazonSesMailOptions
private isCustomOptions(options: TMailOptions): options is ICustomMailOptions
```

A guard that does not match throws `Invalid <Provider> configuration` (`INVALID_CONFIGURATION`, 500) - `Invalid Amazon SES configuration` for this one.

For `custom`, an additional `MailTypeUtility.isTransport()` check reports specifically which of `send`/`verify` is missing.

```typescript
interface IMailTransport {
  send(message: IMailMessage): Promise<IMailSendResult>;
  verify(): Promise<boolean>;
  close?(): Promise<void>;
}
```

### Peer dependency loading

Pass the peer yourself through `module`, or let the transport find it. With `module` set, the transport uses it as-is; without it, the transport falls back to `ModuleUtility.loadSync({ module })` from the client-factory seam `configure()` calls. A missing package then throws the framework's install hint - `[ModuleUtility.loadSync] nodemailer is required. Please install 'nodemailer'` - not Node's raw `Cannot find module`.

That fallback keeps the specifier invisible to `Bun.build`. Importing `@venizia/ignis/mail` for the Nodemailer transport drags neither `mailgun.js` nor `@aws-sdk/client-sesv2` into your bundle, and the same holds for every other pairing.

The BullMQ queue executor reaches `bullmq` the same lazy way, when it builds its queue and its workers; the Redis helper you give it loads `ioredis` itself. `@venizia/ignis/mail` therefore needs `bullmq` installed only when `MAIL_QUEUE_EXECUTOR_CONFIG` selects `MailQueueExecutorTypes.BULLMQ`. A compiled application passes both peers: `module` in the executor config, and `module` in the Redis helper's own options:

```typescript
import * as bullmq from 'bullmq';
import * as ioredis from 'ioredis';

this.bind({ key: MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG }).toValue({
  type: MailQueueExecutorTypes.BULLMQ,
  options: {
    redis: new RedisSingleHelper({ name: 'mail-redis', host, port, password, module: ioredis }),
    queue: { identifier: 'mail-queue', name: 'mail-queue' },
    mode: BullMQExecutorModes.BOTH,
    module: bullmq,
  },
});
```

Or register both once at the entrypoint: `ModuleUtility.register({ modules: { ioredis, bullmq } })` - see [Compiled binaries](/references/utilities/module#compiled-binaries).

**A compiled application must pass `module`.** A `bun build --compile` binary ships without `node_modules`, so the runtime lookup has nothing to resolve against and the component throws that install hint at boot - with the peer sitting in `package.json`, which is no help because nothing put it inside the binary. The static import is what embeds it:

```typescript
import * as nodemailer from 'nodemailer';

this.bind({ key: MailKeys.MAIL_OPTIONS }).toValue({
  provider: MailProviders.NODEMAILER,
  config: { host, port, secure, auth },
  module: nodemailer,
});
```

`module` is typed as the shape the transport calls - `createTransport` for Nodemailer, a constructor for Mailgun, and `{ SESv2Client, SendEmailCommand, GetAccountCommand }` for Amazon SES. Handing over the wrong thing is a compile error rather than a boot crash. Prefer it over [`ModuleUtility.register`](/references/utilities/module#compiled-binaries): the dependency arrives where it is used and cannot be defeated by binding order. Every IGNIS component that reaches an optional peer now takes one of these options - the [table in the module reference](/references/utilities/module#compiled-binaries) lists them.

**Nodemailer (`NodemailerTransportHelper`, extends `BaseHelper`):**

- `configure()` builds the transporter via `nodemailer.createTransport(config)`.
- `send()` maps `IMailMessage` fields to Nodemailer's mail options, joining array recipients with `', '`. Attachments are resolved to bytes first, so Nodemailer is handed bytes, never a `path` to read. A `text`/`html` that is neither a string nor `null` is refused, for the same reason. Every send also sets Nodemailer's `disableFileAccess` and `disableUrlAccess`, so no field can make Nodemailer open a file or fetch a URL. It catches transport errors and returns `{ success: false, error }` - it never throws.
- `verify()` delegates to `transporter.verify()` (SMTP handshake). It catches errors and returns `false` - it never throws.
- `close()` calls `transporter.close()`.

**Mailgun (`MailgunTransportHelper`, extends `BaseHelper`):**

- `configure()` calls `validateConfig()` **before** building the client. `username`, `key`, and `domain` must all be present in `config`, or it throws `Invalid Mailgun configuration | Missing required keys: <keys>` (`INVALID_CONFIGURATION`, 500). This check runs even though `TMailgunConfig`'s type only requires `domain`.
- `send()` converts `IMailMessage` to Mailgun's format: `to` is coerced to an array, `replyTo` becomes `h:Reply-To`, and every custom header is prefixed `h:`. Attachments are resolved to bytes first. One with a `cid` goes to Mailgun's `inline` field, named by its `cid` (the name `cid:<name>` points at in the HTML); the others go to `attachment`. Each part carries its `contentType`.
  - It catches send errors and returns `{ success: false, error }` - it never throws.
- `verify()` sends a test message to `verify@<domain>` with `o:testmode: 'yes'`, since Mailgun has no dedicated verify endpoint. It catches errors and returns `false` - it never throws.
- No `close()` - the HTTP API is stateless.

**Amazon SES (`AmazonSesTransportHelper`, extends `BaseHelper`):**

- `configure()` calls `validateConfig()` first. `region` must be present, or it throws `Invalid Amazon SES Configuration | Missing region` (`INVALID_CONFIGURATION`, 500). `credentials` is optional - omit it and the AWS SDK falls back to its own credential chain.
- `buildClient()` constructs `SESv2Client` from `module`, or from `ModuleUtility.loadSync({ module: '@aws-sdk/client-sesv2' })`.
- `send()` builds a raw MIME message and issues `SendEmailCommand` with `Content.Raw`. The MIME builder reads attachments with no root, so a `path` reaching it is refused, never read. `FromEmailAddress` is RFC 2047-encoded separately, so a non-ASCII display name does not reach the API as raw UTF-8. It sets no `ReplyToAddresses` - the raw content already carries one encoded `Reply-To` header. It catches errors and returns `{ success: false, error }` - it never throws.
- `verify()` issues `GetAccountCommand` and returns `result.SendingEnabled === true`. It catches errors and returns `false` - it never throws.
- `close()` calls `client.destroy?.()`.

Called directly, outside `MailService`, a built-in transport still refuses a `path` - it has no `attachmentRoot` - and applies no size limit. Send through `MailService` to get both. A refused send destroys every attachment stream it was given.

**Custom transport:** set `provider: MailProviders.CUSTOM` and pass an object implementing `IMailTransport` as `config`. Reach for it when you need a provider IGNIS does not ship - SendGrid, Postmark, or a house SMTP relay with its own protocol. Amazon SES already has a first-class provider above; use that instead.

**Source:** [`helpers/transporters/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/transporters)

## Queue executor implementations

All three implement:

```typescript
interface IMailQueueExecutor {
  enqueueVerificationEmail(email: string, options?: IMailQueueOptions): Promise<IMailQueueResult>;
  setProcessor(processor: (email: string) => Promise<IMailProcessorResult>): TValueOrPromise<void>; // BullMQMailExecutorHelper's is async
  close?(): Promise<void>; // the application stop hook calls it
}
```

**`DirectMailExecutorHelper`** extends `BaseHelper`. It calls the processor immediately, with no queue, and returns `{ queued: false, message: 'Email sent immediately (no queue)', result }`. If `enqueueVerificationEmail()` runs before `setProcessor()`, it throws `MailExecutorErrors.PROCESSOR_NOT_SET`.

**`InternalQueueMailExecutorHelper`** extends `BaseHelper` (constructor takes `IInternalQueueMailExecutorOpts`). It wraps `SequentialQueueHelper<IQueueJobPayload>` from `@venizia/ignis-helpers`, with `autoDispatch: true`.

- Job IDs: `job_<counter>_<timestamp>`.
- `options.delay > 0` schedules the enqueue itself via `setTimeout`, tracked in an internal `delayedJobs: Map<string, ReturnType<typeof setTimeout>>`.
- Retry: on a thrown error, or `{ success: false }` from the processor, it retries up to `options.attempts ?? 3` times using `calculateBackoff()`:

  | `backoff` config | Delay |
  |---|---|
  | Not set | `1000ms` fixed |
  | `type: 'fixed'` | the raw `delay` |
  | `type: 'exponential'` | `delay * 2 ** (attempt - 1)` |

  Neither `options.delay` nor a retry delay passes `2147483647ms` (about 24.8 days), the longest a timer holds.

- `close()` clears every pending delayed/retry `setTimeout`. Without that cleanup, a live timer keeps the event loop open past shutdown. After `close()` a failing job arms no new timer and `enqueueVerificationEmail()` throws.
- No persistence across restarts.

**`BullMQMailExecutorHelper`** extends `BaseHelper` (constructor takes `IBullMQMailExecutorOpts`). It wraps `BullMQHelper` (`@venizia/ignis-helpers/bullmq`) and any `IRedisHelper` connection (`RedisSingleHelper`, `RedisClusterHelper` or `RedisSentinelHelper`).

| Mode | Queue created | Workers created | Can enqueue | Can process |
|------|----------------|------------------|-------------|-------------|
| `'queue-only'` | Yes | No (`setProcessor()` skips worker creation, logs a warning) | Yes - processor not required | No |
| `'worker-only'` | No | Yes | No (throws) | Yes |
| `'both'` | Yes | Yes | Yes - processor required | Yes |

`setProcessor(processor, opts?)` is `async`. It clears all existing workers, then creates `opts?.numberOfWorkers ?? 1` workers, each with `concurrencyPerWorker ?? 5` and `lockDuration ?? 30000`ms. In `queue-only` mode it stores the processor and returns without creating any worker.

`enqueueVerificationEmail()` throws in three cases:

| Condition | Throws |
|---|---|
| Mode is `worker-only` | `Cannot enqueue jobs in worker-only mode...` |
| Queue was never created (should not happen in a queue-enabled mode) | `Queue helper not initialized...` |
| No processor set, and `mode !== 'queue-only'` | `PROCESSOR_NOT_SET` |

Its enqueue options: `attempts: options?.attempts ?? 3`, `backoff: { type: options?.backoff?.type ?? 'exponential', delay: options?.backoff?.delay ?? 1000 }`, `removeOnComplete: true`, `removeOnFail: MailDefaults.FAILED_JOB_RETENTION` (`{ age: 7 * 24 * 60 * 60, count: 1000 }`: a failed job holds the recipient's address, so it is kept seven days and at most 1000). The job name is `MailQueueJobNames.SEND_VERIFICATION_EMAIL`. Enqueueing logs the job id at `debug`, never the address.

**Dynamic workers** - manage the worker pool without a restart:

| Method | Behavior |
|---|---|
| `addWorker(opts)` | Requires a processor set first. Takes a unique identifier, default concurrency `5`, default lock duration `30000`ms |
| `removeWorker(index)` | Closes the worker, then splices it out. Returns `false` if `index` is out of range |
| `clearWorkers()` | Closes and empties every worker. Called internally by `setProcessor()` |
| `getWorkerCount()` | Returns the current worker count |
| `getMode()` | Returns the executor's `BullMQExecutorModes` value |

`close()` tears down workers, then the queue. Every step runs even if an earlier one failed, and every failure is collected into one thrown error at the end. It does **not** close the Redis helper: you created it, you close it.

```typescript
interface IBullMQMailExecutorOpts {
  redis: IRedisHelper; // from @venizia/ignis-helpers: a ready single, cluster or sentinel helper
  queue: { identifier: string; name: string };
  mode: TConstValue<typeof BullMQExecutorModes>; // REQUIRED, no default
  module?: typeof import('bullmq'); // bullmq itself, for a compiled binary
}
```

**Source:** [`helpers/executors/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/helpers/executors)

## Additional interfaces

```typescript
interface IMailSendResult {
  success: boolean;
  messageId?: string;
  response?: unknown;
  error?: string;
}

interface IMailQueueOptions {
  priority?: number;
  delay?: number;
  attempts?: number;
  backoff?: { type: 'fixed' | 'exponential'; delay: number };
}

interface IMailQueueResult {
  jobId?: string;
  queued: boolean;   // false for direct execution, true for internal-queue and bullmq
  message: string;
  result?: IMailProcessorResult; // populated only for direct execution (synchronous processor)
}

interface IMailProcessorResult {
  success: boolean;
  message: string;
  expiresInMinutes: number;
  nextResendAt?: string;
}

interface IVerificationData {
  verificationCode: string;
  codeGeneratedAt: string;
  codeExpiresAt: string;
  codeAttempts: number;
  verificationToken: string;
  tokenGeneratedAt: string;
  tokenExpiresAt: string;
  lastCodeSentAt: string;
}

interface IVerificationGenerationOptions {
  codeLength: number;       // all four fields required, no defaults
  tokenBytes: number;
  codeExpiryMinutes: number;
  tokenExpiryHours: number;
}

interface IQueueJobPayload {
  id: string;
  email: string;
  options?: IMailQueueOptions;
  attempts: number;
  scheduledAt: number;
}

interface IInternalQueueMailExecutorOpts {
  identifier: string;
}
```

**Source:** [`common/types/`](https://github.com/VENIZIA-AI/ignis/tree/main/packages/core-server/src/components/mail/common/types)

## Utility functions

<!-- docs-code: off -->
```typescript
// type.utility.ts
class MailTypeUtility {
  static isTransport(value: unknown): value is IMailTransport;
  static isValidOptions(options: unknown): options is TMailOptions;
}

// verification.utility.ts
class MailVerificationUtility {
  static getExpiryTime(opts: { minutes: number }): Date;       // Date `minutes` minutes from now
  static getExpiryTimeInHours(opts: { hours: number }): Date;  // Date `hours` hours from now
}

// address.utility.ts, header.utility.ts, mime.utility.ts
class MailAddressUtility {
  static splitList(opts: { value: string | string[] }): string[];
}
class MailHeaderUtility {
  static assert(opts: { message: IMailMessage }): void;   // the one header-injection check; MailService.validateMessage calls it
  static assertValue(opts: { field: string; value: unknown }): void;
}
class MailMimeUtility {
  static escapeQuotedString(opts: { value: string }): string;
  static formatAddressHeader(opts: { value: string | string[] }): string;
  static buildRawMessage(opts: { message: IMailMessage }): Promise<Buffer>;
}
```
<!-- docs-code: on -->

`MailTypeUtility.isTransport` and `MailTypeUtility.isValidOptions` keep a positional parameter, because a type guard narrows its own parameter.

- `MailTypeUtility.isTransport()` checks that `send` and `verify` are functions, and that `close` is either a function or `undefined`.
- `MailTypeUtility.isValidOptions()` checks that `provider` is a string and `config` is truthy. It does not validate the shape of `config` against the specific provider.

**Source:** [`utilities/`](https://github.com/VENIZIA-AI/ignis/blob/main/packages/core-server/src/components/mail/utilities)

## See also

- [Overview](./) -- quick start, imports, common configuration tasks
- [Usage & Examples](./usage) -- sending emails, templates, queue executors, verification generators
- [Error Reference](./errors) -- error codes and troubleshooting
- [Queue Helper](/extensions/helpers/queue/) -- `SequentialQueueHelper` and `BullMQHelper`
- [Redis Helper](/extensions/helpers/redis/) -- `RedisSingleHelper`, `IRedisSingleHelperOptions`
