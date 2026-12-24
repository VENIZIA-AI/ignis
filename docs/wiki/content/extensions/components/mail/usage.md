---
title: Mail - Usage & Examples
description: Practical workflows for sending mail, handling attachments safely, rendering templates, queueing verification jobs, and generating verification tokens.
difficulty: intermediate
---

# Mail - Usage & Examples

Once `MailComponent` is wired into your application, day-to-day work shifts from transport setup to real workflows: batch delivery, attachments, reusable HTML templates, retries, and verification codes. **How do you use each capability without tripping over silent failures, path traversal, or duplicate sends?**

Think of `MailService`, `TemplateEngineService`, `IMailQueueExecutor`, and the verification generators as separate tools on one bench: you only inject the pieces a given service needs.

## Sending mail

Inject `IMailService` with `MailKeys.MAIL_SERVICE`. Use `send()` for one message and `sendBatch()` for a list:

```typescript
import { BaseService, inject } from '@venizia/ignis';
import { type IMailService, MailKeys } from '@venizia/ignis/mail';

export class NotificationService extends BaseService {
  constructor(
    @inject({ key: MailKeys.MAIL_SERVICE })
    private mailService: IMailService,
  ) {
    super({ scope: NotificationService.name });
  }

  async sendBulkUpdate(opts: { users: Array<{ email: string; name: string }> }) {
    const messages = opts.users.map((user) => {
      return {
        to: user.email,
        subject: 'Account update',
        html: `<p>Hello ${Bun.escapeHTML(user.name)}, your report is ready.</p>`,
        text: `Hello ${user.name}, your report is ready.`,
      };
    });

    const results = await this.mailService.sendBatch(messages, { concurrency: 5 });
    const sent = results.filter((item) => {
      return item.success;
    }).length;

    this.logger
      .for(this.sendBulkUpdate.name)
      .info('Batch finished | sent: %d | total: %d', sent, results.length);

    return results;
  }
}
```

Key sending rules:

- **Validation runs before the transport.** `send()` throws `400` immediately for a missing `to`, `subject`, or body (`text`/`html`), a non-string body, or a malformed header/address. See [Error Reference](./errors) for every code.
- **Built-in transports never throw on delivery errors.** Nodemailer, Mailgun, and Amazon SES return `{ success: false, error }`. Only a custom transport that throws turns into `SEND_FAILED` (`500`).
- **One bad message never aborts `sendBatch()`.** Concurrency defaults to `5` (`MailDefaults.BATCH_CONCURRENCY`). Any per-message throw is caught and returned as `{ success: false, error }`.
- **Default `from`.** When `message.from` is omitted, `send()` uses `options.from` (formatted as `"fromName" <from>` when `fromName` is also set). Without `options.from`, `fromName` is ignored and `send()` falls back to `noreply@example.com`.

> [!WARNING]
> Validate caller-supplied recipient addresses before calling `send()`. Header validation blocks CR, LF, and NUL injection, not arbitrary recipient addresses or comma-separated recipient lists (`"a@example.com, b@example.com"`). Always verify that a caller is allowed to email the target address.

## Attachments

Pass attachment bytes directly as `content` (`Buffer`, `Uint8Array`, `string`, Node `Readable`, or web `ReadableStream<Uint8Array>`):

```typescript
import { createReadStream } from 'node:fs';
import { BaseService, inject } from '@venizia/ignis';
import { type IMailService, MailKeys } from '@venizia/ignis/mail';

export class InvoiceService extends BaseService {
  constructor(
    @inject({ key: MailKeys.MAIL_SERVICE })
    private mailService: IMailService,
  ) {
    super({ scope: InvoiceService.name });
  }

  async sendInvoice(opts: { to: string; pdfBuffer: Buffer }) {
    return this.mailService.send({
      to: opts.to,
      subject: 'Your invoice',
      html: '<p>Invoice attached.</p>',
      attachments: [
        { filename: 'invoice.pdf', content: opts.pdfBuffer, contentType: 'application/pdf' },
        { filename: 'notes.txt', content: 'Paid in full' },
        { filename: 'report.csv', content: createReadStream('./reports/latest.csv') },
      ],
    });
  }
}
```

To attach server-side files by `path` instead, configure `attachmentRoot` (an absolute path to an existing directory) and optionally cap total decoded size with `maxAttachmentSize`:

```typescript
import { BaseApplication } from '@venizia/ignis';
import { AppEnvs, SizeUnits } from '@venizia/ignis-helpers';
import { MailComponent, MailProviders } from '@venizia/ignis/mail';

export abstract class Application extends BaseApplication {
  override preConfigure(): void {
    this.component(MailComponent, {
      options: {
        provider: MailProviders.AMAZON_SES,
        from: AppEnvs.getRequired('APP_ENV_MAIL_FROM'),
        attachmentRoot: '/srv/app/mail-assets',
        maxAttachmentSize: { value: 18, unit: SizeUnits.MEGABYTE },
        config: {
          region: AppEnvs.getRequired('APP_ENV_AWS_REGION'),
        },
      },
    });
  }
}
```

With `attachmentRoot` set, `{ path: 'logo.png', cid: 'logo' }` reads `/srv/app/mail-assets/logo.png` and fills `filename` and `contentType` from the path when omitted.

`MailService.send()` resolves every attachment into `content` bytes before the transport sees it, and drops `path`, `href`, `raw`, and `encoding`:

| Attachment input | Behavior |
|---|---|
| `path` with no `attachmentRoot` | Refused (`core.mail.attachment_path_refused`, `400`) |
| `path` resolving outside `attachmentRoot` (`..`, absolute path elsewhere, symlink out) | Refused (`core.mail.attachment_path_refused`, `400`) |
| `path` to a missing file, directory, FIFO, or unreadable file | Refused with the same error and message so callers cannot probe the filesystem |
| `path` shaped like a URL (`https://...`, `data:...`) | Resolved as a filename under `attachmentRoot`, never fetched |
| `href` or `raw` | Refused (`core.mail.attachment_path_refused`, `400`) |
| Both `content` and `path` set | `content` wins; `path` is ignored |
| Neither `content` nor `path` set | Resolves to an empty 0-byte `Buffer` |
| Unsupported `content` type | Refused (`core.mail.invalid_configuration`, `400`) |
| Combined message attachments over `maxAttachmentSize` (default 25 MB) | Refused (`core.mail.attachment_too_large`, `413`); streams stop reading as soon as the budget is exceeded and all streams are destroyed on failure |

`maxAttachmentSize` counts decoded bytes. Base64 encoding adds about 37% on the wire, so the 25 MB default sends roughly 34 MB - above the 25 MB wire limit of providers such as Gmail and Mailgun. Set `maxAttachmentSize: { value: 18, unit: SizeUnits.MEGABYTE }` when targeting a 25 MB cap, and budget roughly four times the limit in memory per concurrent send.

> [!WARNING]
> Never copy attachment objects from a request body into a message. Map uploaded bytes to `content` yourself and sanitize `filename`, `contentType`, and `cid` (only Amazon SES checks attachment metadata headers for line breaks). Keep `attachmentRoot` writable only by trusted code: a writer inside the root can swap a directory for a symlink between validation and open, or plant a hard link. Never pass `{ path }` or `{ href }` as `text` or `html` - `send()` accepts only strings (`core.mail.body_source_refused`, `400`).

## Templates

`TemplateEngineService` stores templates in an in-memory `Map` per process. Templates are lost on restart and are not shared across replicas; if you store templates in a database, load and register them with `registerTemplate()` at startup before the first `sendTemplate()` call.

```typescript
import { BaseService, inject } from '@venizia/ignis';
import {
  type IMailService,
  MailKeys,
  type TemplateEngineService,
} from '@venizia/ignis/mail';

export class OnboardingService extends BaseService {
  constructor(
    @inject({ key: MailKeys.MAIL_TEMPLATE_ENGINE })
    private templateEngine: TemplateEngineService,
    @inject({ key: MailKeys.MAIL_SERVICE })
    private mailService: IMailService,
  ) {
    super({ scope: OnboardingService.name });
    this.registerTemplates();
  }

  registerTemplates(): void {
    this.templateEngine.registerTemplate({
      name: 'welcome-email',
      content: '<h1>Welcome {{userName}}</h1><p>Code: <strong>{{code}}</strong></p>',
      options: {
        subject: 'Welcome to {{appName}}',
        description: 'New account welcome message',
      },
    });
  }

  async sendWelcome(opts: { email: string; userName: string; code: string }) {
    return this.mailService.sendTemplate({
      templateName: 'welcome-email',
      data: { userName: opts.userName, code: opts.code, appName: 'Acme' },
      recipients: opts.email,
    });
  }
}
```

Subject resolution in `sendTemplate()`:

1. `options.subject` wins if provided and is sent verbatim (not rendered as a template).
2. Otherwise the registered template's `subject` is rendered with `format: MailTemplateFormats.TEXT` (no HTML escaping).
3. If neither is set, `sendTemplate()` uses `MailDefaults.SUBJECT` (`'No Subject'`).

> [!WARNING] Template subject still renders when overridden
> `sendTemplate()` renders the registered template's `subject` unconditionally before checking `options.subject`. With `requireValidate: true` or `missing: MailTemplateMissingModes.THROW`, a missing key inside the template's `subject` still throws even when `options.subject` replaces it (and logs a warning under `EMPTY`).

`options.to` and `options.html` never override `recipients` or the rendered template body. `sendTemplate()` requires `MailKeys.MAIL_TEMPLATE_ENGINE` to be bound; otherwise it throws `500` `core.mail.invalid_configuration`.

### How rendering works

The renderer is built into IGNIS (no external template package, no partials, no lambdas, no delimiter changes, no code execution):

- **HTML escaping.** <code v-pre>{{key}}</code> escapes values with `Bun.escapeHTML` when `format` is `MailTemplateFormats.HTML` (the default). <code v-pre>{{{key}}}</code> inserts the raw string in both `HTML` and `TEXT` modes. Never pass untrusted user input into <code v-pre>{{{key}}}</code> or into template source.
- **Own-property lookup.** Dot notation (<code v-pre>{{user.profile.name}}</code>) reads own properties only, so <code v-pre>{{constructor}}</code> and <code v-pre>{{__proto__.x}}</code> cannot touch prototypes.
- **Primitive values only.** A placeholder value must be a string, number, or boolean. Objects, arrays, dates, and functions throw `core.mail.template_invalid` (`400`) instead of rendering `[object Object]`.
- **Sections (max nesting depth 64).** Unclosed sections (<code v-pre>{{#items}}</code> without <code v-pre>{{/items}}</code>), mismatched closing tags, or unsupported tags (<code v-pre>{{> x}}</code>, <code v-pre>{{! x}}</code>, <code v-pre>{{= ...}}</code>, <code v-pre>{{& x}}</code>) throw `core.mail.template_invalid`. An unclosed placeholder like <code v-pre>{{foo</code> stays as literal text.

| Tag | Renders when |
|---|---|
| <code v-pre>{{#items}}...{{/items}}</code> | Once per array item; <code v-pre>{{.}}</code> is the item, and keys resolve on the item before outer data |
| <code v-pre>{{#flag}}...{{/flag}}</code> | Once when truthy (`true`, non-empty string, non-zero number, object) |
| <code v-pre>{{^flag}}...{{/flag}}</code> | Once when absent, `null`, `false`, `''`, `0`, or an empty array |

```typescript
import { TemplateEngineService } from '@venizia/ignis/mail';

const templateEngine = new TemplateEngineService();
const html = templateEngine.render({
  templateData:
    '<ul>{{#lines}}<li>{{name}} x{{qty}} ({{currency}})</li>{{/lines}}</ul>{{^lines}}<p>None</p>{{/lines}}',
  data: { currency: 'USD', lines: [{ name: 'Notebook', qty: 2 }] },
});
```

- **Missing placeholders.** Control `undefined`/`null` values with `missing` (`MailTemplateMissingModes`): `EMPTY` (default: renders `''` and logs only the missing key names at `warn`), `KEEP` (leaves the tag literal), or `THROW` (throws `400` `core.mail.invalid_configuration` at the first missing key).
- **Upfront validation.** Pass `requireValidate: true` to `render()` or `sendTemplate()`, or call `validateTemplateData({ template, data })` directly, to check every top-level placeholder outside sections and list all missing keys at once. Absent section keys are never treated as missing.

## Queue executors

`IMailQueueExecutor` is separate from `MailService`. It exposes `enqueueVerificationEmail()` and `setProcessor()`, and never calls `MailService` directly - you register a processor callback that wraps your sending logic.

| Type (`MailQueueExecutorTypes`) | Backing | Accepted-and-ignored options | Persistence & replicas |
|---|---|---|---|
| `DIRECT` (default) | None (inline call) | Ignores all `IMailQueueOptions` (`priority`, `delay`, `attempts`, `backoff`) | No queue, no retries |
| `INTERNAL_QUEUE` | In-memory `SequentialQueueHelper` | Ignores `priority` (strictly FIFO) | Single process only; lost on restart; not shared across replicas |
| `BULLMQ` | Redis via `BullMQHelper` | None | Persisted in Redis; shared across replicas |

> [!WARNING]
> Queued delivery is at-least-once. If a mail provider accepts a message but the connection times out or the worker crashes before recording completion, `internal-queue` and `bullmq` retry the processor and send the email again. Make verification emails idempotent or tolerate duplicate sends.

### Internal queue executor

Bind `{ type: MailQueueExecutorTypes.INTERNAL_QUEUE, options: { identifier: 'mail-internal-queue' } }` to `MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG` for single-instance background sending with retries:

- Calls your processor sequentially; retries on a thrown error or when the processor returns `{ success: false }`.
- Retries up to `options.attempts` (default `3`), using `options.backoff` (`MailBackoffTypes.FIXED` or `EXPONENTIAL`, default 1 second fixed). Both `delay` and retry waits cap at `2147483647ms` (about 24.8 days).
- In multi-replica deployments, each replica keeps its own in-memory queue and timers; jobs never move between replicas and are lost on restart.
- `close()` clears pending delayed/retry timers and makes later `enqueueVerificationEmail()` calls throw `MailExecutorErrors.CLOSED`. However, it never calls `SequentialQueueHelper.close()` and never drains buffered or in-flight jobs before `MailComponent`'s next post-stop hook (`mail.transport.close`) closes the transport underneath them.

### BullMQ executor

Requires optional peers `bullmq` (`^6.4.0`) and `ioredis` (`^6.0.0`). `mode` is required and controls which side runs in this process:

| `mode` (`BullMQExecutorModes`) | Queue created | Workers created | Can enqueue | Can process |
|---|---|---|---|---|
| `QUEUE_ONLY` | Yes | No (`setProcessor()` skips workers; calling `addWorker()` after `setProcessor()` still starts one) | Yes - without calling `setProcessor()` | No |
| `WORKER_ONLY` | No | Yes | No (throws) | Yes |
| `BOTH` | Yes | Yes | Yes (requires `setProcessor()` first) | Yes |

Pass a ready Redis helper (`RedisSingleHelper`, `RedisSentinelHelper`, or `RedisClusterHelper`) as `redis`. The queue and each worker duplicate its client, and **your application owns closing the Redis helper** on shutdown. On Redis Cluster, queue names that do not start with `{` are wrapped as `{<name>}` so keys share one hash slot.

```typescript
import { BaseApplication } from '@venizia/ignis';
import {
  AppEnvs,
  DurationUnits,
  RedisDefaults,
  RedisSentinelHelper,
} from '@venizia/ignis-helpers';
import {
  BullMQExecutorModes,
  type BullMQMailExecutorHelper,
  MailKeys,
  MailQueueExecutorTypes,
} from '@venizia/ignis/mail';

export abstract class Application extends BaseApplication {
  private mailRedis?: RedisSentinelHelper;

  override preConfigure(): void {
    this.mailRedis = new RedisSentinelHelper({
      name: 'mail-redis',
      password: AppEnvs.getRequired('APP_ENV_REDIS_PASSWORD'),
      maxRetry: RedisDefaults.RETRY_FOREVER,
      sentinel: {
        masterName: AppEnvs.getRequired('APP_ENV_REDIS_SENTINEL_MASTER'),
        nodes: [{ host: AppEnvs.getRequired('APP_ENV_REDIS_SENTINEL_HOST'), port: 26379 }],
      },
    });

    this.bind({ key: MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG }).toValue({
      type: MailQueueExecutorTypes.BULLMQ,
      options: {
        redis: this.mailRedis,
        queue: { identifier: 'mail-queue', name: 'mail-queue' },
        mode: BullMQExecutorModes.BOTH,
      },
    });
  }

  override postConfigure(): void {
    const redis = this.mailRedis;

    if (!redis) {
      return;
    }

    // Registered in postConfigure so it runs after MailComponent's own post-stop hooks (FIFO).
    this.registerPostStopHook({
      identifier: 'mail.redis.disconnect',
      hook: async () => {
        await redis.disconnect();
      },
    });
  }

  // Call it from postConfigure() or later: the executor exists only after the components are registered.
  async wireMailWorkers(opts: {
    sendVerification: (email: string) => Promise<void>;
  }): Promise<void> {
    const executor = this.get<BullMQMailExecutorHelper>({
      key: MailKeys.MAIL_QUEUE_EXECUTOR_INSTANCE,
    });

    await executor.setProcessor(
      async (email) => {
        await opts.sendVerification(email);
        return {
          success: true,
          message: 'Verification email sent',
          expiresIn: { value: 10, unit: DurationUnits.MINUTE },
        };
      },
      {
        numberOfWorkers: 2,
        concurrencyPerWorker: 10,
        lockDuration: { value: 60, unit: DurationUnits.SECOND },
      },
    );
  }
}
```

> [!IMPORTANT]
> Set `maxRetry: RedisDefaults.RETRY_FOREVER` (`-1`) on the Redis helper backing BullMQ. The default (`5`) gives up during a longer failover or network drop, stopping job processing until the process restarts.

BullMQ jobs default to `attempts: 3`, exponential backoff starting at `1` second, `removeOnComplete: true`, and `removeOnFail: MailDefaults.FAILED_JOB_RETENTION` (7 days, max 1000 jobs; BullMQ evicts failed jobs on a best-effort basis only when another job fails, so failed jobs holding recipient emails can linger longer on quiet queues). `setProcessor()` on `BullMQMailExecutorHelper` is `async` and closes existing workers before starting new ones. Scale workers at runtime with `addWorker()`, `removeWorker(index)`, `clearWorkers()`, `getWorkerCount()`, and `getMode()`.

## Verification generators

`MailComponent` binds three transient generators:

| Generator | Binding key | Output and bounds |
|---|---|---|
| `NumericCodeGenerator` | `MAIL_VERIFICATION_CODE_GENERATOR` | Uniform zero-padded numeric code (`length` `1` to `14`) |
| `RandomTokenGenerator` | `MAIL_VERIFICATION_TOKEN_GENERATOR` | Cryptographic base64url token (`bytes` integer `>= 16`; 32 bytes -> 43 chars) |
| `DefaultVerificationDataGenerator` | `MAIL_VERIFICATION_DATA_GENERATOR` | Composes both with separate expiries, ISO 8601 timestamps, `codeAttempts: 0`, and `lastCodeSentAt` |

```typescript
import { BaseService, inject } from '@venizia/ignis';
import { AppEnvs, DurationUnits } from '@venizia/ignis-helpers';
import {
  type IMailService,
  type IVerificationData,
  type IVerificationDataGenerator,
  MailKeys,
} from '@venizia/ignis/mail';

export class VerificationService extends BaseService {
  constructor(
    @inject({ key: MailKeys.MAIL_SERVICE })
    private mailService: IMailService,
    @inject({ key: MailKeys.MAIL_VERIFICATION_DATA_GENERATOR })
    private verificationGenerator: IVerificationDataGenerator,
  ) {
    super({ scope: VerificationService.name });
  }

  async sendVerification(opts: {
    userEmail: string;
    persistHashed: (data: IVerificationData) => Promise<void>;
  }) {
    const data = this.verificationGenerator.generateVerificationData({
      codeLength: 6,
      tokenLength: 32,
      codeExpiry: { value: 10, unit: DurationUnits.MINUTE },
      tokenExpiry: { value: 24, unit: DurationUnits.HOUR },
    });

    // Placeholder hook: this sample delegates storage; do not ship without hashing and persisting.
    await opts.persistHashed(data);

    const baseUrl = AppEnvs.getRequired('APP_ENV_APP_BASE_URL');
    const verifyUrl = `${baseUrl}/verify?token=${encodeURIComponent(data.verificationToken)}`;

    return this.mailService.send({
      to: opts.userEmail,
      subject: 'Verify your email',
      html: `<p>Code: <strong>${data.verificationCode}</strong></p><p><a href="${verifyUrl}">Verify email</a></p>`,
      text: `Code: ${data.verificationCode}\nLink: ${verifyUrl}`,
    });
  }
}
```

> [!WARNING]
> Never store raw verification codes or tokens in the database. Store a cryptographic hash, compare submissions in constant time (`Hash.equals`), enforce a strict attempt limit on numeric codes, and read the user's current verification state from the database before issuing or redeeming a token.

## Logging and credentials

`MailComponent` logs only `mailOptions.provider` and `queueExecutorConfig.type` at `info` level during startup. It never logs SMTP passwords, OAuth2 secrets, API keys, or Redis passwords.

> [!WARNING] Executors log recipient email addresses
> All three queue executors log recipient email addresses at `info` level (`BullMQMailExecutorHelper` also logs them at `error` level on worker failure), and `MailService.send()` plus the built-in transports log `to` at `debug` level. Filter or redact PII in your log sink if your policy forbids raw recipient addresses in logs.

> [!WARNING]
> This guarantee covers only `MailComponent` itself. If your own bootstrap or debugging code logs `TMailOptions` or `TMailQueueExecutorConfig` directly, those credentials reach your log sink. Log only safe fields (`provider`, `type`).

## See also

- [Overview](./) - quick start, transport selection, and component architecture
- [API Reference](./api) - binding keys, options tables, interfaces, and helper methods
- [Error Reference](./errors) - error codes and troubleshooting
