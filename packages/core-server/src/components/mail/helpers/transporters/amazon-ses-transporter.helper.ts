import { Modular, Parser } from '@venizia/ignis-helpers';
import { HTTP } from '@venizia/ignis-helpers/common';
import { BaseHelper, getError } from '@venizia/ignis-helpers/core';
import {
  type IAmazonSESClient,
  type IMailMessage,
  type IMailSendResult,
  type IMailTransport,
  MailErrors,
  type TAmazonSESClient,
  type TAmazonSESConfig,
  type TAmazonSESModule,
} from '../../common/index.ts';
import { MailAttachment } from '../../message/attachment.ts';
import { MailMessage } from '../../message/message.ts';
import { MailMIME } from '../../message/mime.ts';

/** Amazon SES transport over the HTTPS API (`@aws-sdk/client-sesv2`), sending each message as a raw MIME body. */
export class AmazonSESTransportHelper extends BaseHelper implements IMailTransport {
  private client: IAmazonSESClient;
  private sendEmailCommandConstructor: TAmazonSESClient['SendEmailCommand'];
  private getAccountCommandConstructor: TAmazonSESClient['GetAccountCommand'];
  private module?: TAmazonSESModule;

  constructor(opts: { config: TAmazonSESConfig; module?: TAmazonSESModule }) {
    super({ scope: AmazonSESTransportHelper.name });

    this.module = opts.module;
    this.configure(opts.config);
  }

  // ------------------------------------------------------------------------------------
  async send(message: IMailMessage): Promise<IMailSendResult> {
    const logger = this.logger.for(this.send.name);

    try {
      logger.debug('Sending email with Amazon SES to: %s', message.to);

      const rawMessage = await MailMIME.buildRawMessage({ message });
      const command = new this.sendEmailCommandConstructor({
        // `FromEmailAddress` carries the same RFC 5321/5322 mailbox syntax as the raw `From:`
        // header and is subject to the same 7-bit-ASCII requirement - encoding it separately
        // here (instead of passing `message.from` through untouched) is what keeps a non-ASCII
        // display name from reaching the SES API as raw UTF-8 bytes.
        FromEmailAddress: message.from
          ? MailMIME.formatAddressHeader({ value: message.from })
          : message.from,
        Destination: {
          ToAddresses: MailMessage.splitAddresses({ value: message.to }),
          CcAddresses: message.cc ? MailMessage.splitAddresses({ value: message.cc }) : undefined,
          BccAddresses: message.bcc
            ? MailMessage.splitAddresses({ value: message.bcc })
            : undefined,
        },
        // No `ReplyToAddresses` here: `MailMIME.buildRawMessage` already writes a single, RFC
        // 2047-encoded `Reply-To` header into the raw content. Setting both sends the same
        // address through two channels SES treats independently - a client can end up showing a
        // reply-to derived from whichever one SES prioritizes, and the other becomes a silent,
        // unencoded duplicate that skipped the address encoding path entirely.
        Content: {
          Raw: { Data: rawMessage },
        },
      });

      const result = await this.client.send(command);

      const messageId: unknown =
        typeof result === 'object' && result !== null
          ? Reflect.get(result, 'MessageId')
          : undefined;

      return {
        success: true,
        messageId: typeof messageId === 'string' ? messageId : undefined,
        response: result,
      };
    } catch (error) {
      logger.error(
        'Amazon SES send failed | error: %s',
        error instanceof Error ? error.message : error,
      );
      MailAttachment.release({ attachments: message.attachments });

      return {
        success: false,
        error: Parser.toError({ error }).message,
      };
    }
  }

  // ------------------------------------------------------------------------------------
  async verify(): Promise<boolean> {
    const logger = this.logger.for(this.verify.name);

    try {
      logger.info('Verifying Amazon SES account status');

      const command = new this.getAccountCommandConstructor({});
      const result = await this.client.send(command);
      const enabled =
        typeof result === 'object' &&
        result !== null &&
        Reflect.get(result, 'SendingEnabled') === true;

      logger.info('Amazon SES account status: %s', enabled ? 'enabled' : 'disabled');

      return enabled;
    } catch (error) {
      logger.error(
        'Amazon SES verification failed | error: %s',
        error instanceof Error ? error.message : error,
      );

      return false;
    }
  }

  // ------------------------------------------------------------------------------------
  async close(): Promise<void> {
    this.logger.for(this.close.name).info('Closing Amazon SES client');
    this.client.destroy?.();
  }

  // ------------------------------------------------------------------------------------
  configure(config: TAmazonSESConfig): void {
    this.validateConfig(config);

    const { client, SendEmailCommand, GetAccountCommand } = this.buildClient(config);

    this.client = client;
    this.sendEmailCommandConstructor = SendEmailCommand;
    this.getAccountCommandConstructor = GetAccountCommand;
  }

  // ------------------------------------------------------------------------------------
  protected buildClient(config: TAmazonSESConfig): TAmazonSESClient {
    const sesModule =
      this.module ?? Modular.loadSync<TAmazonSESModule>({ module: '@aws-sdk/client-sesv2' });

    const client = new sesModule.SESv2Client({
      region: config.region,
      credentials: config.credentials,
      endpoint: config.endpoint,
    });

    return {
      client,
      SendEmailCommand: sesModule.SendEmailCommand,
      GetAccountCommand: sesModule.GetAccountCommand,
    };
  }

  // ------------------------------------------------------------------------------------
  private validateConfig(config: TAmazonSESConfig): void {
    if (config.region) {
      return;
    }

    throw getError({
      statusCode: HTTP.ResultCodes.RS_5.InternalServerError,
      error: MailErrors.INVALID_CONFIGURATION,
      message: 'Invalid Amazon SES Configuration | Missing region',
    });
  }
}
