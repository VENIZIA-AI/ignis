---
title: Mail Component
description: Send transactional and templated email through Nodemailer, Mailgun, Amazon SES, or a custom transport, with attachment controls and an optional verification queue.
difficulty: intermediate
---

# Mail Component

Every backend eventually sends password resets, receipts, or verification codes, yet each mail provider expects a different client, MIME format, and error model. **How do your services send email through one contract without tying business logic to a specific SMTP server or HTTP API?**

Think of `MailComponent` as a mailroom desk. Your services hand over a standard envelope (`IMailMessage`), the desk validates headers and attachment rules, and the configured carrier (`IMailTransport`) delivers it through Nodemailer, Mailgun, Amazon SES, or your own backend. Without one shared entry point, every service ends up duplicating header checks, attachment guards, and provider-specific error handling.

## Quick start

Register `MailComponent` in `preConfigure()` with a transport configuration, then inject `IMailService` into any service:

```typescript
import { BaseApplication, BaseService, inject } from '@venizia/ignis';
import { AppEnvs } from '@venizia/ignis-helpers';
import { type IMailService, MailComponent, MailKeys, MailProviders } from '@venizia/ignis/mail';

export class WelcomeService extends BaseService {
  constructor(
    @inject({ key: MailKeys.MAIL_SERVICE })
    private mailService: IMailService,
  ) {
    super({ scope: WelcomeService.name });
  }

  async sendWelcome(opts: { email: string; name: string }) {
    const result = await this.mailService.send({
      to: opts.email,
      subject: 'Welcome',
      html: `<h1>Welcome, ${Bun.escapeHTML(opts.name)}</h1>`,
      text: `Welcome, ${opts.name}`,
    });

    if (!result.success) {
      this.logger.for(this.sendWelcome.name).error('Mail send failed: %s', result.error);
    }

    return result;
  }
}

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
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 15_000,
          auth: {
            user: AppEnvs.getRequired('APP_ENV_MAIL_USER'),
            pass: AppEnvs.getRequired('APP_ENV_MAIL_PASS'),
          },
        },
      },
    });
  }
}
```

Defaults to watch before pasting:

- **Built-in transports return failures instead of throwing.** `send()` returns `{ success: false, error }` for SMTP or API errors. Check `result.success` so failed emails do not vanish silently.
- **IGNIS enforces no send timeout or TLS mode.** Set `secure`, TLS options, and socket timeouts in your provider `config` (as shown above for Nodemailer).
- **Safe attachment defaults, open `from` fallback.** `attachmentRoot` is unset by default (every `attachment.path` is refused) and `maxAttachmentSize` defaults to 25 MB decoded (~34 MB after base64, which exceeds the 25 MB wire cap of common providers). If neither the message nor `options.from` sets a sender, `send()` falls back to `noreply@example.com`.
- **Queueing is off by default.** If you do not bind `MailKeys.MAIL_QUEUE_EXECUTOR_CONFIG`, `MailComponent` binds the `direct` executor, which runs immediately with no queue or retries.

## Pick a transport

Install only the optional peer package your chosen provider needs (requires Bun `>=1.5`):

| Provider constant | Transport class | Optional peer | Minimum peer version |
|---|---|---|---|
| `MailProviders.NODEMAILER` | `NodemailerTransportHelper` | `nodemailer` | `^10.1.7` |
| `MailProviders.MAILGUN` | `MailgunTransportHelper` | `mailgun.js` | `^14.1.0` |
| `MailProviders.AMAZON_SES` | `AmazonSESTransportHelper` | `@aws-sdk/client-sesv2` | `^3.1154.0` |
| `MailProviders.CUSTOM` | Your `IMailTransport` object | None | - |

Amazon SES over SMTP uses `MailProviders.NODEMAILER`. `MailProviders.AMAZON_SES` uses the SES v2 HTTPS API.

## How the pieces fit

```mermaid
flowchart LR
  App["Application preConfigure"] --> Comp["MailComponent"]
  Comp --> Svc["MailService"]
  Comp --> Tpl["TemplateEngineService"]
  Comp --> Gen["Verification generators"]
  Comp --> Exec["IMailQueueExecutor"]
  Tpl --> Svc
  Svc --> Trans["IMailTransport"]
```

- **Two ways to pass `MAIL_OPTIONS`, order-independent.** Pass `{ options }` to `this.component(MailComponent, { options })`, or bind `MailKeys.MAIL_OPTIONS` anywhere in `preConfigure()`. `MailComponent.configure()` runs at component registration after `preConfigure()` completes; if you provide both, the call-site `{ options }` win.
- **`MailService` is the guarded sending path.** `send()`, `sendBatch()`, and `sendTemplate()` validate headers, body types, and attachments before calling `IMailTransport.send()`. Calling a transport directly skips header checks and attachment size limits.
- **The queue executor is independent of `MailService`.** `IMailQueueExecutor` handles scheduling and retries around a verification processor callback that you register with `setProcessor()`. It never calls `MailService` on its own.
- **Shutdown closes resources in order.** `MailComponent` registers post-stop hooks to close the queue executor first (`mail.queue-executor.close`) and the transport second (`mail.transport.close`). For BullMQ, your application still owns closing its Redis helper.

## See also

- [Usage & Examples](./usage) - sending, attachments, templates, queue executors, and verification flows
- [API Reference](./api) - binding keys, options tables, interfaces, and transport details
- [Error Reference](./errors) - error codes and troubleshooting
