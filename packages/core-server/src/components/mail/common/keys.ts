import { BindingKey } from '@venizia/ignis-inversion';
import type { TGetMailQueueExecutorFn, TGetMailTransportFn } from '../providers/index.ts';
import type { MailService, TemplateEngineService } from '../services/index.ts';
import type {
  IMailQueueExecutor,
  IMailTransport,
  IVerificationCodeGenerator,
  IVerificationDataGenerator,
  IVerificationTokenGenerator,
  TMailOptions,
  TMailQueueExecutorConfig,
} from './types/index.ts';

/** DI binding keys the mail component registers and reads: options, queue executor config, transport and queue provider/instance, services and verification generators. */
export class MailKeys {
  // Options & Configs
  static readonly MAIL_OPTIONS = BindingKey.build<TMailOptions>({
    key: '@app/components/mail/options',
  });

  static readonly MAIL_QUEUE_EXECUTOR_CONFIG = BindingKey.build<TMailQueueExecutorConfig>({
    key: '@app/components/mail/queue/executor-config',
  });

  // Transporter
  static readonly MAIL_TRANSPORT_PROVIDER = BindingKey.build<TGetMailTransportFn>({
    key: '@app/components/mail/transport-provider',
  });

  static readonly MAIL_TRANSPORT_INSTANCE = BindingKey.build<IMailTransport>({
    key: '@app/components/mail/transport-instance',
  });

  // Services
  static readonly MAIL_TEMPLATE_ENGINE = BindingKey.build<TemplateEngineService>({
    key: '@app/components/mail/services/template-engine',
  });

  static readonly MAIL_SERVICE = BindingKey.build<MailService>({
    key: '@app/components/mail/service',
  });

  // Generators
  static readonly MAIL_VERIFICATION_CODE_GENERATOR = BindingKey.build<IVerificationCodeGenerator>({
    key: '@app/components/mail/verification/code-generator',
  });

  static readonly MAIL_VERIFICATION_TOKEN_GENERATOR = BindingKey.build<IVerificationTokenGenerator>(
    {
      key: '@app/components/mail/verification/token-generator',
    },
  );

  static readonly MAIL_VERIFICATION_DATA_GENERATOR = BindingKey.build<IVerificationDataGenerator>({
    key: '@app/components/mail/verification/data-generator',
  });

  // Queue
  static readonly MAIL_QUEUE_EXECUTOR_PROVIDER = BindingKey.build<TGetMailQueueExecutorFn>({
    key: '@app/components/mail/queue-executor-provider',
  });

  static readonly MAIL_QUEUE_EXECUTOR_INSTANCE = BindingKey.build<IMailQueueExecutor>({
    key: '@app/components/mail/queue-executor-instance',
  });
}
